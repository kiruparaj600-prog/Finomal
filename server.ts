import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { z } from 'zod';
import {
  CASE_STATUSES,
  TRANSACTION_TYPES,
  getAdminPasscodeEnv,
  getPort,
} from './server/config.ts';
import { getDb, getEngineWeights, logAudit, updateEngineWeights } from './server/db.ts';
import { ensureSeeded, resetDemoData } from './server/seed.ts';
import {
  attachOptionalAuth,
  authenticateCredentials,
  bootstrapRoleAccounts,
  isWorkspaceClaimed,
  maskAccountId,
  requireAuth,
  requireRole,
  shouldMaskAccountIds,
  signToken,
  type AuthenticatedRequest,
} from './server/auth.ts';
import { evaluateTransactionAssessment } from './server/engine.ts';
import { analyzeAccountNetwork, buildFullNetworkGraph } from './server/graph.ts';
import { ppficMatcher } from './server/ppfic.ts';
import { computeAmountDrift, runFullTestSuite } from './server/testing.ts';
import { openApiSpec } from './server/openapi.ts';

const db = getDb();
ensureSeeded(db);

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(express.json({ limit: '512kb' }));
app.use(attachOptionalAuth);

function resolveAccountId(rawRef: string): string {
  const trimmed = rawRef.trim();
  const maskedMatch = trimmed.match(/^ACC-••••-(\w{4})$/);
  if (maskedMatch) {
    const row = db
      .prepare('SELECT id FROM accounts WHERE id LIKE ? LIMIT 1')
      .get(`%${maskedMatch[1]}`) as { id: string } | undefined;
    if (row) return row.id;
  }
  return trimmed;
}

// Health check
app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    service: 'Finomal Pre-Authorization Fraud Intelligence',
    stack: 'React 19 + Express (TypeScript) + SQLite (node:sqlite) + In-Process Directed Graph',
    syntheticDataOnly: true,
  });
});

app.get('/api/openapi.json', (_req, res) => {
  res.json(openApiSpec);
});

// Auth endpoints
app.get('/api/auth/status', (req: AuthenticatedRequest, res) => {
  res.json({
    claimed: isWorkspaceClaimed(db),
    envPasscodeConfigured: Boolean(getAdminPasscodeEnv()),
    currentUser: req.user || null,
    dataMaskingActive: shouldMaskAccountIds(req.user),
  });
});

const bootstrapSchema = z.object({
  password: z.string().min(6, 'Passcode must be at least 6 characters').max(128),
});

app.post('/api/auth/bootstrap', (req, res) => {
  if (isWorkspaceClaimed(db)) {
    res.status(409).json({ error: 'Workspace credentials are already initialized. Sign in with your chosen passcode.' });
    return;
  }
  const parsed = bootstrapSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid passcode' });
    return;
  }
  const accounts = bootstrapRoleAccounts(db, parsed.data.password);
  logAudit(db, 'setup', 'admin', 'BOOTSTRAP_CREDENTIALS', 'auth', 'workspace', 'Initialized bcrypt-hashed Analyst, Supervisor, and Admin accounts.');
  res.status(201).json({ initialized: true, roles: accounts });
});

const loginSchema = z.object({
  username: z.enum(['analyst', 'supervisor', 'admin']),
  password: z.string().min(1, 'Password is required').max(128),
});

app.post('/api/auth/login', (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid login request' });
    return;
  }
  const user = authenticateCredentials(db, parsed.data.username, parsed.data.password);
  if (!user) {
    logAudit(db, parsed.data.username, 'anonymous', 'LOGIN_FAILED', 'auth', parsed.data.username, 'Failed login attempt.');
    res.status(401).json({ error: 'Invalid username or passcode.' });
    return;
  }
  const token = signToken(user);
  logAudit(db, user.username, user.role, 'LOGIN_SUCCESS', 'auth', user.id, `Signed in as ${user.role}.`);
  res.json({ token, user, dataMaskingActive: shouldMaskAccountIds(user) });
});

app.post('/api/auth/logout', (req: AuthenticatedRequest, res) => {
  if (req.user) {
    logAudit(db, req.user.username, req.user.role, 'LOGOUT', 'auth', req.user.id, 'User signed out.');
  }
  res.json({ ok: true });
});

