import React, { useEffect, useState } from 'react';
import { Plus, FileText, MessageSquare, CheckCircle2, AlertTriangle } from 'lucide-react';
import { apiRequest } from '../api';
import type { AccountProfile } from '../types';

const CASE_STATUSES = [
  'New',
  'Under Investigation',
  'Requires Verification',
  'Closed - No Suspicious Activity',
  'Escalated for Review',
] as const;

interface CaseItem {
  id: string;
  title: string;
  status: string;
  priority: string;
  account_id: string;
  transaction_id: string | null;
  overall_score: number;
  confidence: number;
  assigned_to: string;
  summary: string;
  created_at: string;
  updated_at: string;
  notes: Array<{ id: string; author: string; author_role: string; note_text: string; created_at: string }>;
  evidence: Array<{ id: string; evidence_type: string; reference_id: string; summary: string; added_by: string; created_at: string }>;
}

interface InvestigationCentreViewProps {
  accounts: AccountProfile[];
  onRefreshOverview: () => void;
}

export const InvestigationCentreView: React.FC<InvestigationCentreViewProps> = ({
  accounts,
  onRefreshOverview,
}) => {
  const [cases, setCases] = useState<CaseItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [loading, setLoading] = useState(true);
  const [noteInput, setNoteInput] = useState('');
  const [evType, setEvType] = useState('Graph Snapshot');
  const [evRef, setEvRef] = useState('');
  const [evSummary, setEvSummary] = useState('');
  const [fbVerdict, setFbVerdict] = useState<'confirmed_suspicious' | 'false_positive' | 'needs_monitoring'>('confirmed_suspicious');
  const [fbRationale, setFbRationale] = useState('');
  const [showNewForm, setShowNewForm] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newAccId, setNewAccId] = useState(accounts[0]?.id || 'ACC-2007');
  const [newPriority, setNewPriority] = useState<'Low' | 'Medium' | 'High'>('Medium');
  const [newSummary, setNewSummary] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const loadCases = async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ cases: CaseItem[] }>('/api/cases');
      setCases(res.cases);
      if (!selectedId && res.cases.length > 0) {
        setSelectedId(res.cases[0].id);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadCases();
  }, []);

  const filtered = cases.filter((c) => (statusFilter === 'ALL' ? true : c.status === statusFilter));
  const selected = cases.find((c) => c.id === selectedId) || filtered[0] || null;

  const handleStatusChange = async (caseId: string, nextStatus: string) => {
    setMsg(null);
    setErr(null);
    try {
      await apiRequest(`/api/cases/${caseId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      setMsg(`Case ${caseId} status updated to "${nextStatus}".`);
      await loadCases();
      onRefreshOverview();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Sign in as Analyst or Supervisor to update cases.');
    }
  };

  const handleAddNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected || !noteInput.trim()) return;
    setMsg(null);
    setErr(null);
    try {
      await apiRequest(`/api/cases/${selected.id}/notes`, {
        method: 'POST',
        body: JSON.stringify({ noteText: noteInput }),
      });
      setNoteInput('');
      setMsg('Investigation note recorded.');
      await loadCases();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Sign in as Analyst or Supervisor to add notes.');
    }
  };

  const handleAddEvidence = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected || !evRef.trim() || !evSummary.trim()) return;
    setMsg(null);
    setErr(null);
    try {
      await apiRequest(`/api/cases/${selected.id}/evidence`, {
        method: 'POST',
        body: JSON.stringify({ evidenceType: evType, referenceId: evRef, summary: evSummary }),
      });
      setEvRef('');
      setEvSummary('');
      setMsg('Evidence record linked to case.');
      await loadCases();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Sign in as Analyst or Supervisor to attach evidence.');
    }
  };

  const handleSubmitFeedback = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected || !fbRationale.trim()) return;
    setMsg(null);
    setErr(null);
    try {
      await apiRequest('/api/threat-intel/feedback', {
        method: 'POST',
        body: JSON.stringify({
          caseId: selected.id,
          accountId: selected.account_id,
          verdict: fbVerdict,
          rationale: fbRationale,
        }),
      });
      setFbRationale('');
      setMsg('Analyst feedback queued in CFTI for validation & supervisor review.');
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Sign in as Analyst or Supervisor to submit feedback.');
    }
  };

  const handleCreateCase = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    setErr(null);
    try {
      const created = await apiRequest<{ id: string }>('/api/cases', {
        method: 'POST',
        body: JSON.stringify({
          title: newTitle,
          accountId: newAccId,
          overallScore: 62,
          confidence: 70,
          priority: newPriority,
          summary: newSummary,
        }),
      });
      setShowNewForm(false);
      setNewTitle('');
      setNewSummary('');
      setSelectedId(created.id);
      setMsg(`Created ${created.id}.`);
      await loadCases();
      onRefreshOverview();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Sign in as Analyst or Supervisor to create cases.');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-slate-800 bg-[#111827] p-5">
        <div>
          <h2 className="text-base font-semibold text-slate-100">Investigation Centre</h2>
          <p className="text-xs text-slate-400">
            Case management linked to synthetic transactions and accounts · Analyst or Supervisor role required for mutations
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded border border-slate-700 bg-[#0B1120] px-2.5 py-1.5 text-xs text-slate-200"
          >
            <option value="ALL">All Statuses</option>
            {CASE_STATUSES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => setShowNewForm((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-500"
          >
            <Plus className="h-3.5 w-3.5" />
            New Case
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

      {showNewForm && (
        <form onSubmit={handleCreateCase} className="space-y-3 rounded-lg border border-slate-700 bg-[#111827] p-5">
          <div className="text-sm font-semibold text-slate-100">Create New Investigation Case</div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <input
              type="text"
              required
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="Case title"
              className="rounded border border-slate-700 bg-[#0B1120] px-3 py-2 text-xs text-slate-100"
            />
            <select
              value={newAccId}
              onChange={(e) => setNewAccId(e.target.value)}
              className="rounded border border-slate-700 bg-[#0B1120] px-3 py-2 text-xs text-slate-100"
            >
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.id} · {a.holderName}
                </option>
              ))}
            </select>
            <select
              value={newPriority}
              onChange={(e) => setNewPriority(e.target.value as 'Low' | 'Medium' | 'High')}
              className="rounded border border-slate-700 bg-[#0B1120] px-3 py-2 text-xs text-slate-100"
            >
              <option value="Low">Low Priority</option>
              <option value="Medium">Medium Priority</option>
              <option value="High">High Priority</option>
            </select>
          </div>
          <textarea
            required
            rows={2}
            value={newSummary}
            onChange={(e) => setNewSummary(e.target.value)}
            placeholder="Summary of suspicious indicators and initial triage observations..."
            className="w-full rounded border border-slate-700 bg-[#0B1120] px-3 py-2 text-xs text-slate-100"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowNewForm(false)}
              className="rounded border border-slate-700 px-3 py-1.5 text-xs text-slate-300"
            >
              Cancel
            </button>
            <button type="submit" className="rounded bg-blue-600 px-4 py-1.5 text-xs font-medium text-white">
              Create Case
            </button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Case List */}
        <div className="space-y-2 lg:col-span-5">
          {loading ? (
            <div className="h-48 animate-pulse rounded-lg border border-slate-800 bg-[#111827]" />
          ) : (
            filtered.map((c) => {
              const active = selected?.id === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setSelectedId(c.id)}
                  className={`w-full rounded-lg border p-4 text-left transition-colors ${
                    active
                      ? 'border-cyan-500/60 bg-[#162032]'
                      : 'border-slate-800 bg-[#111827] hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between text-xs font-mono">
                    <span className="text-cyan-400">{c.id} · {c.account_id}</span>
                    <span className="text-slate-300 tabular-nums">Score {c.overall_score.toFixed(1)}</span>
                  </div>
                  <div className="mt-1 text-sm font-medium text-slate-100">{c.title}</div>
                  <div className="mt-1.5 flex items-center justify-between text-xs text-slate-400">
                    <span>{c.status}</span>
                    <span>Confidence {c.confidence}%</span>
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Selected Case Detail */}
        <div className="rounded-lg border border-slate-800 bg-[#111827] p-5 lg:col-span-7">
          {!selected ? (
            <div className="text-xs text-slate-400">Select a case to view notes, evidence, and feedback controls.</div>
          ) : (
            <div className="space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800 pb-4">
                <div>
                  <div className="font-mono text-xs text-cyan-400">
                    {selected.id} · Account {selected.account_id} {selected.transaction_id ? `· ${selected.transaction_id}` : ''}
                  </div>
                  <h3 className="mt-1 text-base font-semibold text-slate-100">{selected.title}</h3>
                  <div className="mt-1 text-xs text-slate-400">
                    Assigned: {selected.assigned_to} · Priority: {selected.priority} · Confidence: {selected.confidence}%
                  </div>
                </div>

                <div>
                  <label className="block text-xs text-slate-400">Workflow Status</label>
                  <select
                    value={selected.status}
                    onChange={(e) => void handleStatusChange(selected.id, e.target.value)}
                    className="mt-1 rounded border border-slate-700 bg-[#0B1120] px-2.5 py-1.5 text-xs text-slate-100"
                  >
                    {CASE_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <p className="rounded border border-slate-800 bg-[#0B1120] p-3 text-xs leading-relaxed text-slate-300">
                {selected.summary}
              </p>

              {/* Notes */}
              <div className="space-y-2.5">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-300">
                  <MessageSquare className="h-3.5 w-3.5 text-cyan-400" />
                  Analyst Notes ({selected.notes.length})
                </div>
                <div className="space-y-2">
                  {selected.notes.map((n) => (
                    <div key={n.id} className="rounded border border-slate-800 bg-[#0B1120] p-2.5 text-xs">
                      <div className="text-slate-400">
                        {n.author} ({n.author_role}) · {new Date(n.created_at).toLocaleString()}
                      </div>
                      <div className="mt-1 text-slate-200">{n.note_text}</div>
                    </div>
                  ))}
                </div>
                <form onSubmit={handleAddNote} className="flex gap-2">
                  <input
                    type="text"
                    value={noteInput}
                    onChange={(e) => setNoteInput(e.target.value)}
                    placeholder="Add investigator note..."
                    className="flex-1 rounded border border-slate-700 bg-[#0B1120] px-3 py-1.5 text-xs text-slate-100"
                  />
                  <button type="submit" className="rounded bg-blue-600 px-3 py-1.5 text-xs font-medium text-white">
                    Add Note
                  </button>
                </form>
              </div>

              {/* Evidence */}
              <div className="space-y-2.5 border-t border-slate-800 pt-4">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-300">
                  <FileText className="h-3.5 w-3.5 text-cyan-400" />
                  Evidence Records ({selected.evidence.length})
                </div>
                <div className="space-y-1.5">
                  {selected.evidence.map((ev) => (
                    <div key={ev.id} className="rounded border border-slate-800 bg-[#0B1120] px-3 py-2 text-xs">
                      <span className="font-mono text-cyan-300">{ev.evidence_type} ({ev.reference_id})</span>
                      <span className="text-slate-400"> · {ev.summary}</span>
                    </div>
                  ))}
                </div>
                <form onSubmit={handleAddEvidence} className="grid grid-cols-1 gap-2 sm:grid-cols-4">
                  <input
                    type="text"
                    value={evType}
                    onChange={(e) => setEvType(e.target.value)}
                    placeholder="Type"
                    className="rounded border border-slate-700 bg-[#0B1120] px-2.5 py-1.5 text-xs text-slate-100"
                  />
                  <input
                    type="text"
                    value={evRef}
                    onChange={(e) => setEvRef(e.target.value)}
                    placeholder="Reference ID"
                    className="rounded border border-slate-700 bg-[#0B1120] px-2.5 py-1.5 text-xs text-slate-100"
                  />
                  <input
                    type="text"
                    value={evSummary}
                    onChange={(e) => setEvSummary(e.target.value)}
                    placeholder="Evidence summary"
                    className="rounded border border-slate-700 bg-[#0B1120] px-2.5 py-1.5 text-xs text-slate-100"
                  />
                  <button type="submit" className="rounded border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800">
                    Attach Evidence
                  </button>
                </form>
              </div>

              {/* Analyst Feedback to CFTI */}
              <form onSubmit={handleSubmitFeedback} className="space-y-2 border-t border-slate-800 pt-4">
                <div className="text-xs font-semibold text-slate-300">Submit Analyst Feedback to CFTI</div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <select
                    value={fbVerdict}
                    onChange={(e) => setFbVerdict(e.target.value as typeof fbVerdict)}
                    className="rounded border border-slate-700 bg-[#0B1120] px-2.5 py-1.5 text-xs text-slate-100"
                  >
                    <option value="confirmed_suspicious">Confirmed Suspicious Indicators</option>
                    <option value="false_positive">False Positive (Legitimate)</option>
                    <option value="needs_monitoring">Needs Continued Monitoring</option>
                  </select>
                  <input
                    type="text"
                    value={fbRationale}
                    onChange={(e) => setFbRationale(e.target.value)}
                    placeholder="Feedback rationale for calibration review..."
                    className="sm:col-span-2 rounded border border-slate-700 bg-[#0B1120] px-2.5 py-1.5 text-xs text-slate-100"
                  />
                </div>
                <button
                  type="submit"
                  className="rounded border border-cyan-500/40 px-3 py-1.5 text-xs font-medium text-cyan-300 hover:bg-cyan-950/30"
                >
                  Submit Feedback for Analyst Validation
                </button>
              </form>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
