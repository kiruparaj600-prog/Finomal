import React, { useEffect, useState } from 'react';
import { FolderPlus, CheckCircle2, AlertTriangle } from 'lucide-react';
import { apiRequest } from '../api';
import type { AccountNetworkAnalysis, AccountProfile, NavSection } from '../types';

interface AccountInvestigationViewProps {
  accounts: AccountProfile[];
  selectedAccountId: string;
  onSelectAccountId: (id: string) => void;
  onCaseCreated: () => void;
  onNavigate: (section: NavSection) => void;
}

export const AccountInvestigationView: React.FC<AccountInvestigationViewProps> = ({
  accounts,
  selectedAccountId,
  onSelectAccountId,
  onCaseCreated,
  onNavigate,
}) => {
  const [analysis, setAnalysis] = useState<AccountNetworkAnalysis | null>(null);
  const [loading, setLoading] = useState(false);
  const [caseStatusMsg, setCaseStatusMsg] = useState<string | null>(null);
  const [caseErrMsg, setCaseErrMsg] = useState<string | null>(null);

  const activeId =
    selectedAccountId || accounts.find((a) => a.id.endsWith('2007'))?.id || accounts[0]?.id || '';

  useEffect(() => {
    if (!activeId) return;
    let active = true;
    setLoading(true);
    apiRequest<AccountNetworkAnalysis>(`/api/network/account/${encodeURIComponent(activeId)}`)
      .then((res) => {
        if (active) setAnalysis(res);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [activeId]);

  const handleOpenCase = async () => {
    if (!analysis) return;
    setCaseStatusMsg(null);
    setCaseErrMsg(null);
    try {
      const res = await apiRequest<{ id: string }>('/api/cases', {
        method: 'POST',
        body: JSON.stringify({
          title: `Account investigation: ${analysis.accountId} (${analysis.holderName})`,
          accountId: analysis.accountId,
          overallScore: analysis.networkScore,
          confidence: analysis.investigationConfidence,
          priority: analysis.networkScore >= 60 ? 'High' : analysis.networkScore >= 30 ? 'Medium' : 'Low',
          summary:
            analysis.reasonsForInvestigation.join(' ') ||
            `AMND deep-dive inspection initiated for ${analysis.accountId}.`,
        }),
      });
      setCaseStatusMsg(`Opened ${res.id} in Investigation Centre.`);
      onCaseCreated();
    } catch (err) {
      setCaseErrMsg(err instanceof Error ? err.message : 'Sign in as Analyst or Supervisor to open cases.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-slate-800 bg-[#111827] p-5">
        <div>
          <h2 className="text-base font-semibold text-slate-100">Mule Account Investigation (Single-Account Deep Dive)</h2>
          <p className="text-xs text-slate-400">
            Inspects fan-in, rapid in-to-out forwarding intervals, multi-hop chain depth, and flagged-account proximity. Accounts are evaluated by suspicious indicators and investigation confidence—never labeled &ldquo;mule&rdquo;.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <select
            value={activeId}
            onChange={(e) => onSelectAccountId(e.target.value)}
            className="rounded border border-slate-700 bg-[#0B1120] px-3 py-2 text-xs text-slate-100"
          >
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.id} · {a.holderName}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={handleOpenCase}
            disabled={!analysis}
            className="inline-flex items-center gap-1.5 rounded bg-blue-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-500 whitespace-nowrap"
          >
            <FolderPlus className="h-3.5 w-3.5" />
            Open Case
          </button>
        </div>
      </div>

      {caseStatusMsg && (
        <div className="flex items-center justify-between rounded border border-emerald-500/30 bg-emerald-950/20 px-4 py-2.5 text-xs text-emerald-300">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4" />
            <span>{caseStatusMsg}</span>
          </div>
          <button type="button" onClick={() => onNavigate('investigation')} className="underline">
            View in Investigation Centre
          </button>
        </div>
      )}

      {caseErrMsg && (
        <div className="flex items-center gap-2 rounded border border-amber-500/30 bg-amber-950/20 px-4 py-2.5 text-xs text-amber-300">
          <AlertTriangle className="h-4 w-4" />
          <span>{caseErrMsg}</span>
        </div>
      )}

      {loading || !analysis ? (
        <div className="h-64 animate-pulse rounded-lg border border-slate-800 bg-[#111827]" />
      ) : (
        <div className="space-y-6">
          {/* 5 Detector Metrics */}
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
            <div className="rounded-lg border border-slate-800 bg-[#111827] p-4">
              <div className="text-xs text-slate-400">Network Score</div>
              <div className="mt-1 font-mono text-2xl font-semibold text-slate-100 tabular-nums">
                {analysis.networkScore}/100
              </div>
              <div className="mt-0.5 text-xs text-cyan-400 tabular-nums">
                Confidence: {analysis.investigationConfidence}%
              </div>
            </div>
            <div className="rounded-lg border border-slate-800 bg-[#111827] p-4">
              <div className="text-xs text-slate-400">Fan-In & Common Source</div>
              <div className="mt-1 font-mono text-2xl font-semibold text-slate-100 tabular-nums">
                {analysis.uniqueSenders} senders
              </div>
              <div className="mt-0.5 text-xs text-slate-400 tabular-nums">
                {analysis.commonSourceCount} shared upstream origin
              </div>
            </div>
            <div className="rounded-lg border border-slate-800 bg-[#111827] p-4">
              <div className="text-xs text-slate-400">Rapid Forwarding</div>
              <div className="mt-1 font-mono text-2xl font-semibold text-slate-100 tabular-nums">
                {analysis.rapidForwardingEvents.length} pairs
              </div>
              <div className="mt-0.5 text-xs text-slate-400">In-to-out &le; 180 min</div>
            </div>
            <div className="rounded-lg border border-slate-800 bg-[#111827] p-4">
              <div className="text-xs text-slate-400">Chain Depth & Proximity</div>
              <div className="mt-1 font-mono text-2xl font-semibold text-slate-100 tabular-nums">
                {analysis.chainDepth} hops
              </div>
              <div className="mt-0.5 text-xs text-slate-400 tabular-nums">
                Flagged distance: {analysis.proximityToFlagged ?? 'None'}
              </div>
            </div>
            <div className="rounded-lg border border-slate-800 bg-[#111827] p-4">
              <div className="text-xs text-slate-400">Ego Cluster Density</div>
              <div className="mt-1 font-mono text-2xl font-semibold text-slate-100 tabular-nums">
                {(analysis.clusterDensity * 100).toFixed(1)}%
              </div>
              <div className="mt-0.5 text-xs text-slate-400 tabular-nums">
                In ${analysis.totalInboundAmount.toLocaleString()} · Out ${analysis.totalOutboundAmount.toLocaleString()}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Rapid Forwarding Timeline */}
            <div className="rounded-lg border border-slate-800 bg-[#111827] p-5 lg:col-span-6">
              <h3 className="text-sm font-semibold text-slate-100">Rapid Forwarding Pass-Through Sequences</h3>
              <p className="text-xs text-slate-400">
                Pairs of inbound and outbound transfers through {analysis.accountId} within short windows
              </p>
              {analysis.rapidForwardingEvents.length === 0 ? (
                <p className="mt-4 text-xs text-slate-500">
                  No rapid inbound-to-outbound forwarding sequences detected for this account.
                </p>
              ) : (
                <div className="mt-3 space-y-2.5">
                  {analysis.rapidForwardingEvents.map((ev, i) => (
                    <div key={i} className="rounded border border-slate-800 bg-[#0B1120] p-3 text-xs">
                      <div className="flex items-center justify-between font-mono">
                        <span className="text-slate-200">
                          {ev.fromAccount} → {analysis.accountId} → {ev.toAccount}
                        </span>
                        <span className="text-amber-400 tabular-nums">{ev.minutesDelta} min delta</span>
                      </div>
                      <div className="mt-1 text-slate-400 tabular-nums">
                        Inbound ${ev.inboundAmount.toLocaleString()} ({ev.inboundTxId}) · Outbound $
                        {ev.outboundAmount.toLocaleString()} ({ev.outboundTxId}) · Retention {(ev.retentionRatio * 100).toFixed(0)}%
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Connected Accounts Ledger */}
            <div className="rounded-lg border border-slate-800 bg-[#111827] p-5 lg:col-span-6">
              <h3 className="text-sm font-semibold text-slate-100">Connected Counterparties</h3>
              <p className="text-xs text-slate-400">
                Aggregated inbound and outbound relationships for {analysis.accountId}
              </p>
              <div className="mt-3 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-800 text-slate-400">
                    <tr>
                      <th className="py-2 font-medium">Direction</th>
                      <th className="py-2 font-medium">Counterparty</th>
                      <th className="py-2 font-medium text-right">Volume</th>
                      <th className="py-2 font-medium text-right">Count</th>
                      <th className="py-2 font-medium text-right">Link State</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {analysis.connectedAccounts.map((c, idx) => (
                      <tr key={idx} className="hover:bg-slate-800/30">
                        <td className="py-2 font-mono">
                          <span className={c.direction === 'inbound' ? 'text-amber-400' : 'text-cyan-400'}>
                            {c.direction === 'inbound' ? 'INBOUND' : 'OUTBOUND'}
                          </span>
                        </td>
                        <td className="py-2">
                          <div className="font-mono text-slate-200">{c.accountId}</div>
                          <div className="text-slate-500">{c.holderName}</div>
                        </td>
                        <td className="py-2 text-right font-mono tabular-nums text-slate-200">
                          ${c.amount.toLocaleString()}
                        </td>
                        <td className="py-2 text-right font-mono tabular-nums text-slate-400">{c.txCount}</td>
                        <td className={`py-2 text-right font-medium ${c.isSuspiciousLink ? 'text-red-400' : 'text-slate-400'}`}>
                          {c.isSuspiciousLink ? 'Suspicious Indicator' : 'Normal'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