// Overview (all metrics computed from SQLite)
app.get('/api/overview', (req: AuthenticatedRequest, res) => {
  const mask = shouldMaskAccountIds(req.user);

  const txCounts = db
    .prepare(`
      SELECT
        COUNT(*) as total,
        SUM(CASE WHEN classification = 'LOW' THEN 1 ELSE 0 END) as lowCount,
        SUM(CASE WHEN classification = 'MEDIUM' THEN 1 ELSE 0 END) as mediumCount,
        SUM(CASE WHEN classification = 'HIGH' THEN 1 ELSE 0 END) as highCount,
        SUM(CASE WHEN is_suspicious_link = 1 THEN 1 ELSE 0 END) as suspiciousLinks
      FROM transactions
    `)
    .get() as Record<string, number>;

  const assessmentCounts = db
    .prepare(`
      SELECT
        COUNT(*) as total,
        SUM(CASE WHEN classification = 'LOW' THEN 1 ELSE 0 END) as lowCount,
        SUM(CASE WHEN classification = 'MEDIUM' THEN 1 ELSE 0 END) as mediumCount,
        SUM(CASE WHEN classification = 'HIGH' THEN 1 ELSE 0 END) as highCount
      FROM assessments
    `)
    .get() as Record<string, number>;

  const identityAlertsRow = db
    .prepare('SELECT COUNT(*) as cnt FROM login_events WHERE identity_score >= 30')
    .get() as { cnt: number };

  const openCasesRow = db
    .prepare("SELECT COUNT(*) as cnt FROM cases WHERE status != 'Closed - No Suspicious Activity'")
    .get() as { cnt: number };

  const totalAnalyzed = (txCounts.total || 0) + (assessmentCounts.total || 0);
  const lowCount = (txCounts.lowCount || 0) + (assessmentCounts.lowCount || 0);
  const mediumCount = (txCounts.mediumCount || 0) + (assessmentCounts.mediumCount || 0);
  const highCount = (txCounts.highCount || 0) + (assessmentCounts.highCount || 0);
  const needingReview = mediumCount + highCount;

  const recentAssessmentsRaw = db
    .prepare(`
      SELECT id, created_at, sender_id, receiver_id, amount, tx_type, overall_score, classification, recommended_action
      FROM assessments
      ORDER BY created_at DESC
      LIMIT 8
    `)
    .all() as Array<Record<string, unknown>>;

  const recentTxRaw = db
    .prepare(`
      SELECT id, timestamp as created_at, sender_id, receiver_id, amount, tx_type, overall_score, classification
      FROM transactions
      ORDER BY timestamp DESC
      LIMIT 10
    `)
    .all() as Array<Record<string, unknown>>;

  const maskRow = (r: Record<string, unknown>) => ({
    ...r,
    sender_id: maskAccountId(String(r.sender_id), mask),
    receiver_id: maskAccountId(String(r.receiver_id), mask),
  });

  res.json({
    metrics: {
      totalTransactionsAnalyzed: totalAnalyzed,
      needingReview,
      lowCount,
      mediumCount,
      highCount,
      suspiciousRelationships: txCounts.suspiciousLinks || 0,
      identityAlerts: identityAlertsRow.cnt || 0,
      openCases: openCasesRow.cnt || 0,
    },
    weights: getEngineWeights(db),
    recentAssessments: recentAssessmentsRaw.map(maskRow),
    recentTransactions: recentTxRaw.map(maskRow),
    dataMaskingActive: mask,
  });
});

// Accounts list
app.get('/api/accounts', (req: AuthenticatedRequest, res) => {
  const mask = shouldMaskAccountIds(req.user);
  const rows = db
    .prepare('SELECT id, holder_name, segment, mean_amount, std_amount, usual_hour_start, usual_hour_end, usual_types, home_region, flagged_indicator, account_age_days FROM accounts ORDER BY id ASC')
    .all() as Array<Record<string, unknown>>;

  res.json({
    dataMaskingActive: mask,
    accounts: rows.map((r) => ({
      id: maskAccountId(String(r.id), mask),
      holderName: r.holder_name,
      segment: r.segment,
      meanAmount: r.mean_amount,
      stdAmount: r.std_amount,
      usualHourStart: r.usual_hour_start,
      usualHourEnd: r.usual_hour_end,
      usualTypes: String(r.usual_types).split(','),
      homeRegion: r.home_region,
      flaggedIndicator: r.flagged_indicator === 1,
      accountAgeDays: r.account_age_days,
    })),
  });
});

