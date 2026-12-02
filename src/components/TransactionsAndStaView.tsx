import React, { useEffect, useState } from 'react';
import { Search, ArrowRight } from 'lucide-react';
import { apiRequest } from '../api';
import type { AccountProfile, NavSection } from '../types';
import { riskTextColor } from './OverviewView';

interface TxRow {
  id: string;
  senderId: string;
  receiverId: string;
  amount: number;
  txType: string;
  timestamp: string;
  deviceFamiliarity: string;
  newBeneficiary: boolean;
  ipGeoMismatch: boolean;
  failedLogins: number;
  sessionAnomaly: boolean;
  sessionSpeedSec: number;
  loginHour: number;
  overallScore: number;
  classification: 'LOW' | 'MEDIUM' | 'HIGH';
  isSuspiciousLink: boolean;
}

interface TransactionsAndStaViewProps {
  mode: 'transactions' | 'smart-auth';
  accounts: AccountProfile[];
  onNavigate: (section: NavSection) => void;
  onInspectAccount: (accountId: string) => void;
}

export const TransactionsAndStaView: React.FC<TransactionsAndStaViewProps> = ({
  mode,
  accounts,
  onNavigate,
  onInspectAccount,
}) => {
  const [txs, setTxs] = useState<TxRow[]>([]);
  const [tierFilter, setTierFilter] = useState<'ALL' | 'LOW' | 'MEDIUM' | 'HIGH'>('ALL');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    setLoading(true);
    apiRequest<{ transactions: TxRow[] }>('/api/transactions')
      .then((res) => {
        if (active) setTxs(res.transactions);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const filtered = txs.filter((t) => {
    if (tierFilter !== 'ALL' && t.classification !== tierFilter) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      t.id.toLowerCase().includes(q) ||
      t.senderId.toLowerCase().includes(q) ||
      t.receiverId.toLowerCase().includes(q) ||
      t.txType.toLowerCase().includes(q)
    );
  });

  if (mode === 'smart-auth') {
    const newBenCount = txs.filter((t) => t.newBeneficiary).length;
    const nearThresholdCount = txs.filter((t) => {
      const limits = [1000, 3000, 5000, 10000];
      return limits.some((lim) => t.amount >= lim * 0.94 && t.amount < lim);
    }).length;
    const fastSessionCount = txs.filter((t) => t.sessionSpeedSec <= 45).length;

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-slate-800 bg-[#111827] p-5">
          <div>
            <h2 className="text-base font-semibold text-slate-100">Smart Transaction Authorization (STA)</h2>
            <p className="text-xs text-slate-400">
              Evaluates transfer amount z-score against sender baseline, 24h velocity, rail finality, new-beneficiary status, and threshold structuring.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('pre-transfer')}
            className="inline-flex items-center gap-1.5 rounded bg-blue-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-500 whitespace-nowrap"
          >
            Test in Simulator
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <div className="rounded-lg border border-slate-800 bg-[#111827] p-4">
            <div className="text-xs text-slate-400">New-Beneficiary Transfers</div>
            <div className="mt-1 font-mono text-2xl font-semibold text-amber-400 tabular-nums">{newBenCount}</div>
            <div className="mt-1 text-xs text-slate-500">Transfers to first-time recipients</div>
          </div>
          <div className="rounded-lg border border-slate-800 bg-[#111827] p-4">
            <div className="text-xs text-slate-400">Threshold-Adjacent Amounts</div>
            <div className="mt-1 font-mono text-2xl font-semibold text-cyan-300 tabular-nums">{nearThresholdCount}</div>
            <div className="mt-1 text-xs text-slate-500">Within 6% below $1k / $3k / $5k / $10k</div>
          </div>
          <div className="rounded-lg border border-slate-800 bg-[#111827] p-4">
            <div className="text-xs text-slate-400">Compressed Session (&le;45s)</div>
            <div className="mt-1 font-mono text-2xl font-semibold text-red-400 tabular-nums">{fastSessionCount}</div>
            <div className="mt-1 text-xs text-slate-500">Rapid beneficiary-add & submit cadence</div>
          </div>
        </div>

        <div className="rounded-lg border border-slate-800 bg-[#111827] p-5">
          <h3 className="text-sm font-semibold text-slate-100">Sender Account Baselines (Used for Z-Score Calculation)</h3>
          <p className="text-xs text-slate-400">
            Historical mean, standard deviation, active UTC window, and usual payment rails per synthetic account
          </p>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 text-slate-400">
                <tr>
                  <th className="py-2 font-medium">Account</th>
                  <th className="py-2 font-medium">Segment</th>
                  <th className="py-2 font-medium text-right">Mean</th>
                  <th className="py-2 font-medium text-right">Std Dev</th>
                  <th className="py-2 font-medium">Usual Window</th>
                  <th className="py-2 font-medium">Usual Rails</th>
                  <th className="py-2 font-medium text-right">Age (Days)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {accounts.slice(0, 14).map((acc) => (
                  <tr key={acc.id} className="hover:bg-slate-800/30">
                    <td className="py-2">
                      <button
                        type="button"
                        onClick={() => {
                          onInspectAccount(acc.id);
                          onNavigate('mule-investigation');
                        }}
                        className="font-mono text-cyan-300 hover:underline"
                      >
                        {acc.id}
                      </button>
                      <div className="text-slate-400">{acc.holderName}</div>
                    </td>
                    <td className="py-2 text-slate-300">{acc.segment}</td>
                    <td className="py-2 text-right font-mono tabular-nums text-slate-200">
                      ${acc.meanAmount.toLocaleString()}
                    </td>
                    <td className="py-2 text-right font-mono tabular-nums text-slate-400">
                      ±${acc.stdAmount.toLocaleString()}
                    </td>
                    <td className="py-2 font-mono text-slate-300">
                      {String(acc.usualHourStart).padStart(2, '0')}:00–{String(acc.usualHourEnd).padStart(2, '0')}:00
                    </td>
                    <td className="py-2 text-slate-400">{acc.usualTypes.join(', ')}</td>
                    <td className="py-2 text-right font-mono tabular-nums text-slate-300">{acc.accountAgeDays}d</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-slate-800 bg-[#111827] p-5">
        <div>
          <h2 className="text-base font-semibold text-slate-100">Transaction Monitoring Ledger</h2>
          <p className="text-xs text-slate-400">
            Searchable synthetic ledger of pre-authorized transfers and central risk engine classifications
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-500" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search ID, account, rail..."
              className="w-48 rounded border border-slate-700 bg-[#0B1120] py-1.5 pl-8 pr-2.5 text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
            />
          </div>

          <div className="flex items-center rounded border border-slate-800 bg-[#0B1120] p-0.5 text-xs">
            {(['ALL', 'LOW', 'MEDIUM', 'HIGH'] as const).map((tier) => (
              <button
                key={tier}
                type="button"
                onClick={() => setTierFilter(tier)}
                className={`rounded px-2.5 py-1 font-medium ${
                  tierFilter === tier ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {tier}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="overflow-x-auto rounded-lg border border-slate-800 bg-[#111827]">
        {loading ? (
          <div className="p-6 text-xs text-slate-400">Loading transaction ledger...</div>
        ) : (
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 text-slate-400">
              <tr>
                <th className="px-4 py-3 font-medium">TX ID</th>
                <th className="px-4 py-3 font-medium">Sender → Receiver</th>
                <th className="px-4 py-3 font-medium text-right">Amount</th>
                <th className="px-4 py-3 font-medium">Rail</th>
                <th className="px-4 py-3 font-medium">Context Signals</th>
                <th className="px-4 py-3 font-medium text-right">Score</th>
                <th className="px-4 py-3 font-medium">Tier</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {filtered.map((t) => (
                <tr key={t.id} className="hover:bg-slate-800/30">
                  <td className="px-4 py-2.5 font-mono text-slate-400">{t.id}</td>
                  <td className="px-4 py-2.5 font-mono">
                    <button
                      type="button"
                      onClick={() => {
                        onInspectAccount(t.senderId);
                        onNavigate('mule-investigation');
                      }}
                      className="text-slate-200 hover:text-cyan-300"
                    >
                      {t.senderId}
                    </button>{' '}
                    <span className="text-slate-500">→</span>{' '}
                    <button
                      type="button"
                      onClick={() => {
                        onInspectAccount(t.receiverId);
                        onNavigate('mule-investigation');
                      }}
                      className="text-cyan-300 hover:underline"
                    >
                      {t.receiverId}
                    </button>
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-100">
                    ${t.amount.toLocaleString()}
                  </td>
                  <td className="px-4 py-2.5 text-slate-300">{t.txType}</td>
                  <td className="px-4 py-2.5 text-slate-400">
                    {[
                      t.deviceFamiliarity !== 'known' ? `${t.deviceFamiliarity} device` : null,
                      t.newBeneficiary ? 'new beneficiary' : null,
                      t.ipGeoMismatch ? 'geo mismatch' : null,
                      t.isSuspiciousLink ? 'network link' : null,
                    ]
                      .filter(Boolean)
                      .join(' · ') || 'Baseline aligned'}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-100">
                    {t.overallScore.toFixed(1)}
                  </td>
                  <td className={`px-4 py-2.5 font-semibold ${riskTextColor(t.classification)}`}>
                    {t.classification}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
};
