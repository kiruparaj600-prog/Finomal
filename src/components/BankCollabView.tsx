import React, { useEffect, useState } from 'react';
import { Building2, Search, ShieldAlert } from 'lucide-react';
import { apiRequest } from '../api';

interface CrossBankMatch {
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

interface BankDatasetRecord {
  id: string;
  bankId: string;
  syntheticAccountHint: string;
  pseudonymHash: string;
  permittedIndicator: string;
  severity: string;
  confidence: number;
  observedAt: string;
}

export const BankCollabView: React.FC = () => {
  const [modeLabel, setModeLabel] = useState('PROTOTYPE: pseudonymized matching, NOT cryptographic PSI.');
  const [matches, setMatches] = useState<CrossBankMatch[]>([]);
  const [records, setRecords] = useState<BankDatasetRecord[]>([]);
  const [lookupInput, setLookupInput] = useState('ACC-2010');
  const [lookupResult, setLookupResult] = useState<{ pseudonymHash: string; matches: CrossBankMatch[] } | null>(null);
  const [activeBank, setActiveBank] = useState<'ALL' | 'Bank A' | 'Bank B' | 'Bank C'>('ALL');

  useEffect(() => {
    apiRequest<{
      modeLabel: string;
      matches: CrossBankMatch[];
      bankDatasets: BankDatasetRecord[];
    }>('/api/ppfic').then((res) => {
      setModeLabel(res.modeLabel);
      setMatches(res.matches);
      setRecords(res.bankDatasets);
    });
  }, []);

  const handleLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lookupInput.trim()) return;
    const res = await apiRequest<{ pseudonymHash: string; matches: CrossBankMatch[] }>('/api/ppfic/match', {
      method: 'POST',
      body: JSON.stringify({ accountRef: lookupInput }),
    });
    setLookupResult(res);
  };

  const filteredRecords = records.filter((r) => (activeBank === 'ALL' ? true : r.bankId === activeBank));

  return (
    <div className="space-y-6">
      <div className="rounded-lg border border-amber-500/40 bg-[#111827] p-5">
        <div className="flex items-start gap-3">
          <ShieldAlert className="mt-0.5 h-5 w-5 text-amber-400 shrink-0" />
          <div>
            <div className="font-mono text-xs font-semibold text-amber-300">{modeLabel}</div>
            <h2 className="mt-1 text-base font-semibold text-slate-100">
              Privacy-Preserving Financial Intelligence Collaboration (PPFIC)
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              Simulates three partner institutions (Bank A, Bank B, Bank C) comparing salted SHA-256 pseudonymous account references and permitted risk indicators only—never raw PII, customer names, or balances. Implemented behind a swappable <code className="font-mono text-cyan-300">PrivateSetIntersectionProvider</code> interface so cryptographic ECDH-PSI can be dropped in without changing callers.
            </p>
          </div>
        </div>
      </div>

      {/* Live Pseudonymous Hash Matcher */}
      <form onSubmit={handleLookup} className="rounded-lg border border-slate-800 bg-[#111827] p-5">
        <div className="text-sm font-semibold text-slate-100">Query Cross-Bank Pseudonymous Reference</div>
        <div className="mt-3 flex flex-wrap gap-2">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
            <input
              type="text"
              value={lookupInput}
              onChange={(e) => setLookupInput(e.target.value)}
              placeholder="Enter synthetic account ref (e.g., ACC-2010 or ACC-2007)"
              className="w-full rounded border border-slate-700 bg-[#0B1120] py-2 pl-9 pr-3 font-mono text-xs text-slate-100"
            />
          </div>
          <button
            type="submit"
            className="rounded bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-500"
          >
            Compute Salted Token & Match
          </button>
        </div>

        {lookupResult && (
          <div className="mt-3 rounded border border-slate-800 bg-[#0B1120] p-3 text-xs">
            <div className="font-mono text-cyan-300">
              Salted Pseudonym Token: {lookupResult.pseudonymHash}
            </div>
            <div className="mt-1 text-slate-300">
              {lookupResult.matches.length === 0
                ? 'No cross-bank indicator matches found for this pseudonym.'
                : `Matched ${lookupResult.matches[0].crossBankCount} contributing bank(s): ${lookupResult.matches[0].banksContributing.join(', ')} (aggregated confidence ${(lookupResult.matches[0].aggregatedConfidence * 100).toFixed(0)}%).`}
            </div>
          </div>
        )}
      </form>

      {/* Aggregated Cross-Bank Findings */}
      <div className="rounded-lg border border-slate-800 bg-[#111827] p-5">
        <h3 className="text-sm font-semibold text-slate-100">Aggregated Cross-Bank Indicator Matches</h3>
        <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
          {matches.map((m) => (
            <div key={m.pseudonymHash} className="rounded border border-slate-800 bg-[#0B1120] p-4 text-xs">
              <div className="flex items-center justify-between font-mono">
                <span className="text-cyan-300">Token {m.pseudonymHash}</span>
                <span className="text-amber-300 tabular-nums">
                  {m.crossBankCount} Bank(s) · {(m.aggregatedConfidence * 100).toFixed(0)}% conf
                </span>
              </div>
              <div className="mt-1 text-slate-400">
                Synthetic ref: {m.syntheticAccountHint} · Contributing: {m.banksContributing.join(', ')}
              </div>
              <ul className="mt-2 space-y-1 border-t border-slate-800 pt-2 text-slate-300">
                {m.indicators.map((ind, idx) => (
                  <li key={idx}>
                    <span className="font-medium text-slate-200">{ind.bankId}:</span> {ind.permittedIndicator}{' '}
                    <span className="text-slate-500">({(ind.confidence * 100).toFixed(0)}%)</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>

      {/* Individual Bank Synthetic Datasets */}
      <div className="rounded-lg border border-slate-800 bg-[#111827]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 px-5 py-3.5">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
            <Building2 className="h-4 w-4 text-cyan-400" />
            Simulated Partner Datasets (Permitted Risk Indicators Only)
          </div>
          <div className="flex items-center rounded border border-slate-800 bg-[#0B1120] p-0.5 text-xs">
            {(['ALL', 'Bank A', 'Bank B', 'Bank C'] as const).map((b) => (
              <button
                key={b}
                type="button"
                onClick={() => setActiveBank(b)}
                className={`rounded px-2.5 py-1 font-medium ${
                  activeBank === b ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {b}
              </button>
            ))}
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 text-slate-400">
              <tr>
                <th className="px-4 py-3 font-medium">Institution</th>
                <th className="px-4 py-3 font-medium">Pseudonym Hash</th>
                <th className="px-4 py-3 font-medium">Permitted Indicator</th>
                <th className="px-4 py-3 font-medium">Severity</th>
                <th className="px-4 py-3 font-medium text-right">Confidence</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {filteredRecords.map((r) => (
                <tr key={r.id} className="hover:bg-slate-800/30">
                  <td className="px-4 py-2.5 font-medium text-slate-200">{r.bankId}</td>
                  <td className="px-4 py-2.5 font-mono text-cyan-300">{r.pseudonymHash}</td>
                  <td className="px-4 py-2.5 text-slate-300">{r.permittedIndicator}</td>
                  <td className="px-4 py-2.5 capitalize text-slate-300">{r.severity}</td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-200">
                    {(r.confidence * 100).toFixed(0)}%
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
