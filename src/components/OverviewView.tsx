import React from 'react';
import { ArrowRight, Play, Network, ShieldAlert } from 'lucide-react';
import type { NavSection, OverviewResponse } from '../types';

interface OverviewViewProps {
  data: OverviewResponse | null;
  loading: boolean;
  onNavigate: (section: NavSection) => void;
  onStartDemo: () => void;
}

export function riskTextColor(classification: 'LOW' | 'MEDIUM' | 'HIGH'): string {
  if (classification === 'HIGH') return 'text-red-400';
  if (classification === 'MEDIUM') return 'text-amber-400';
  return 'text-emerald-400';
}

export const OverviewView: React.FC<OverviewViewProps> = ({
  data,
  loading,
  onNavigate,
  onStartDemo,
}) => {
  if (loading && !data) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="h-24 animate-pulse rounded-lg border border-slate-800 bg-[#111827]" />
          ))}
        </div>
      </div>
    );
  }

  if (!data) return null;

  const { metrics, weights, recentAssessments, recentTransactions } = data;
  const total = Math.max(metrics.totalTransactionsAnalyzed, 1);
  const lowPct = ((metrics.lowCount / total) * 100).toFixed(1);
  const medPct = ((metrics.mediumCount / total) * 100).toFixed(1);
  const highPct = ((metrics.highCount / total) * 100).toFixed(1);

  const kpiCards = [
    { label: 'Transactions Analyzed', value: metrics.totalTransactionsAnalyzed, sub: 'Live SQLite records' },
    { label: 'Needing Review', value: metrics.needingReview, sub: 'Medium + High tiers' },
    { label: 'Low Risk (0–29)', value: metrics.lowCount, sub: `${lowPct}% of analyzed`, tone: 'text-emerald-400' },
    { label: 'Medium Risk (30–59)', value: metrics.mediumCount, sub: `${medPct}% of analyzed`, tone: 'text-amber-400' },
    { label: 'High Risk (60–100)', value: metrics.highCount, sub: `${highPct}% of analyzed`, tone: 'text-red-400' },
    { label: 'Suspicious Relationships', value: metrics.suspiciousRelationships, sub: 'Directed graph links' },
    { label: 'Identity Alerts', value: metrics.identityAlerts, sub: 'IIP score >= 30' },
    { label: 'Open Cases', value: metrics.openCases, sub: 'Investigation Centre' },
  ];

  const combinedRows = [...recentAssessments, ...recentTransactions].slice(0, 10);

  return (
    <div className="space-y-6">
      {/* Operational Overview Header */}
      <div className="flex flex-col gap-4 rounded-lg border border-slate-800 bg-[#111827] p-6 lg:flex-row lg:items-center lg:justify-between">
        <div className="max-w-2xl">
          <p className="text-xs font-medium text-cyan-400">
            Pre-Authorization Intelligence · Synthetic Data Environment
          </p>
          <h2 className="mt-1 text-xl font-semibold text-slate-100" style={{ textWrap: 'balance' }}>
            See the risk. Connect the signals. Prevent the fraud.
          </h2>
          <p className="mt-1.5 text-sm text-slate-400">
            Finomal scores transactions before authorization by combining Identity (IIP), Transaction (STA), Graph Topology (AMND), Behavioural Baseline, and Threat Intelligence (CFTI + PPFIC).
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('pre-transfer')}
            className="inline-flex items-center gap-2 rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-500 whitespace-nowrap"
          >
            <Play className="h-4 w-4" />
            Launch Simulator
          </button>
          <button
            type="button"
            onClick={onStartDemo}
            className="inline-flex items-center gap-2 rounded-md border border-slate-700 bg-[#0B1120] px-4 py-2 text-sm font-medium text-slate-200 hover:bg-slate-800 whitespace-nowrap"
          >
            Guided Demo
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* 8 Database-Computed KPI Metrics */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {kpiCards.map((card) => (
          <div key={card.label} className="rounded-lg border border-slate-800 bg-[#111827] p-4">
            <div className="text-xs text-slate-400">{card.label}</div>
            <div className={`mt-1.5 font-mono text-2xl font-semibold tabular-nums ${card.tone || 'text-slate-100'}`}>
              {card.value}
            </div>
            <div className="mt-1 text-xs text-slate-500">{card.sub}</div>
          </div>
        ))}
      </div>

      {/* Distribution + Central Engine Weights */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="rounded-lg border border-slate-800 bg-[#111827] p-5 lg:col-span-7">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-100">Risk Tier Distribution (Prototype Policy)</h3>
            <span className="text-xs text-slate-400 tabular-nums">
              {metrics.totalTransactionsAnalyzed} total scored
            </span>
          </div>

          <div className="mt-4 flex h-3 w-full overflow-hidden rounded bg-slate-900">
            <div style={{ width: `${lowPct}%` }} className="bg-emerald-500/80" title={`LOW: ${lowPct}%`} />
            <div style={{ width: `${medPct}%` }} className="bg-amber-500/80" title={`MEDIUM: ${medPct}%`} />
            <div style={{ width: `${highPct}%` }} className="bg-red-500/80" title={`HIGH: ${highPct}%`} />
          </div>

          <div className="mt-4 grid grid-cols-3 gap-4 border-t border-slate-800 pt-4 text-xs">
            <div>
              <div className="text-emerald-400 font-medium">LOW (0–29)</div>
              <div className="mt-0.5 font-mono text-base text-slate-100 tabular-nums">{metrics.lowCount}</div>
              <div className="text-slate-500">Normal authorization</div>
            </div>
            <div>
              <div className="text-amber-400 font-medium">MEDIUM (30–59)</div>
              <div className="mt-0.5 font-mono text-base text-slate-100 tabular-nums">{metrics.mediumCount}</div>
              <div className="text-slate-500">Additional verification</div>
            </div>
            <div>
              <div className="text-red-400 font-medium">HIGH (60–100)</div>
              <div className="mt-0.5 font-mono text-base text-slate-100 tabular-nums">{metrics.highCount}</div>
              <div className="text-slate-500">Human review policy</div>
            </div>
          </div>
        </div>

        <div className="rounded-lg border border-slate-800 bg-[#111827] p-5 lg:col-span-5">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-100">Central Engine Signal Weights</h3>
            <button
              type="button"
              onClick={() => onNavigate('reports-audit')}
              className="text-xs text-cyan-400 hover:underline"
            >
              Configure (Admin)
            </button>
          </div>
          <div className="mt-4 space-y-2.5 text-xs">
            {[
              { name: 'Identity (IIP)', w: weights.identity },
              { name: 'Transaction (STA)', w: weights.transaction },
              { name: 'Network (AMND)', w: weights.network },
              { name: 'Behavioural Baseline', w: weights.behavioural },
              { name: 'Threat Intel (CFTI + PPFIC)', w: weights.threatIntel },
            ].map((item) => (
              <div key={item.name} className="space-y-1">
                <div className="flex justify-between text-slate-300">
                  <span>{item.name}</span>
                  <span className="font-mono tabular-nums text-cyan-300">{(item.w * 100).toFixed(0)}%</span>
                </div>
                <div className="h-1.5 w-full rounded bg-slate-900">
                  <div className="h-1.5 rounded bg-cyan-500/80" style={{ width: `${item.w * 100}%` }} />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Recent Assessments Table + Quick Module Jumps */}
      <div className="rounded-lg border border-slate-800 bg-[#111827]">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 px-5 py-4">
          <div>
            <h3 className="text-sm font-semibold text-slate-100">Recent Scored Activity</h3>
            <p className="text-xs text-slate-400">
              Latest simulator evaluations and baseline synthetic transactions
            </p>
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => onNavigate('network-explorer')}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-cyan-400 hover:text-cyan-300"
            >
              <Network className="h-3.5 w-3.5" />
              Network Explorer
            </button>
            <button
              type="button"
              onClick={() => onNavigate('investigation')}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-400 hover:text-blue-300"
            >
              <ShieldAlert className="h-3.5 w-3.5" />
              Investigation Centre
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 text-slate-400">
              <tr>
                <th className="px-5 py-3 font-medium">Reference</th>
                <th className="px-4 py-3 font-medium">Sender</th>
                <th className="px-4 py-3 font-medium">Receiver</th>
                <th className="px-4 py-3 font-medium text-right">Amount</th>
                <th className="px-4 py-3 font-medium">Channel</th>
                <th className="px-4 py-3 font-medium text-right">Score</th>
                <th className="px-5 py-3 font-medium">Classification</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {combinedRows.map((row) => (
                <tr key={row.id} className="hover:bg-slate-800/30">
                  <td className="px-5 py-2.5 font-mono text-slate-300">{row.id}</td>
                  <td className="px-4 py-2.5 font-mono text-slate-200">{row.sender_id}</td>
                  <td className="px-4 py-2.5 font-mono text-slate-200">{row.receiver_id}</td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-100">
                    ${Number(row.amount).toLocaleString()}
                  </td>
                  <td className="px-4 py-2.5 text-slate-400">{row.tx_type}</td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-100">
                    {Number(row.overall_score).toFixed(1)}
                  </td>
                  <td className={`px-5 py-2.5 font-medium ${riskTextColor(row.classification)}`}>
                    {row.classification}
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
