import React, { useEffect, useState } from 'react';
import { Download, RotateCcw, Save, CheckCircle2, AlertTriangle, Printer } from 'lucide-react';
import { apiRequest, getAuthToken } from '../api';
import type { RiskWeights } from '../types';

interface AuditEntry {
  id: string;
  timestamp: string;
  actor: string;
  actor_role: string;
  action: string;
  resource_type: string;
  resource_id: string;
  details: string;
}

interface ReportsAuditViewProps {
  onDataReset: () => void;
}

export const ReportsAuditView: React.FC<ReportsAuditViewProps> = ({ onDataReset }) => {
  const [logs, setLogs] = useState<AuditEntry[]>([]);
  const [weights, setWeights] = useState<RiskWeights>({
    identity: 0.2,
    transaction: 0.25,
    network: 0.25,
    behavioural: 0.15,
    threatIntel: 0.15,
  });
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const loadAll = async () => {
    const [logsRes, wRes] = await Promise.all([
      apiRequest<{ logs: AuditEntry[] }>('/api/audit-logs'),
      apiRequest<{ weights: RiskWeights }>('/api/config/weights'),
    ]);
    setLogs(logsRes.logs);
    setWeights(wRes.weights);
  };

  useEffect(() => {
    void loadAll();
  }, []);

  const weightSum = weights.identity + weights.transaction + weights.network + weights.behavioural + weights.threatIntel;

  const handleSaveWeights = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    setErr(null);
    try {
      const res = await apiRequest<{ weights: RiskWeights }>('/api/config/weights', {
        method: 'PUT',
        body: JSON.stringify(weights),
      });
      setWeights(res.weights);
      setMsg('Central Risk Engine weights updated and logged.');
      await loadAll();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Admin role required to update engine weights.');
    }
  };

  const handleResetDemo = async () => {
    setMsg(null);
    setErr(null);
    try {
      await apiRequest('/api/demo/reset', { method: 'POST' });
      setMsg('Synthetic demo dataset restored to deterministic baseline.');
      onDataReset();
      await loadAll();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Admin role required once workspace is claimed.');
    }
  };

  const handleDownload = async (format: 'csv' | 'json') => {
    const headers: HeadersInit = {};
    const token = getAuthToken();
    if (token) headers['Authorization'] = `Bearer ${token}`;
    const res = await fetch(`/api/reports/export?format=${format}`, { headers });
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `finomal-synthetic-report.${format}`;
    a.click();
    URL.revokeObjectURL(url);
    await loadAll();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-slate-800 bg-[#111827] p-5">
        <div>
          <h2 className="text-base font-semibold text-slate-100">Reports, Governance & Audit Logs</h2>
          <p className="text-xs text-slate-400">
            Immutable audit trail of assessments, case mutations, RBAC logins, model approvals, and Admin weight configuration
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => void handleDownload('csv')}
            className="inline-flex items-center gap-1.5 rounded border border-slate-700 bg-[#0B1120] px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={() => void handleDownload('json')}
            className="inline-flex items-center gap-1.5 rounded border border-slate-700 bg-[#0B1120] px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
          >
            <Download className="h-3.5 w-3.5" />
            Export JSON
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded border border-slate-700 bg-[#0B1120] px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
          >
            <Printer className="h-3.5 w-3.5" />
            Print / PDF
          </button>
          <button
            type="button"
            onClick={() => void handleResetDemo()}
            className="inline-flex items-center gap-1.5 rounded border border-red-500/40 px-3 py-1.5 text-xs font-medium text-red-300 hover:bg-red-950/30"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset Demo Data
          </button>
        </div>
      </div>

      {msg && (
        <div className="flex items-center gap-2 rounded border border-emerald-500/30 bg-emerald-950/20 px-4 py-2.5 text-xs text-emerald-300">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{msg}</span>
        </div>
      )}
      {err && (
        <div className="flex items-center gap-2 rounded border border-amber-500/30 bg-amber-950/20 px-4 py-2.5 text-xs text-amber-300">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{err}</span>
        </div>
      )}

      {/* Admin Risk Engine Weights Config */}
      <form onSubmit={handleSaveWeights} className="rounded-lg border border-slate-800 bg-[#111827] p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-100">Central Risk Engine Weight Configuration (Admin Only)</h3>
            <p className="text-xs text-slate-400">
              Adjust component weights dynamically (must sum to 1.00 · currently {weightSum.toFixed(2)})
            </p>
          </div>
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 rounded bg-blue-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-blue-500"
          >
            <Save className="h-3.5 w-3.5" />
            Save Weights
          </button>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-5">
          {(
            [
              ['identity', 'Identity (IIP)'],
              ['transaction', 'Transaction (STA)'],
              ['network', 'Network (AMND)'],
              ['behavioural', 'Behavioural'],
              ['threatIntel', 'Threat Intel'],
            ] as const
          ).map(([key, label]) => (
            <div key={key}>
              <label className="block text-xs text-slate-400">{label}</label>
              <input
                type="number"
                step="0.05"
                min="0"
                max="1"
                value={weights[key]}
                onChange={(e) => setWeights({ ...weights, [key]: Number(e.target.value) })}
                className="mt-1 w-full rounded border border-slate-700 bg-[#0B1120] px-2.5 py-1.5 font-mono text-xs text-slate-100"
              />
            </div>
          ))}
        </div>
      </form>

      {/* Audit Log Table */}
      <div className="overflow-x-auto rounded-lg border border-slate-800 bg-[#111827]">
        <div className="border-b border-slate-800 px-5 py-3.5">
          <h3 className="text-sm font-semibold text-slate-100">Audit Log ({logs.length} recent events)</h3>
        </div>
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-800 text-slate-400">
            <tr>
              <th className="px-4 py-3 font-medium">Timestamp</th>
              <th className="px-4 py-3 font-medium">Actor / Role</th>
              <th className="px-4 py-3 font-medium">Action</th>
              <th className="px-4 py-3 font-medium">Resource</th>
              <th className="px-4 py-3 font-medium">Details</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70">
            {logs.map((l) => (
              <tr key={l.id} className="hover:bg-slate-800/30">
                <td className="px-4 py-2 font-mono text-slate-400 whitespace-nowrap">
                  {new Date(l.timestamp).toLocaleString()}
                </td>
                <td className="px-4 py-2 text-slate-200 whitespace-nowrap">
                  {l.actor} <span className="text-slate-500">· {l.actor_role}</span>
                </td>
                <td className="px-4 py-2 font-mono text-cyan-300 whitespace-nowrap">{l.action}</td>
                <td className="px-4 py-2 font-mono text-slate-400 whitespace-nowrap">
                  {l.resource_type}/{l.resource_id}
                </td>
                <td className="px-4 py-2 text-slate-300">{l.details}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
