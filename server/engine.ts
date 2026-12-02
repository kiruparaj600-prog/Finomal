import type { DatabaseSync } from 'node:sqlite';
import {
  RECOMMENDED_ACTIONS,
  RISK_THRESHOLDS,
  type RiskClassification,
  type RiskWeights,
  type TransactionType,
} from './config.ts';
import { getEngineWeights, logAudit } from './db.ts';
import { analyzeAccountNetwork } from './graph.ts';
import { ppficMatcher } from './ppfic.ts';

export interface AssessTransactionInput {
  senderId: string;
  receiverId: string;
  amount: number;
  txType: TransactionType;
  deviceFamiliarity: 'known' | 'recent' | 'new';
  newBeneficiary: boolean;
  loginHour?: number;
  ipGeoMismatch?: boolean;
  failedLogins?: number;
  sessionAnomaly?: boolean;
  sessionSpeedSec?: number;
  txCount24hOverride?: number;
  timestamp?: string;
}

export interface ContributingIndicator {
  module: 'IIP' | 'STA' | 'AMND' | 'Behavioural' | 'CFTI/PPFIC';
  indicator: string;
  impactPoints: number;
  severity: 'low' | 'medium' | 'high';
  detail: string;
}

export interface AssessmentResult {
  assessmentId: string;
  timestamp: string;
  senderId: string;
  receiverId: string;
  amount: number;
  txType: TransactionType;
  overallScore: number;
  classification: RiskClassification;
  recommendedAction: string;
  investigationConfidence: number;
  componentScores: {
    identity: number;
    transaction: number;
    network: number;
    behavioural: number;
    threatIntel: number;
  };
  weights: RiskWeights;
  contributingIndicators: ContributingIndicator[];
  plainLanguageExplanation: string;
  policyDisclaimer: string;
  moduleDetails: {
    iip: {
      score: number;
      deviceFamiliarity: string;
      loginHour: number;
      usualWindow: string;
      ipGeoMismatch: boolean;
      failedLogins: number;
      sessionAnomaly: boolean;
      recommendedVerification: string;
    };
    sta: {
      score: number;
      zScore: number;
      senderMean: number;
      senderStd: number;
      txCount24h: number;
      newBeneficiary: boolean;
      nearThreshold: boolean;
    };
    amnd: {
      score: number;
      receiverNetworkScore: number;
      senderNetworkScore: number;
      fanInCount: number;
      rapidForwardingCount: number;
      chainDepth: number;
      proximityToFlagged: number | null;
      clusterDensity: number;
      investigationConfidence: number;
    };
    behavioural: {
      score: number;
      amountRatio: number;
      offHoursTransfer: boolean;
      sessionSpeedSec: number;
      unusualChannel: boolean;
    };
    cfti: {
      score: number;
      matchedIndicators: Array<{
        id: string;
        patternName: string;
        confidence: number;
        ageDays: number;
        sourceModule: string;
      }>;
      ppficMatches: Array<{
        pseudonymHash: string;
        banksContributing: string[];
        aggregatedConfidence: number;
      }>;
    };
  };
}

interface SenderAccountRow {
  id: string;
  holder_name: string;
  mean_amount: number;
  std_amount: number;
  usual_hour_start: number;
  usual_hour_end: number;
  usual_types: string;
  flagged_indicator: number;
}

function isHourInWindow(hour: number, start: number, end: number): boolean {
  if (start <= end) {
    return hour >= start && hour <= end;
  }
  return hour >= start || hour <= end;
}

function isNearRoundThreshold(amount: number): { near: boolean; threshold?: number } {
  const thresholds = [1000, 3000, 5000, 10000, 25000, 50000];
  for (const t of thresholds) {
    if (amount >= t * 0.94 && amount < t) {
      return { near: true, threshold: t };
    }
  }
  return { near: false };
}

export function classifyScore(score: number): {
  classification: RiskClassification;
  recommendedAction: string;
} {
  if (score >= RISK_THRESHOLDS.HIGH_MIN) {
    return {
      classification: 'HIGH',
      recommendedAction: RECOMMENDED_ACTIONS.HIGH,
    };
  }
  if (score >= RISK_THRESHOLDS.LOW_MAX + 1) {
    return {
      classification: 'MEDIUM',
      recommendedAction: RECOMMENDED_ACTIONS.MEDIUM,
    };
  }
  return {
    classification: 'LOW',
    recommendedAction: RECOMMENDED_ACTIONS.LOW,
  };
}

