import React, { useEffect, useState } from 'react';
import { CheckCircle2, AlertTriangle, ShieldCheck } from 'lucide-react';
import { apiRequest } from '../api';

interface ThreatIntelResponse {
  indicators: Array<{
    id: string;
    indicator_type: string;
    indicator_value: string;
    pattern_name: string;
    confidence: number;
    age_days: number;
    source_module: string;
    description: string;
  }>;
  feedback: Array<{
    id: string;
    case_id: string | null;
    account_id: string;
    verdict: string;
    rationale: string;
    submitted_by: string;
    status: string;
    created_at: string;
  }>;
  modelUpdates: Array<{
    id: string;
    version_label: string;
    change_summary: string;
    feedback_count: number;
    proposed_by: string;
    analyst_validated_by: string | null;
    analyst_validated_at: string | null;
    supervisor_approved_by: string | null;
    supervisor_approved_at: string | null;
    status: 'proposed' | 'analyst_validated' | 'approved' | 'rejected';
  }>;
  drift: {
    psi: number;
    psiInterpretation: string;
    ksStatistic: number;
    baselineCount: number;
    currentCount: number;
    buckets: Array<{
      label: string;
      baselinePct: number;
      currentPct: number;
      psiContribution: number;
    }>;
  };
  observedFpRate: number;
  riskTrends: Array<{ window: string; avgScore: number; highRiskCount: number }>;
}