// Central /assess API (PTFP integration point)
const assessSchema = z.object({
  senderId: z.string().min(3).max(64),
  receiverId: z.string().min(3).max(64),
  amount: z.number().positive('Amount must be greater than 0').max(10_000_000),
  txType: z.enum(TRANSACTION_TYPES),
  deviceFamiliarity: z.enum(['known', 'recent', 'new']),
  newBeneficiary: z.boolean(),
  loginHour: z.number().int().min(0).max(23).optional(),
  ipGeoMismatch: z.boolean().optional(),
  failedLogins: z.number().int().min(0).max(20).optional(),
  sessionAnomaly: z.boolean().optional(),
  sessionSpeedSec: z.number().int().min(1).max(3600).optional(),
  txCount24hOverride: z.number().int().min(0).max(100).optional(),
});

app.post('/api/assess', (req: AuthenticatedRequest, res) => {
  const parsed = assessSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid transaction assessment payload' });
    return;
  }

  const resolvedSender = resolveAccountId(parsed.data.senderId);
  const resolvedReceiver = resolveAccountId(parsed.data.receiverId);

  if (resolvedSender === resolvedReceiver) {
    res.status(400).json({ error: 'Sender and receiver accounts must be different.' });
    return;
  }

  const result = evaluateTransactionAssessment(
    db,
    {
      ...parsed.data,
      senderId: resolvedSender,
      receiverId: resolvedReceiver,
    },
    {
      persist: true,
      actor: req.user?.username || 'demo-simulator',
      actorRole: req.user?.role || 'viewer',
    }
  );

  const mask = shouldMaskAccountIds(req.user);
  res.json({
    ...result,
    senderId: maskAccountId(result.senderId, mask),
    receiverId: maskAccountId(result.receiverId, mask),
    dataMaskingActive: mask,
  });
});

// Identity Protection (IIP)
app.get('/api/identity', (req: AuthenticatedRequest, res) => {
  const mask = shouldMaskAccountIds(req.user);
  const logins = db
    .prepare(`
      SELECT l.*, a.holder_name, a.home_region, a.usual_hour_start, a.usual_hour_end
      FROM login_events l
      JOIN accounts a ON a.id = l.account_id
      ORDER BY l.timestamp DESC
      LIMIT 40
    `)
    .all() as Array<Record<string, unknown>>;

  res.json({
    dataMaskingActive: mask,
    events: logins.map((l) => ({
      id: l.id,
      accountId: maskAccountId(String(l.account_id), mask),
      holderName: l.holder_name,
      timestamp: l.timestamp,
      deviceId: l.device_id,
      deviceFamiliarity: l.device_familiarity,
      region: l.region,
      homeRegion: l.home_region,
      ipGeoMismatch: l.ip_geo_mismatch === 1,
      failedAttempts: l.failed_attempts,
      loginHour: l.login_hour,
      usualWindow: `${l.usual_hour_start}:00–${l.usual_hour_end}:00`,
      sessionAnomaly: l.session_anomaly === 1,
      identityScore: l.identity_score,
      recommendedStep: l.recommended_step,
    })),
  });
});

