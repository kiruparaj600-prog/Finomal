import crypto from 'node:crypto';

export interface RiskWeights {
  identity: number;
  transaction: number;
  network: number;
  behavioural: number;
  threatIntel: number;
}

export const DEFAULT_RISK_WEIGHTS: RiskWeights = {
  identity: 0.20,
  transaction: 0.25,
  network: 0.25,
  behavioural: 0.15,
  threatIntel: 0.15,
};

// Prototype thresholds (explicitly not validated production banking rules)
export const RISK_THRESHOLDS = {
  LOW_MAX: 29,
  MEDIUM_MAX: 59,
  HIGH_MIN: 60,
} as const;

export const RECOMMENDED_ACTIONS = {
  LOW: 'Normal authorization',
  MEDIUM: 'Additional verification',
  HIGH: 'Human review per simulated bank policy',
} as const;

export type RiskClassification = 'LOW' | 'MEDIUM' | 'HIGH';

export type UserRole = 'analyst' | 'supervisor' | 'admin';

export const CASE_STATUSES = [
  'New',
  'Under Investigation',
  'Requires Verification',
  'Closed - No Suspicious Activity',
  'Escalated for Review',
] as const;

export type CaseStatus = (typeof CASE_STATUSES)[number];

export const TRANSACTION_TYPES = [
  'ach',
  'p2p',
  'wire',
  'instant_transfer',
  'card_not_present',
] as const;

export type TransactionType = (typeof TRANSACTION_TYPES)[number];

// Ephemeral fallback secret in memory if FINOMAL_TOKEN_SECRET is not provided via environment
const EPHEMERAL_TOKEN_SECRET = crypto.randomBytes(32).toString('hex');

export function getTokenSecret(): string {
  return process.env.FINOMAL_TOKEN_SECRET?.trim() || EPHEMERAL_TOKEN_SECRET;
}

export function getAdminPasscodeEnv(): string | undefined {
  const val = process.env.FINOMAL_ADMIN_PASSCODE?.trim();
  return val && val.length > 0 ? val : undefined;
}

const EPHEMERAL_PPFIC_SALT = 'finomal-synthetic-demo-salt-2026';
export function getPpficSalt(): string {
  return process.env.FINOMAL_PPFIC_SALT?.trim() || EPHEMERAL_PPFIC_SALT;
}

export function getPort(): number {
  const raw = Number(process.env.PORT || 3000);
  return Number.isFinite(raw) && raw > 0 ? raw : 3000;
}