export const ThreatIntelView: React.FC = () => {
  const [data, setData] = useState<ThreatIntelResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [actionErr, setActionErr] = useState<string | null>(null);

  const loadData = async () => {
    setLoading(true);
    try {
      const res = await apiRequest<ThreatIntelResponse>('/api/threat-intel');
      setData(res);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, []);

  const handleValidate = async (id: string) => {
    setActionMsg(null);
    setActionErr(null);
    try {
      await apiRequest(`/api/threat-intel/model-updates/${id}/validate`, { method: 'POST' });
      setActionMsg(`Model update ${id} validated by Analyst and queued for Supervisor approval.`);
      await loadData();
    } catch (err) {
      setActionErr(err instanceof Error ? err.message : 'Analyst role required');
    }
  };

  const handleApprove = async (id: string) => {
    setActionMsg(null);
    setActionErr(null);
    try {
      await apiRequest(`/api/threat-intel/model-updates/${id}/approve`, { method: 'POST' });
      setActionMsg(`Model update ${id} approved by Supervisor and logged in Audit Trail.`);
      await loadData();
    } catch (err) {
      setActionErr(err instanceof Error ? err.message : 'Supervisor role required');
    }
  };

  if (loading && !data) {
    return <div className="h-64 animate-pulse rounded-lg border border-slate-800 bg-[#111827]" />;
  }
  if (!data) return null;

  return (
    <div className="space-y-6">
      <div className="rounded-lg border border-slate-800 bg-[#111827] p-5">
        <h2 className="text-base font-semibold text-slate-100">Continuous Fraud & Threat Intelligence (CFTI)</h2>
        <p className="text-xs text-slate-400">
          Maintained indicators, risk trend trajectories, statistical amount distribution drift (PSI & KS), and gated human-in-the-loop model calibration governance.
        </p>
      </div>

      {actionMsg && (
        <div className="flex items-center gap-2 rounded border border-emerald-500/30 bg-emerald-950/20 px-4 py-2.5 text-xs text-emerald-300">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{actionMsg}</span>
        </div>
      )}
      {actionErr && (
        <div className="flex items-center gap-2 rounded border border-amber-500/30 bg-amber-950/20 px-4 py-2.5 text-xs text-amber-300">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{actionErr}</span>
        </div>
      )}

      {/* KPI & Drift Summary */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="rounded-lg border border-slate-800 bg-[#111827] p-4">
          <div className="text-xs text-slate-400">Active Threat Indicators</div>
          <div className="mt-1 font-mono text-2xl font-semibold text-slate-100 tabular-nums">
            {data.indicators.length}
          </div>
        </div>
        <div className="rounded-lg border border-slate-800 bg-[#111827] p-4">
          <div className="text-xs text-slate-400">Population Stability Index (PSI)</div>
          <div className="mt-1 font-mono text-2xl font-semibold text-cyan-300 tabular-nums">{data.drift.psi}</div>
          <div className="mt-0.5 text-xs text-slate-400">{data.drift.psiInterpretation}</div>
        </div>
        <div className="rounded-lg border border-slate-800 bg-[#111827] p-4">
          <div className="text-xs text-slate-400">KS Two-Sample Statistic</div>
          <div className="mt-1 font-mono text-2xl font-semibold text-slate-100 tabular-nums">
            {data.drift.ksStatistic}
          </div>
          <div className="mt-0.5 text-xs text-slate-400">
            Baseline {data.drift.baselineCount} vs Current {data.drift.currentCount}
          </div>
        </div>
        <div className="rounded-lg border border-slate-800 bg-[#111827] p-4">
          <div className="text-xs text-slate-400">Observed Analyst FP Rate</div>
          <div className="mt-1 font-mono text-2xl font-semibold text-amber-400 tabular-nums">
            {data.observedFpRate}%
          </div>
          <div className="mt-0.5 text-xs text-slate-400">From submitted investigator feedback</div>
        </div>
      </div>

      {/* Drift Buckets + Risk Trends */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="rounded-lg border border-slate-800 bg-[#111827] p-5 lg:col-span-7">
          <h3 className="text-sm font-semibold text-slate-100">Amount Distribution Drift (PSI Buckets)</h3>
          <p className="text-xs text-slate-400">
            Compares baseline seeded synthetic transfer sizes against recent/simulated window
          </p>
          <div className="mt-4 space-y-3">
            {data.drift.buckets.map((b) => (
              <div key={b.label} className="space-y-1 text-xs">
                <div className="flex justify-between font-mono text-slate-300 tabular-nums">
                  <span>{b.label}</span>
                  <span>
                    Base {b.baselinePct}% · Current {b.currentPct}% · PSI {b.psiContribution}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="h-2 rounded bg-slate-900">
                    <div className="h-2 rounded bg-blue-500/70" style={{ width: `${Math.min(100, b.baselinePct)}%` }} />
                  </div>
                  <div className="h-2 rounded bg-slate-900">
                    <div className="h-2 rounded bg-cyan-400/80" style={{ width: `${Math.min(100, b.currentPct)}%` }} />
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-lg border border-slate-800 bg-[#111827] p-5 lg:col-span-5">
          <h3 className="text-sm font-semibold text-slate-100">Risk Score Trend Across Synthetic Batches</h3>
          <p className="text-xs text-slate-400">Mean engine score and HIGH-tier density over sequential windows</p>
          <div className="mt-4 space-y-2.5">
            {data.riskTrends.map((rt) => (
              <div key={rt.window} className="flex items-center gap-3 text-xs">
                <span className="w-16 font-mono text-slate-400">{rt.window}</span>
                <div className="h-2.5 flex-1 rounded bg-slate-900">
                  <div
                    className={`h-2.5 rounded ${rt.avgScore >= 50 ? 'bg-red-500/80' : rt.avgScore >= 25 ? 'bg-amber-500/80' : 'bg-emerald-500/80'}`}
                    style={{ width: `${Math.min(100, rt.avgScore)}%` }}
                  />
                </div>
                <span className="w-24 text-right font-mono tabular-nums text-slate-300">
                  {rt.avgScore} ({rt.highRiskCount}H)
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Human-in-the-loop Governance */}
      <div className="rounded-lg border border-slate-800 bg-[#111827] p-5">
        <div className="flex items-start gap-2.5">
          <ShieldCheck className="mt-0.5 h-4 w-4 text-cyan-400 shrink-0" />
          <div>
            <h3 className="text-sm font-semibold text-slate-100">Model Calibration Governance (No Automatic Retraining)</h3>
            <p className="text-xs text-slate-400">
              Unverified alerts never trigger automatic retraining. Updates require Analyst validation first, followed by Supervisor approval—both recorded in the audit log.
            </p>
          </div>
        </div>

        <div className="mt-4 space-y-3">
          {data.modelUpdates.map((mu) => (
            <div
              key={mu.id}
              className="flex flex-col justify-between gap-4 rounded border border-slate-800 bg-[#0B1120] p-4 lg:flex-row lg:items-center"
            >
              <div>
                <div className="font-mono text-xs text-cyan-400">
                  {mu.id} · {mu.version_label} · Status: {mu.status}
                </div>
                <div className="mt-1 text-xs font-medium text-slate-200">{mu.change_summary}</div>
                <div className="mt-1 text-xs text-slate-400">
                  Proposed by {mu.proposed_by} · Analyst validation:{' '}
                  {mu.analyst_validated_by ? `${mu.analyst_validated_by}` : 'Pending'} · Supervisor approval:{' '}
                  {mu.supervisor_approved_by ? `${mu.supervisor_approved_by}` : 'Pending'}
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => handleValidate(mu.id)}
                  disabled={mu.status === 'approved'}
                  className="rounded border border-blue-500/40 px-3 py-1.5 text-xs font-medium text-blue-300 hover:bg-blue-950/40 disabled:opacity-40"
                >
                  Analyst Validate
                </button>
                <button
                  type="button"
                  onClick={() => handleApprove(mu.id)}
                  disabled={mu.status !== 'analyst_validated'}
                  className="rounded bg-cyan-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-cyan-500 disabled:opacity-40"
                >
                  Supervisor Approve
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Maintained Threat Indicators Table */}
      <div className="overflow-x-auto rounded-lg border border-slate-800 bg-[#111827]">
        <div className="border-b border-slate-800 px-5 py-3.5">
          <h3 className="text-sm font-semibold text-slate-100">Maintained Threat Indicator Feed</h3>
        </div>
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-800 text-slate-400">
            <tr>
              <th className="px-4 py-3 font-medium">ID</th>
              <th className="px-4 py-3 font-medium">Target / Pattern</th>
              <th className="px-4 py-3 font-medium">Pattern Name</th>
              <th className="px-4 py-3 font-medium text-right">Confidence</th>
              <th className="px-4 py-3 font-medium text-right">Age</th>
              <th className="px-4 py-3 font-medium">Source</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70">
            {data.indicators.map((ti) => (
              <tr key={ti.id} className="hover:bg-slate-800/30">
                <td className="px-4 py-2.5 font-mono text-slate-400">{ti.id}</td>
                <td className="px-4 py-2.5 font-mono text-cyan-300">{ti.indicator_value}</td>
                <td className="px-4 py-2.5 text-slate-200">{ti.pattern_name}</td>
                <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-200">
                  {(ti.confidence * 100).toFixed(0)}%
                </td>
                <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-400">{ti.age_days}d</td>
                <td className="px-4 py-2.5 text-slate-400">{ti.source_module}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