// Transactions ledger
app.get('/api/transactions', (req: AuthenticatedRequest, res) => {
  const mask = shouldMaskAccountIds(req.user);
  const rows = db
    .prepare(`
      SELECT id, sender_id, receiver_id, amount, tx_type, timestamp,
             device_familiarity, new_beneficiary, ip_geo_mismatch, failed_logins,
             session_anomaly, session_speed_sec, login_hour,
             overall_score, classification, is_suspicious_link, assessment_json
      FROM transactions
      ORDER BY timestamp DESC
    `)
    .all() as Array<Record<string, unknown>>;

  const assessments = db
    .prepare('SELECT id, created_at, sender_id, receiver_id, amount, tx_type, overall_score, classification, recommended_action, result_json FROM assessments ORDER BY created_at DESC LIMIT 30')
    .all() as Array<Record<string, unknown>>;

  res.json({
    dataMaskingActive: mask,
    transactions: rows.map((r) => ({
      id: r.id,
      senderId: maskAccountId(String(r.sender_id), mask),
      receiverId: maskAccountId(String(r.receiver_id), mask),
      amount: r.amount,
      txType: r.tx_type,
      timestamp: r.timestamp,
      deviceFamiliarity: r.device_familiarity,
      newBeneficiary: r.new_beneficiary === 1,
      ipGeoMismatch: r.ip_geo_mismatch === 1,
      failedLogins: r.failed_logins,
      sessionAnomaly: r.session_anomaly === 1,
      sessionSpeedSec: r.session_speed_sec,
      loginHour: r.login_hour,
      overallScore: r.overall_score,
      classification: r.classification,
      isSuspiciousLink: r.is_suspicious_link === 1,
    })),
    recentSimulatorAssessments: assessments.map((a) => ({
      id: a.id,
      createdAt: a.created_at,
      senderId: maskAccountId(String(a.sender_id), mask),
      receiverId: maskAccountId(String(a.receiver_id), mask),
      amount: a.amount,
      txType: a.tx_type,
      overallScore: a.overall_score,
      classification: a.classification,
      recommendedAction: a.recommended_action,
    })),
  });
});

// Network Graph (AMND)
app.get('/api/network/graph', (req: AuthenticatedRequest, res) => {
  const mask = shouldMaskAccountIds(req.user);
  const graph = buildFullNetworkGraph(db);
  res.json({
    dataMaskingActive: mask,
    suspiciousRelationshipCount: graph.suspiciousRelationshipCount,
    nodes: graph.nodes.map((n) => ({
      ...n,
      id: maskAccountId(n.id, mask),
    })),
    edges: graph.edges.map((e) => ({
      ...e,
      senderId: maskAccountId(e.senderId, mask),
      receiverId: maskAccountId(e.receiverId, mask),
    })),
  });
});

app.get('/api/network/account/:id', (req: AuthenticatedRequest, res) => {
  const mask = shouldMaskAccountIds(req.user);
  const resolved = resolveAccountId(req.params.id);
  const analysis = analyzeAccountNetwork(db, resolved);
  res.json({
    ...analysis,
    accountId: maskAccountId(analysis.accountId, mask),
    rapidForwardingEvents: analysis.rapidForwardingEvents.map((e) => ({
      ...e,
      fromAccount: maskAccountId(e.fromAccount, mask),
      toAccount: maskAccountId(e.toAccount, mask),
    })),
    connectedAccounts: analysis.connectedAccounts.map((c) => ({
      ...c,
      accountId: maskAccountId(c.accountId, mask),
    })),
    dataMaskingActive: mask,
  });
});

// Investigation Centre (Cases, Notes, Evidence)
app.get('/api/cases', (req: AuthenticatedRequest, res) => {
  const mask = shouldMaskAccountIds(req.user);
  const cases = db.prepare('SELECT * FROM cases ORDER BY updated_at DESC').all() as Array<Record<string, unknown>>;
  const notes = db.prepare('SELECT * FROM case_notes ORDER BY created_at DESC').all() as Array<Record<string, unknown>>;
  const evidence = db.prepare('SELECT * FROM case_evidence ORDER BY created_at DESC').all() as Array<Record<string, unknown>>;

  res.json({
    dataMaskingActive: mask,
    cases: cases.map((c) => ({
      ...c,
      account_id: maskAccountId(String(c.account_id), mask),
      notes: notes.filter((n) => n.case_id === c.id),
      evidence: evidence.filter((e) => e.case_id === c.id),
    })),
  });
});

const createCaseSchema = z.object({
  title: z.string().min(4).max(160),
  accountId: z.string().min(3).max(64),
  transactionId: z.string().max(64).optional(),
  assessmentId: z.string().max(64).optional(),
  overallScore: z.number().min(0).max(100),
  confidence: z.number().min(0).max(100),
  priority: z.enum(['Low', 'Medium', 'High']),
  summary: z.string().min(6).max(1000),
});

