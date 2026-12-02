import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { DEFAULT_RISK_WEIGHTS, type RiskWeights } from './config.ts';

let dbInstance: DatabaseSync | null = null;

export function getDb(): DatabaseSync {
  if (dbInstance) return dbInstance;

  const customPath = process.env.SQLITE_PATH?.trim();
  const dbPath = customPath
    ? path.resolve(customPath)
    : path.join(path.resolve(process.cwd(), 'data'), 'finomal.sqlite');
  const parentDir = path.dirname(dbPath);
  if (!fs.existsSync(parentDir)) {
    fs.mkdirSync(parentDir, { recursive: true });
  }
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  initSchema(db);
  dbInstance = db;
  return db;
}

export function createMemoryDb(): DatabaseSync {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON;');
  initSchema(db);
  return db;
}

export function initSchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS engine_config (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      identity_weight REAL NOT NULL,
      transaction_weight REAL NOT NULL,
      network_weight REAL NOT NULL,
      behavioural_weight REAL NOT NULL,
      threat_intel_weight REAL NOT NULL,
      updated_at TEXT NOT NULL,
      updated_by TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT UNIQUE NOT NULL,
      display_name TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('analyst', 'supervisor', 'admin')),
      password_hash TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS accounts (
      id TEXT PRIMARY KEY,
      holder_name TEXT NOT NULL,
      segment TEXT NOT NULL,
      mean_amount REAL NOT NULL,
      std_amount REAL NOT NULL,
      usual_hour_start INTEGER NOT NULL,
      usual_hour_end INTEGER NOT NULL,
      usual_types TEXT NOT NULL,
      known_devices TEXT NOT NULL,
      home_region TEXT NOT NULL,
      flagged_indicator INTEGER NOT NULL DEFAULT 0,
      indicator_reason TEXT,
      account_age_days INTEGER NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS transactions (
      id TEXT PRIMARY KEY,
      sender_id TEXT NOT NULL,
      receiver_id TEXT NOT NULL,
      amount REAL NOT NULL,
      tx_type TEXT NOT NULL,
      timestamp TEXT NOT NULL,
      device_familiarity TEXT NOT NULL,
      new_beneficiary INTEGER NOT NULL DEFAULT 0,
      ip_geo_mismatch INTEGER NOT NULL DEFAULT 0,
      failed_logins INTEGER NOT NULL DEFAULT 0,
      session_anomaly INTEGER NOT NULL DEFAULT 0,
      session_speed_sec INTEGER NOT NULL DEFAULT 180,
      login_hour INTEGER NOT NULL,
      overall_score REAL NOT NULL,
      classification TEXT NOT NULL,
      is_suspicious_link INTEGER NOT NULL DEFAULT 0,
      assessment_json TEXT NOT NULL,
      FOREIGN KEY (sender_id) REFERENCES accounts(id),
      FOREIGN KEY (receiver_id) REFERENCES accounts(id)
    );

    CREATE TABLE IF NOT EXISTS login_events (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL,
      timestamp TEXT NOT NULL,
      device_id TEXT NOT NULL,
      device_familiarity TEXT NOT NULL,
      region TEXT NOT NULL,
      ip_geo_mismatch INTEGER NOT NULL DEFAULT 0,
      failed_attempts INTEGER NOT NULL DEFAULT 0,
      login_hour INTEGER NOT NULL,
      session_anomaly INTEGER NOT NULL DEFAULT 0,
      identity_score REAL NOT NULL,
      recommended_step TEXT NOT NULL,
      FOREIGN KEY (account_id) REFERENCES accounts(id)
    );

    CREATE TABLE IF NOT EXISTS threat_indicators (
      id TEXT PRIMARY KEY,
      indicator_type TEXT NOT NULL,
      indicator_value TEXT NOT NULL,
      pattern_name TEXT NOT NULL,
      confidence REAL NOT NULL,
      age_days INTEGER NOT NULL,
      source_module TEXT NOT NULL,
      description TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ppfic_bank_records (
      id TEXT PRIMARY KEY,
      bank_id TEXT NOT NULL CHECK (bank_id IN ('Bank A', 'Bank B', 'Bank C')),
      raw_synthetic_ref TEXT NOT NULL,
      pseudonym_hash TEXT NOT NULL,
      permitted_indicator TEXT NOT NULL,
      severity TEXT NOT NULL,
      confidence REAL NOT NULL,
      observed_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS assessments (
      id TEXT PRIMARY KEY,
      created_at TEXT NOT NULL,
      actor TEXT NOT NULL,
      sender_id TEXT NOT NULL,
      receiver_id TEXT NOT NULL,
      amount REAL NOT NULL,
      tx_type TEXT NOT NULL,
      overall_score REAL NOT NULL,
      classification TEXT NOT NULL,
      recommended_action TEXT NOT NULL,
      identity_score REAL NOT NULL,
      transaction_score REAL NOT NULL,
      network_score REAL NOT NULL,
      behavioural_score REAL NOT NULL,
      threat_intel_score REAL NOT NULL,
      payload_json TEXT NOT NULL,
      result_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS cases (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      status TEXT NOT NULL,
      priority TEXT NOT NULL,
      account_id TEXT NOT NULL,
      transaction_id TEXT,
      assessment_id TEXT,
      overall_score REAL NOT NULL,
      confidence REAL NOT NULL,
      assigned_to TEXT NOT NULL,
      summary TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS case_notes (
      id TEXT PRIMARY KEY,
      case_id TEXT NOT NULL,
      author TEXT NOT NULL,
      author_role TEXT NOT NULL,
      note_text TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (case_id) REFERENCES cases(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS case_evidence (
      id TEXT PRIMARY KEY,
      case_id TEXT NOT NULL,
      evidence_type TEXT NOT NULL,
      reference_id TEXT NOT NULL,
      summary TEXT NOT NULL,
      added_by TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (case_id) REFERENCES cases(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS analyst_feedback (
      id TEXT PRIMARY KEY,
      case_id TEXT,
      assessment_id TEXT,
      account_id TEXT NOT NULL,
      verdict TEXT NOT NULL CHECK (verdict IN ('confirmed_suspicious', 'false_positive', 'needs_monitoring')),
      rationale TEXT NOT NULL,
      submitted_by TEXT NOT NULL,
      validated_by_analyst TEXT,
      approved_by_supervisor TEXT,
      status TEXT NOT NULL CHECK (status IN ('pending_validation', 'analyst_validated', 'supervisor_approved', 'rejected')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS model_updates (
      id TEXT PRIMARY KEY,
      version_label TEXT NOT NULL,
      change_summary TEXT NOT NULL,
      feedback_count INTEGER NOT NULL,
      proposed_by TEXT NOT NULL,
      analyst_validated_by TEXT,
      analyst_validated_at TEXT,
      supervisor_approved_by TEXT,
      supervisor_approved_at TEXT,
      status TEXT NOT NULL CHECK (status IN ('proposed', 'analyst_validated', 'approved', 'rejected')),
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      timestamp TEXT NOT NULL,
      actor TEXT NOT NULL,
      actor_role TEXT NOT NULL,
      action TEXT NOT NULL,
      resource_type TEXT NOT NULL,
      resource_id TEXT NOT NULL,
      details TEXT NOT NULL
    );
  `);

  const existingConfig = db.prepare('SELECT id FROM engine_config WHERE id = 1').get();
  if (!existingConfig) {
    db.prepare(`
      INSERT INTO engine_config (
        id, identity_weight, transaction_weight, network_weight,
        behavioural_weight, threat_intel_weight, updated_at, updated_by
      ) VALUES (1, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      DEFAULT_RISK_WEIGHTS.identity,
      DEFAULT_RISK_WEIGHTS.transaction,
      DEFAULT_RISK_WEIGHTS.network,
      DEFAULT_RISK_WEIGHTS.behavioural,
      DEFAULT_RISK_WEIGHTS.threatIntel,
      new Date().toISOString(),
      'system'
    );
  }
}

export function getEngineWeights(db: DatabaseSync): RiskWeights {
  const row = db.prepare('SELECT * FROM engine_config WHERE id = 1').get() as Record<string, number> | undefined;
  if (!row) return { ...DEFAULT_RISK_WEIGHTS };
  return {
    identity: Number(row.identity_weight),
    transaction: Number(row.transaction_weight),
    network: Number(row.network_weight),
    behavioural: Number(row.behavioural_weight),
    threatIntel: Number(row.threat_intel_weight),
  };
}

export function updateEngineWeights(db: DatabaseSync, weights: RiskWeights, updatedBy: string): RiskWeights {
  db.prepare(`
    UPDATE engine_config
    SET identity_weight = ?, transaction_weight = ?, network_weight = ?,
        behavioural_weight = ?, threat_intel_weight = ?, updated_at = ?, updated_by = ?
    WHERE id = 1
  `).run(
    weights.identity,
    weights.transaction,
    weights.network,
    weights.behavioural,
    weights.threatIntel,
    new Date().toISOString(),
    updatedBy
  );
  return getEngineWeights(db);
}

export function logAudit(
  db: DatabaseSync,
  actor: string,
  actorRole: string,
  action: string,
  resourceType: string,
  resourceId: string,
  details: string
): void {
  const id = `AUD-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  db.prepare(`
    INSERT INTO audit_logs (id, timestamp, actor, actor_role, action, resource_type, resource_id, details)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, new Date().toISOString(), actor, actorRole, action, resourceType, resourceId, details);
}
