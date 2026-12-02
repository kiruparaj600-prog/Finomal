import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { getPpficSalt } from './config.ts';

export interface CrossBankIndicatorMatch {
  pseudonymHash: string;
  syntheticAccountHint: string;
  banksContributing: string[];
  indicators: Array<{
    bankId: string;
    permittedIndicator: string;
    severity: string;
    confidence: number;
    observedAt: string;
  }>;
  aggregatedConfidence: number;
  crossBankCount: number;
}

/**
 * Architectural adapter interface so a real cryptographic Private Set Intersection
 * protocol (e.g., ECDH-PSI or OPRF-based PSI) can replace PseudonymizedMatcher
 * without changing callers in the central risk engine or UI.
 */
export interface PrivateSetIntersectionProvider {
  readonly modeLabel: string;
  readonly isCryptographicPSI: boolean;
  computeToken(rawAccountRef: string): string;
  findCrossBankMatches(db: DatabaseSync, accountIds?: string[]): CrossBankIndicatorMatch[];
}

export function hashAccountRef(rawAccountRef: string, salt = getPpficSalt()): string {
  return crypto.createHash('sha256').update(`${salt}::${rawAccountRef}`).digest('hex').slice(0, 24);
}

export class PseudonymizedBankMatcher implements PrivateSetIntersectionProvider {
  readonly modeLabel = 'PROTOTYPE: pseudonymized matching, NOT cryptographic PSI.';
  readonly isCryptographicPSI = false;

  computeToken(rawAccountRef: string): string {
    return hashAccountRef(rawAccountRef);
  }

  findCrossBankMatches(db: DatabaseSync, accountIds?: string[]): CrossBankIndicatorMatch[] {
    const rows = db.prepare(`
      SELECT bank_id, raw_synthetic_ref, pseudonym_hash, permitted_indicator, severity, confidence, observed_at
      FROM ppfic_bank_records
      ORDER BY observed_at DESC
    `).all() as Array<{
      bank_id: string;
      raw_synthetic_ref: string;
      pseudonym_hash: string;
      permitted_indicator: string;
      severity: string;
      confidence: number;
      observed_at: string;
    }>;

    const targetHashes = accountIds ? new Set(accountIds.map((id) => this.computeToken(id))) : null;

    const grouped = new Map<string, typeof rows>();
    for (const row of rows) {
      if (targetHashes && !targetHashes.has(row.pseudonym_hash)) continue;
      const list = grouped.get(row.pseudonym_hash) || [];
      list.push(row);
      grouped.set(row.pseudonym_hash, list);
    }

    const matches: CrossBankIndicatorMatch[] = [];
    for (const [pseudonymHash, entries] of grouped.entries()) {
      const banks = Array.from(new Set(entries.map((e) => e.bank_id))).sort();
      const maxConf = Math.max(...entries.map((e) => e.confidence));
      const boost = banks.length > 1 ? Math.min(0.18, (banks.length - 1) * 0.08) : 0;
      matches.push({
        pseudonymHash,
        syntheticAccountHint: entries[0].raw_synthetic_ref,
        banksContributing: banks,
        indicators: entries.map((e) => ({
          bankId: e.bank_id,
          permittedIndicator: e.permitted_indicator,
          severity: e.severity,
          confidence: e.confidence,
          observedAt: e.observed_at,
        })),
        aggregatedConfidence: Number(Math.min(0.99, maxConf + boost).toFixed(2)),
        crossBankCount: banks.length,
      });
    }

    return matches.sort((a, b) => b.crossBankCount - a.crossBankCount || b.aggregatedConfidence - a.aggregatedConfidence);
  }
}

export const ppficMatcher: PrivateSetIntersectionProvider = new PseudonymizedBankMatcher();