app.post('/api/cases', requireAuth, requireRole('analyst', 'supervisor'), (req: AuthenticatedRequest, res) => {
  const parsed = createCaseSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid case data' });
    return;
  }
  const now = new Date().toISOString();
  const id = `CASE-${Math.floor(500 + Math.random() * 9000)}`;
  const resolvedAcc = resolveAccountId(parsed.data.accountId);

  db.prepare(`
    INSERT INTO cases (
      id, title, status, priority, account_id, transaction_id, assessment_id,
      overall_score, confidence, assigned_to, summary, created_at, updated_at
    ) VALUES (?, ?, 'New', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    parsed.data.title,
    parsed.data.priority,
    resolvedAcc,
    parsed.data.transactionId || null,
    parsed.data.assessmentId || null,
    parsed.data.overallScore,
    parsed.data.confidence,
    req.user!.displayName,
    parsed.data.summary,
    now,
    now
  );

  logAudit(db, req.user!.username, req.user!.role, 'CREATE_CASE', 'case', id, `Created investigation case for ${resolvedAcc}`);
  res.status(201).json({ id, status: 'New' });
});

const updateCaseSchema = z.object({
  status: z.enum(CASE_STATUSES),
});

app.patch('/api/cases/:id', requireAuth, requireRole('analyst', 'supervisor'), (req: AuthenticatedRequest, res) => {
  const parsed = updateCaseSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid case status.' });
    return;
  }
  const existing = db.prepare('SELECT id, status FROM cases WHERE id = ?').get(req.params.id) as { id: string; status: string } | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Case not found.' });
    return;
  }
  const now = new Date().toISOString();
  db.prepare('UPDATE cases SET status = ?, updated_at = ? WHERE id = ?').run(parsed.data.status, now, req.params.id);
  logAudit(
    db,
    req.user!.username,
    req.user!.role,
    'UPDATE_CASE_STATUS',
    'case',
    req.params.id,
    `Changed status from '${existing.status}' to '${parsed.data.status}'`
  );
  res.json({ id: req.params.id, status: parsed.data.status });
});

const noteSchema = z.object({
  noteText: z.string().min(2).max(1000),
});

app.post('/api/cases/:id/notes', requireAuth, requireRole('analyst', 'supervisor'), (req: AuthenticatedRequest, res) => {
  const parsed = noteSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Note text is required (2–1000 characters).' });
    return;
  }
  const id = `NOTE-${Date.now().toString(36)}`;
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO case_notes (id, case_id, author, author_role, note_text, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(id, req.params.id, req.user!.displayName, req.user!.role, parsed.data.noteText, now);
  db.prepare('UPDATE cases SET updated_at = ? WHERE id = ?').run(now, req.params.id);
  logAudit(db, req.user!.username, req.user!.role, 'ADD_CASE_NOTE', 'case', req.params.id, 'Added investigation note.');
  res.status(201).json({ id, createdAt: now });
});

const evidenceSchema = z.object({
  evidenceType: z.string().min(2).max(80),
  referenceId: z.string().min(2).max(80),
  summary: z.string().min(4).max(500),
});

app.post('/api/cases/:id/evidence', requireAuth, requireRole('analyst', 'supervisor'), (req: AuthenticatedRequest, res) => {
  const parsed = evidenceSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Valid evidence type, reference, and summary are required.' });
    return;
  }
  const id = `EVD-${Date.now().toString(36)}`;
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO case_evidence (id, case_id, evidence_type, reference_id, summary, added_by, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(id, req.params.id, parsed.data.evidenceType, parsed.data.referenceId, parsed.data.summary, req.user!.displayName, now);
  db.prepare('UPDATE cases SET updated_at = ? WHERE id = ?').run(now, req.params.id);
  logAudit(db, req.user!.username, req.user!.role, 'ADD_CASE_EVIDENCE', 'case', req.params.id, `Attached ${parsed.data.evidenceType}: ${parsed.data.referenceId}`);
  res.status(201).json({ id, createdAt: now });
});

// Threat Intelligence (CFTI) + Drift + Human-in-the-loop Model Governance
app.get('/api/threat-intel', (req: AuthenticatedRequest, res) => {
  const mask = shouldMaskAccountIds(req.user);
  const indicators = db.prepare('SELECT * FROM threat_indicators ORDER BY confidence DESC').all() as Array<Record<string, unknown>>;
  const feedback = db.prepare('SELECT * FROM analyst_feedback ORDER BY created_at DESC').all() as Array<Record<string, unknown>>;
  const modelUpdates = db.prepare('SELECT * FROM model_updates ORDER BY created_at DESC').all() as Array<Record<string, unknown>>;
  const drift = computeAmountDrift(db);

  // Compute observed false-positive rate from analyst feedback + closed benign cases
  const totalFeedback = feedback.length;
  const fpCount = feedback.filter((f) => f.verdict === 'false_positive').length;
  const observedFpRate = totalFeedback > 0 ? Number(((fpCount / totalFeedback) * 100).toFixed(1)) : 0;

  // Risk trend buckets from transactions
  const txs = db.prepare('SELECT timestamp, overall_score, classification FROM transactions ORDER BY timestamp ASC').all() as Array<{
    timestamp: string;
    overall_score: number;
    classification: string;
  }>;
  const chunkSize = Math.max(1, Math.ceil(txs.length / 6));
  const riskTrends: Array<{ window: string; avgScore: number; highRiskCount: number }> = [];
  for (let i = 0; i < txs.length; i += chunkSize) {
    const slice = txs.slice(i, i + chunkSize);
    const avg = slice.reduce((s, t) => s + t.overall_score, 0) / slice.length;
    const highCnt = slice.filter((t) => t.classification === 'HIGH').length;
    riskTrends.push({
      window: `Batch ${Math.floor(i / chunkSize) + 1}`,
      avgScore: Number(avg.toFixed(1)),
      highRiskCount: highCnt,
    });
  }

  res.json({
    dataMaskingActive: mask,
    indicators: indicators.map((i) => ({
      ...i,
      indicator_value:
        i.indicator_type === 'account' ? maskAccountId(String(i.indicator_value), mask) : i.indicator_value,
    })),
    feedback: feedback.map((f) => ({
      ...f,
      account_id: maskAccountId(String(f.account_id), mask),
    })),
    modelUpdates,
    drift,
    observedFpRate,
    riskTrends,
  });
});

const feedbackSchema = z.object({
  caseId: z.string().optional(),
  accountId: z.string().min(3).max(64),
  verdict: z.enum(['confirmed_suspicious', 'false_positive', 'needs_monitoring']),
  rationale: z.string().min(5).max(600),
});

app.post('/api/threat-intel/feedback', requireAuth, requireRole('analyst', 'supervisor'), (req: AuthenticatedRequest, res) => {
  const parsed = feedbackSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid feedback payload' });
    return;
  }
  const id = `FB-${Date.now().toString(36)}`;
  const now = new Date().toISOString();
  const resolvedAcc = resolveAccountId(parsed.data.accountId);
  db.prepare(`
    INSERT INTO analyst_feedback (
      id, case_id, assessment_id, account_id, verdict, rationale,
      submitted_by, validated_by_analyst, approved_by_supervisor, status, created_at, updated_at
    ) VALUES (?, ?, NULL, ?, ?, ?, ?, NULL, NULL, 'pending_validation', ?, ?)
  `).run(
    id,
    parsed.data.caseId || null,
    resolvedAcc,
    parsed.data.verdict,
    parsed.data.rationale,
    req.user!.username,
    now,
    now
  );
  logAudit(db, req.user!.username, req.user!.role, 'SUBMIT_ANALYST_FEEDBACK', 'feedback', id, `Verdict=${parsed.data.verdict} on ${resolvedAcc}`);
  res.status(201).json({ id, status: 'pending_validation' });
});

app.post('/api/threat-intel/model-updates/:id/validate', requireAuth, requireRole('analyst'), (req: AuthenticatedRequest, res) => {
  const row = db.prepare('SELECT id, status FROM model_updates WHERE id = ?').get(req.params.id) as { id: string; status: string } | undefined;
  if (!row) {
    res.status(404).json({ error: 'Model update proposal not found.' });
    return;
  }
  const now = new Date().toISOString();
  db.prepare(`
    UPDATE model_updates
    SET status = 'analyst_validated', analyst_validated_by = ?, analyst_validated_at = ?
    WHERE id = ?
  `).run(req.user!.username, now, req.params.id);
  logAudit(db, req.user!.username, req.user!.role, 'VALIDATE_MODEL_UPDATE', 'model_update', req.params.id, 'Analyst validated feedback cohort for supervisor approval.');
  res.json({ id: req.params.id, status: 'analyst_validated' });
});

app.post('/api/threat-intel/model-updates/:id/approve', requireAuth, requireRole('supervisor'), (req: AuthenticatedRequest, res) => {
  const row = db.prepare('SELECT id, status FROM model_updates WHERE id = ?').get(req.params.id) as { id: string; status: string } | undefined;
  if (!row) {
    res.status(404).json({ error: 'Model update proposal not found.' });
    return;
  }
  if (row.status !== 'analyst_validated') {
    res.status(400).json({ error: 'Model update must be validated by an Analyst before Supervisor approval.' });
    return;
  }
  const now = new Date().toISOString();
  db.prepare(`
    UPDATE model_updates
    SET status = 'approved', supervisor_approved_by = ?, supervisor_approved_at = ?
    WHERE id = ?
  `).run(req.user!.username, now, req.params.id);
  logAudit(db, req.user!.username, req.user!.role, 'APPROVE_MODEL_UPDATE', 'model_update', req.params.id, 'Supervisor approved validated model calibration update.');
  res.json({ id: req.params.id, status: 'approved' });
});

// Bank Collaboration (PPFIC)
app.get('/api/ppfic', (req: AuthenticatedRequest, res) => {
  const mask = shouldMaskAccountIds(req.user);
  const matches = ppficMatcher.findCrossBankMatches(db);
  const rawRecords = db
    .prepare('SELECT id, bank_id, raw_synthetic_ref, pseudonym_hash, permitted_indicator, severity, confidence, observed_at FROM ppfic_bank_records ORDER BY bank_id, observed_at DESC')
    .all() as Array<Record<string, unknown>>;

  res.json({
    modeLabel: ppficMatcher.modeLabel,
    isCryptographicPSI: ppficMatcher.isCryptographicPSI,
    dataMaskingActive: mask,
    matches: matches.map((m) => ({
      ...m,
      syntheticAccountHint: maskAccountId(m.syntheticAccountHint, mask),
    })),
    bankDatasets: rawRecords.map((r) => ({
      id: r.id,
      bankId: r.bank_id,
      syntheticAccountHint: maskAccountId(String(r.raw_synthetic_ref), mask),
      pseudonymHash: r.pseudonym_hash,
      permittedIndicator: r.permitted_indicator,
      severity: r.severity,
      confidence: r.confidence,
      observedAt: r.observed_at,
    })),
  });
});

app.post('/api/ppfic/match', (req: AuthenticatedRequest, res) => {
  const schema = z.object({ accountRef: z.string().min(3).max(64) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Valid synthetic account reference required.' });
    return;
  }
  const resolved = resolveAccountId(parsed.data.accountRef);
  const token = ppficMatcher.computeToken(resolved);
  const matches = ppficMatcher.findCrossBankMatches(db, [resolved]);
  const mask = shouldMaskAccountIds(req.user);
  res.json({
    modeLabel: ppficMatcher.modeLabel,
    pseudonymHash: token,
    matches: matches.map((m) => ({
      ...m,
      syntheticAccountHint: maskAccountId(m.syntheticAccountHint, mask),
    })),
  });
});

// Audit Logs & Reports
app.get('/api/audit-logs', (_req, res) => {
  const logs = db.prepare('SELECT * FROM audit_logs ORDER BY timestamp DESC LIMIT 120').all();
  res.json({ logs });
});

app.get('/api/reports/export', (req: AuthenticatedRequest, res) => {
  const mask = shouldMaskAccountIds(req.user);
  const format = String(req.query.format || 'csv').toLowerCase();
  interface ExportTxRow {
    id: string;
    timestamp: string;
    sender_id: string;
    receiver_id: string;
    amount: number;
    tx_type: string;
    overall_score: number;
    classification: string;
    is_suspicious_link: number;
  }
  const rows = db
    .prepare('SELECT id, timestamp, sender_id, receiver_id, amount, tx_type, overall_score, classification, is_suspicious_link FROM transactions ORDER BY timestamp DESC')
    .all() as unknown as ExportTxRow[];

  logAudit(
    db,
    req.user?.username || 'viewer',
    req.user?.role || 'viewer',
    'EXPORT_REPORT',
    'report',
    format,
    `Exported ${rows.length} synthetic transaction assessments in ${format.toUpperCase()} format.`
  );

  const sanitized = rows.map((r) => ({
    ...r,
    sender_id: maskAccountId(r.sender_id, mask),
    receiver_id: maskAccountId(r.receiver_id, mask),
  }));

  if (format === 'json') {
    res.setHeader('Content-Disposition', 'attachment; filename="finomal-synthetic-report.json"');
    res.json({ generatedAt: new Date().toISOString(), syntheticDataOnly: true, dataMaskingActive: mask, records: sanitized });
    return;
  }

  const header = 'id,timestamp,sender_id,receiver_id,amount,tx_type,overall_score,classification,is_suspicious_link';
  const lines = sanitized.map((r) =>
    [r.id, r.timestamp, r.sender_id, r.receiver_id, r.amount, r.tx_type, r.overall_score, r.classification, r.is_suspicious_link]
      .map((v) => `"${String(v).replaceAll('"', '""')}"`)
      .join(',')
  );
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="finomal-synthetic-report.csv"');
  res.send([header, ...lines].join('\n'));
});