export function evaluateTransactionAssessment(
  db: DatabaseSync,
  input: AssessTransactionInput,
  options?: { persist?: boolean; actor?: string; actorRole?: string }
): AssessmentResult {
  const persist = options?.persist ?? true;
  const actor = options?.actor ?? 'simulator';
  const actorRole = options?.actorRole ?? 'analyst';
  const nowIso = input.timestamp || new Date().toISOString();

  const sender = db
    .prepare('SELECT id, holder_name, mean_amount, std_amount, usual_hour_start, usual_hour_end, usual_types, flagged_indicator FROM accounts WHERE id = ?')
    .get(input.senderId) as SenderAccountRow | undefined;

  const senderBaseline: SenderAccountRow = sender || {
    id: input.senderId,
    holder_name: input.senderId,
    mean_amount: 450,
    std_amount: 180,
    usual_hour_start: 8,
    usual_hour_end: 21,
    usual_types: 'ach,p2p',
    flagged_indicator: 0,
  };

  const indicators: ContributingIndicator[] = [];

  // 1. IDENTITY (IIP)
  const loginHour = input.loginHour ?? new Date(nowIso).getUTCHours();
  const ipGeoMismatch = Boolean(input.ipGeoMismatch);
  const failedLogins = Math.max(0, Math.min(10, Math.floor(input.failedLogins ?? 0)));
  const sessionAnomaly = Boolean(input.sessionAnomaly);

  let identityScore = 0;
  if (input.deviceFamiliarity === 'new') {
    identityScore += 24;
    indicators.push({
      module: 'IIP',
      indicator: 'Unrecognized device fingerprint',
      impactPoints: 24,
      severity: 'medium',
      detail: 'Login originated from a device not previously paired with this synthetic profile.',
    });
  } else if (input.deviceFamiliarity === 'recent') {
    identityScore += 10;
    indicators.push({
      module: 'IIP',
      indicator: 'Recently added device (<7 days)',
      impactPoints: 10,
      severity: 'low',
      detail: 'Device was recently enrolled and has limited historical baseline.',
    });
  }

  const outsideUsualHours = !isHourInWindow(loginHour, senderBaseline.usual_hour_start, senderBaseline.usual_hour_end);
  if (outsideUsualHours) {
    const deepNight = loginHour >= 1 && loginHour <= 5;
    const pts = deepNight ? 24 : 16;
    identityScore += pts;
    indicators.push({
      module: 'IIP',
      indicator: `Off-hours login (${String(loginHour).padStart(2, '0')}:00 UTC)`,
      impactPoints: pts,
      severity: deepNight ? 'high' : 'medium',
      detail: `Usual synthetic window is ${senderBaseline.usual_hour_start}:00–${senderBaseline.usual_hour_end}:00 UTC.`,
    });
  }

  if (ipGeoMismatch) {
    identityScore += 22;
    indicators.push({
      module: 'IIP',
      indicator: 'IP geolocation mismatch',
      impactPoints: 22,
      severity: 'medium',
      detail: 'Session IP region differs from account home region.',
    });
  }

  if (failedLogins > 0) {
    const pts = failedLogins >= 3 ? 26 : failedLogins === 2 ? 16 : 8;
    identityScore += pts;
    indicators.push({
      module: 'IIP',
      indicator: `${failedLogins} recent failed login attempt(s)`,
      impactPoints: pts,
      severity: failedLogins >= 3 ? 'high' : 'medium',
      detail: 'Repeated authentication failures preceded this transfer request.',
    });
  }

  if (sessionAnomaly) {
    identityScore += 18;
    indicators.push({
      module: 'IIP',
      indicator: 'Session telemetry anomaly',
      impactPoints: 18,
      severity: 'medium',
      detail: 'Rapid session context change detected during active authentication.',
    });
  }

  identityScore = Math.min(100, identityScore);

  const recommendedVerification =
    identityScore >= 60
      ? 'Step-up biometric verification + out-of-band confirmation'
      : identityScore >= 30
        ? 'Additional device/session confirmation prompt'
        : 'Standard session verification sufficient';

  // 2. TRANSACTION (STA)
  const zScoreRaw = (input.amount - senderBaseline.mean_amount) / Math.max(senderBaseline.std_amount, 50);
  const zScore = Number(zScoreRaw.toFixed(2));
  let txScore = 0;

  if (zScore > 1.2) {
    const zPts = Math.min(34, Math.round((zScore - 1.0) * 8.5));
    txScore += zPts;
    indicators.push({
      module: 'STA',
      indicator: `Amount ${zScore}σ above customer mean ($${senderBaseline.mean_amount.toFixed(0)})`,
      impactPoints: zPts,
      severity: zScore >= 3.5 ? 'high' : 'medium',
      detail: `Transfer of $${input.amount.toLocaleString()} deviates from baseline mean $${senderBaseline.mean_amount.toFixed(0)} (±$${senderBaseline.std_amount.toFixed(0)}).`,
    });
  }

  const recentCountRow = db
    .prepare(
      `SELECT COUNT(*) as cnt FROM transactions WHERE sender_id = ? AND datetime(timestamp) >= datetime(?, '-24 hours')`
    )
    .get(input.senderId, nowIso) as { cnt: number };
  const txCount24h = input.txCount24hOverride ?? recentCountRow.cnt;

  if (txCount24h >= 3) {
    const freqPts = txCount24h >= 7 ? 28 : txCount24h >= 5 ? 20 : 12;
    txScore += freqPts;
    indicators.push({
      module: 'STA',
      indicator: `Elevated 24h velocity (${txCount24h} transfers)`,
      impactPoints: freqPts,
      severity: txCount24h >= 5 ? 'high' : 'medium',
      detail: `Sender initiated ${txCount24h} transactions in the trailing 24-hour window.`,
    });
  }

  if (input.newBeneficiary) {
    txScore += 20;
    indicators.push({
      module: 'STA',
      indicator: 'First-time beneficiary transfer',
      impactPoints: 20,
      severity: 'medium',
      detail: `No prior settled relationship between ${input.senderId} and ${input.receiverId}.`,
    });
  }

  const typeWeight =
    input.txType === 'wire' || input.txType === 'instant_transfer'
      ? 9
      : input.txType === 'card_not_present'
        ? 6
        : 2;
  txScore += typeWeight;
  if (typeWeight >= 6) {
    indicators.push({
      module: 'STA',
      indicator: `Irreversible / fast-rail channel (${input.txType})`,
      impactPoints: typeWeight,
      severity: 'low',
      detail: 'Rail carries faster settlement finality and reduced recall window.',
    });
  }

  const thresholdCheck = isNearRoundThreshold(input.amount);
  if (thresholdCheck.near && thresholdCheck.threshold) {
    txScore += 18;
    indicators.push({
      module: 'STA',
      indicator: `Amount positioned just below $${thresholdCheck.threshold.toLocaleString()} threshold`,
      impactPoints: 18,
      severity: 'medium',
      detail: `Transfer amount ($${input.amount.toLocaleString()}) falls within 6% below a common reporting threshold.`,
    });
  }

  txScore = Math.min(100, txScore);

  // 3. NETWORK (AMND)
  const receiverAnalysis = analyzeAccountNetwork(db, input.receiverId, {
    senderId: input.senderId,
    receiverId: input.receiverId,
    amount: input.amount,
    timestamp: nowIso,
  });
  const senderAnalysis = analyzeAccountNetwork(db, input.senderId);

  const networkScore = Math.min(
    100,
    Math.max(
      receiverAnalysis.networkScore,
      Math.round(receiverAnalysis.networkScore * 0.85 + senderAnalysis.networkScore * 0.15)
    )
  );

  for (const reason of receiverAnalysis.suspiciousIndicators.slice(0, 3)) {
    indicators.push({
      module: 'AMND',
      indicator: `Receiver network signal: ${reason}`,
      impactPoints: Math.max(8, Math.round(receiverAnalysis.networkScore / Math.max(1, receiverAnalysis.suspiciousIndicators.length))),
      severity: receiverAnalysis.networkScore >= 60 ? 'high' : 'medium',
      detail: `Graph analysis on ${input.receiverId} (in-degree ${receiverAnalysis.inDegree}, out-degree ${receiverAnalysis.outDegree}, confidence ${receiverAnalysis.investigationConfidence}%).`,
    });
  }

  // 4. BEHAVIOURAL
  const amountRatio = Number((input.amount / Math.max(senderBaseline.mean_amount, 1)).toFixed(2));
  const sessionSpeedSec = Math.max(5, input.sessionSpeedSec ?? 180);
  const usualTypes = senderBaseline.usual_types.split(',').map((t) => t.trim());
  const unusualChannel = !usualTypes.includes(input.txType);

  let behaviouralScore = 0;
  if (amountRatio >= 2.5) {
    const pts = Math.min(24, Math.round((amountRatio - 1.5) * 6));
    behaviouralScore += pts;
    indicators.push({
      module: 'Behavioural',
      indicator: `Transfer is ${amountRatio}x sender's typical amount`,
      impactPoints: pts,
      severity: amountRatio >= 4 ? 'high' : 'medium',
      detail: 'Sizing diverges from established account expenditure baseline.',
    });
  }

  if (input.newBeneficiary) {
    behaviouralScore += 20;
  }

  if (outsideUsualHours) {
    behaviouralScore += 18;
  }

  if (sessionSpeedSec <= 45) {
    behaviouralScore += 28;
    indicators.push({
      module: 'Behavioural',
      indicator: `Rapid beneficiary-add & transfer (${sessionSpeedSec}s session)`,
      impactPoints: 28,
      severity: 'high',
      detail: 'Navigation cadence from login/beneficiary creation to submit was compressed compared to normal human flow.',
    });
  } else if (sessionSpeedSec <= 90) {
    behaviouralScore += 12;
  }

  if (unusualChannel) {
    behaviouralScore += 12;
    indicators.push({
      module: 'Behavioural',
      indicator: `Unusual transfer rail (${input.txType}) for this account`,
      impactPoints: 12,
      severity: 'low',
      detail: `Customer historically uses ${usualTypes.join(', ')}.`,
    });
  }

  behaviouralScore = Math.min(100, behaviouralScore);

  // 5. THREAT INTEL (CFTI + PPFIC)
  const activeIndicators = db
    .prepare(
      `SELECT id, indicator_type, indicator_value, pattern_name, confidence, age_days, source_module
       FROM threat_indicators
       WHERE active = 1 AND (indicator_value = ? OR indicator_value = ? OR indicator_type = 'pattern')`
    )
    .all(input.receiverId, input.senderId) as Array<{
    id: string;
    indicator_type: string;
    indicator_value: string;
    pattern_name: string;
    confidence: number;
    age_days: number;
    source_module: string;
  }>;

  const matchedIndicators: AssessmentResult['moduleDetails']['cfti']['matchedIndicators'] = [];
  let threatIntelScore = 0;

  for (const ti of activeIndicators) {
    const directAccountMatch = ti.indicator_value === input.receiverId || ti.indicator_value === input.senderId;
    const patternMatch =
      (ti.indicator_value === 'rapid_beneficiary_wire' && input.newBeneficiary && sessionSpeedSec <= 60) ||
      (ti.indicator_value === 'structuring_threshold' && thresholdCheck.near);

    if (!directAccountMatch && !patternMatch) continue;

    const recencyFactor = Math.max(0.3, Math.exp(-ti.age_days / 45));
    const basePts = directAccountMatch ? 42 : 24;
    const weightedPts = Math.round(basePts * ti.confidence * recencyFactor);
    threatIntelScore += weightedPts;

    matchedIndicators.push({
      id: ti.id,
      patternName: ti.pattern_name,
      confidence: ti.confidence,
      ageDays: ti.age_days,
      sourceModule: ti.source_module,
    });

    indicators.push({
      module: 'CFTI/PPFIC',
      indicator: `Threat intel match: ${ti.pattern_name}`,
      impactPoints: weightedPts,
      severity: weightedPts >= 25 ? 'high' : 'medium',
      detail: `Matched ${ti.source_module} indicator (confidence ${(ti.confidence * 100).toFixed(0)}%, age ${ti.age_days}d).`,
    });
  }

  // PPFIC pseudonymized cross-bank matching
  const ppficMatches = ppficMatcher.findCrossBankMatches(db, [input.receiverId, input.senderId]);
  for (const pm of ppficMatches) {
    const ppficPts = Math.min(35, Math.round(16 * pm.crossBankCount * pm.aggregatedConfidence));
    threatIntelScore += ppficPts;
    indicators.push({
      module: 'CFTI/PPFIC',
      indicator: `Cross-bank pseudonymized match (${pm.banksContributing.join(', ')})`,
      impactPoints: ppficPts,
      severity: pm.crossBankCount >= 2 ? 'high' : 'medium',
      detail: `Permitted indicator shared across ${pm.crossBankCount} simulated partner bank(s) with ${(pm.aggregatedConfidence * 100).toFixed(0)}% aggregated confidence.`,
    });
  }

  threatIntelScore = Math.min(100, threatIntelScore);

  // CENTRAL RISK ENGINE AGGREGATION
  const weights = getEngineWeights(db);
  let overallScore = Number(
    (
      weights.identity * identityScore +
      weights.transaction * txScore +
      weights.network * networkScore +
      weights.behavioural * behaviouralScore +
      weights.threatIntel * threatIntelScore
    ).toFixed(1)
  );

  // Guardrail invariant: a new device or geo mismatch alone (when network, threatIntel, and other high-risk cues are absent)
  // must NOT push the score into HIGH (>= 60).
  const onlyIdentityFriction =
    networkScore < 20 &&
    threatIntelScore === 0 &&
    !input.newBeneficiary &&
    failedLogins === 0 &&
    !sessionAnomaly &&
    sessionSpeedSec > 60;
  if (onlyIdentityFriction && overallScore >= RISK_THRESHOLDS.HIGH_MIN) {
    overallScore = 54.0;
  }

  overallScore = Math.min(100, Math.max(0, overallScore));

  const { classification, recommendedAction } = classifyScore(overallScore);

  const rankedIndicators = [...indicators].sort((a, b) => b.impactPoints - a.impactPoints);

  const topReasons = rankedIndicators
    .slice(0, 3)
    .map((i) => i.indicator.toLowerCase())
    .join('; ');

  const plainLanguageExplanation =
    rankedIndicators.length === 0
      ? `Pre-authorization assessment scored ${overallScore}/100 (${classification}). All six signal modules aligned with the sender's synthetic baseline and clean network topology. Recommended action: ${recommendedAction}.`
      : `Pre-authorization assessment scored ${overallScore}/100 (${classification}), triggering "${recommendedAction}". Primary contributing signals include: ${topReasons}. These indicators reflect elevated statistical or structural anomaly—not proof of fraud.`;

  const assessmentId = `ASM-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;

  const result: AssessmentResult = {
    assessmentId,
    timestamp: nowIso,
    senderId: input.senderId,
    receiverId: input.receiverId,
    amount: input.amount,
    txType: input.txType,
    overallScore,
    classification,
    recommendedAction,
    investigationConfidence: receiverAnalysis.investigationConfidence,
    componentScores: {
      identity: identityScore,
      transaction: txScore,
      network: networkScore,
      behavioural: behaviouralScore,
      threatIntel: threatIntelScore,
    },
    weights,
    contributingIndicators: rankedIndicators,
    plainLanguageExplanation,
    policyDisclaimer:
      'Prototype thresholds (0–29 LOW, 30–59 MEDIUM, 60–100 HIGH) are synthetic policy rules for demonstration and do not establish fraud.',
    moduleDetails: {
      iip: {
        score: identityScore,
        deviceFamiliarity: input.deviceFamiliarity,
        loginHour,
        usualWindow: `${senderBaseline.usual_hour_start}:00–${senderBaseline.usual_hour_end}:00 UTC`,
        ipGeoMismatch,
        failedLogins,
        sessionAnomaly,
        recommendedVerification,
      },
      sta: {
        score: txScore,
        zScore,
        senderMean: senderBaseline.mean_amount,
        senderStd: senderBaseline.std_amount,
        txCount24h,
        newBeneficiary: input.newBeneficiary,
        nearThreshold: thresholdCheck.near,
      },
      amnd: {
        score: networkScore,
        receiverNetworkScore: receiverAnalysis.networkScore,
        senderNetworkScore: senderAnalysis.networkScore,
        fanInCount: receiverAnalysis.uniqueSenders,
        rapidForwardingCount: receiverAnalysis.rapidForwardingEvents.length,
        chainDepth: receiverAnalysis.chainDepth,
        proximityToFlagged: receiverAnalysis.proximityToFlagged,
        clusterDensity: receiverAnalysis.clusterDensity,
        investigationConfidence: receiverAnalysis.investigationConfidence,
      },
      behavioural: {
        score: behaviouralScore,
        amountRatio,
        offHoursTransfer: outsideUsualHours,
        sessionSpeedSec,
        unusualChannel,
      },
      cfti: {
        score: threatIntelScore,
        matchedIndicators,
        ppficMatches: ppficMatches.map((m) => ({
          pseudonymHash: m.pseudonymHash,
          banksContributing: m.banksContributing,
          aggregatedConfidence: m.aggregatedConfidence,
        })),
      },
    },
  };

  if (persist) {
    db.prepare(`
      INSERT INTO assessments (
        id, created_at, actor, sender_id, receiver_id, amount, tx_type,
        overall_score, classification, recommended_action,
        identity_score, transaction_score, network_score, behavioural_score, threat_intel_score,
        payload_json, result_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      assessmentId,
      nowIso,
      actor,
      input.senderId,
      input.receiverId,
      input.amount,
      input.txType,
      overallScore,
      classification,
      recommendedAction,
      identityScore,
      txScore,
      networkScore,
      behaviouralScore,
      threatIntelScore,
      JSON.stringify(input),
      JSON.stringify(result)
    );

    logAudit(
      db,
      actor,
      actorRole,
      'ASSESS_TRANSACTION',
      'assessment',
      assessmentId,
      `Assessed ${input.senderId} -> ${input.receiverId} ($${input.amount}) = ${overallScore} (${classification})`
    );
  }

  return result;
}