// Config weights (Admin only)
const weightsSchema = z.object({
  identity: z.number().min(0).max(1),
  transaction: z.number().min(0).max(1),
  network: z.number().min(0).max(1),
  behavioural: z.number().min(0).max(1),
  threatIntel: z.number().min(0).max(1),
});

app.get('/api/config/weights', (_req, res) => {
  res.json({ weights: getEngineWeights(db) });
});

app.put('/api/config/weights', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const parsed = weightsSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'All five weights must be numbers between 0 and 1.' });
    return;
  }
  const w = parsed.data;
  const sum = w.identity + w.transaction + w.network + w.behavioural + w.threatIntel;
  if (Math.abs(sum - 1) > 0.01) {
    res.status(400).json({ error: `Weights must sum to 1.00 (currently ${sum.toFixed(2)}).` });
    return;
  }
  const updated = updateEngineWeights(db, w, req.user!.username);
  logAudit(db, req.user!.username, req.user!.role, 'UPDATE_ENGINE_WEIGHTS', 'config', 'engine_config', JSON.stringify(updated));
  res.json({ weights: updated });
});

// Testing suite execution
app.post('/api/test-suite/run', (req: AuthenticatedRequest, res) => {
  const report = runFullTestSuite();
  logAudit(
    db,
    req.user?.username || 'viewer',
    req.user?.role || 'viewer',
    'RUN_TEST_SUITE',
    'testing',
    `seed-${report.seed}`,
    `Executed ${report.totalCases} synthetic test cases: Precision=${report.metrics.precision}%, Recall=${report.metrics.recall}%, FPR=${report.metrics.falsePositiveRate}%`
  );
  res.json(report);
});

// Reset demo data (Admin only when workspace claimed; open when unclaimed for easy initial demo)
app.post('/api/demo/reset', (req: AuthenticatedRequest, res) => {
  if (isWorkspaceClaimed(db) && req.user?.role !== 'admin') {
    res.status(403).json({ error: 'Admin role required to reset demo data once workspace credentials are initialized.' });
    return;
  }
  resetDemoData(db, req.user?.username || 'demo-reset', req.user?.role || 'admin');
  res.json({ reset: true, message: 'Synthetic demo dataset restored to baseline.' });
});

async function startServer() {
  const port = getPort();
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const cwdDist = path.resolve(process.cwd(), 'dist');
    const distDir = fs.existsSync(path.join(cwdDist, 'index.html'))
      ? cwdDist
      : import.meta.dirname;
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`Finomal server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Finomal server:', err);
  process.exit(1);
});
