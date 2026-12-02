import React, { useState } from 'react';
import { Play, RotateCcw, ShieldCheck, AlertTriangle, ArrowRight } from 'lucide-react';
import { apiRequest } from '../api';
import type { AccountProfile, AssessmentResult, NavSection } from '../types';
import { riskTextColor } from './OverviewView';

interface SimulatorViewProps {
  accounts: AccountProfile[];
  onAssessed: () => void;
  onNavigate: (section: NavSection) => void;
  onInspectAccount: (accountId: string) => void;
}

interface SimulatorFormState {
  senderId: string;
  receiverId: string;
  amount: number;
  txType: 'ach' | 'p2p' | 'wire' | 'instant_transfer' | 'card_not_present';
  deviceFamiliarity: 'known' | 'recent' | 'new';
  newBeneficiary: boolean;
  loginHour: number;
  ipGeoMismatch: boolean;
  failedLogins: number;
  sessionAnomaly: boolean;
  sessionSpeedSec: number;
  txCount24hOverride: number;
}

const DEFAULT_FORM: SimulatorFormState = {
  senderId: 'ACC-1001',
  receiverId: 'ACC-1002',
  amount: 240,
  txType: 'ach',
  deviceFamiliarity: 'known',
  newBeneficiary: false,
  loginHour: 14,
  ipGeoMismatch: false,
  failedLogins: 0,
  sessionAnomaly: false,
  sessionSpeedSec: 180,
  txCount24hOverride: 1,
};

export const SimulatorView: React.FC<SimulatorViewProps> = ({
  accounts,
  onAssessed,
  onNavigate,
  onInspectAccount,
}) => {
  const findAcc = (suffix: string, fallback: string) =>
    accounts.find((a) => a.id.endsWith(suffix))?.id || fallback;

  const [form, setForm] = useState<SimulatorFormState>({
    ...DEFAULT_FORM,
    senderId: findAcc('1001', 'ACC-1001'),
    receiverId: findAcc('1002', 'ACC-1002'),
  });
  const [activeScenarioLabel, setActiveScenarioLabel] = useState<string>('Custom / Scenario A');
  const [result, setResult] = useState<AssessmentResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const runAssessment = async (payload: SimulatorFormState, label?: string) => {
    setLoading(true);
    setError(null);
    if (label) setActiveScenarioLabel(label);
    try {
      const res = await apiRequest<AssessmentResult>('/api/assess', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setResult(res);
      onAssessed();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Assessment failed');
    } finally {
      setLoading(false);
    }
  };

  const applyAndRunScenario = (
    label: string,
    next: SimulatorFormState
  ) => {
    setForm(next);
    void runAssessment(next, label);
  };

  const handleReset = () => {
    const clean: SimulatorFormState = {
      ...DEFAULT_FORM,
      senderId: findAcc('1001', 'ACC-1001'),
      receiverId: findAcc('1002', 'ACC-1002'),
    };
    setForm(clean);
    setActiveScenarioLabel('Reset to baseline');
    setResult(null);
    setError(null);
  };

  const pipelineSteps = result
    ? [
        {
          id: 'IIP',
          title: '1. Identity Protection (IIP)',
          score: result.componentScores.identity,
          weight: `${(result.weights.identity * 100).toFixed(0)}%`,
          summary: `Device: ${result.moduleDetails.iip.deviceFamiliarity} · Login ${String(result.moduleDetails.iip.loginHour).padStart(2, '0')}:00 UTC · Geo mismatch: ${result.moduleDetails.iip.ipGeoMismatch ? 'Yes' : 'No'} · Failed logins: ${result.moduleDetails.iip.failedLogins}`,
          sub: result.moduleDetails.iip.recommendedVerification,
        },
        {
          id: 'STA',
          title: '2. Smart Transaction Authorization (STA)',
          score: result.componentScores.transaction,
          weight: `${(result.weights.transaction * 100).toFixed(0)}%`,
          summary: `Amount z-score: ${result.moduleDetails.sta.zScore}σ · 24h velocity: ${result.moduleDetails.sta.txCount24h} · New beneficiary: ${result.moduleDetails.sta.newBeneficiary ? 'Yes' : 'No'}`,
          sub: result.moduleDetails.sta.nearThreshold ? 'Amount is positioned just below a common threshold' : 'Normal threshold spacing',
        },
        {
          id: 'AMND',
          title: '3. Mule Network Detection (AMND Graph)',
          score: result.componentScores.network,
          weight: `${(result.weights.network * 100).toFixed(0)}%`,
          summary: `Fan-in: ${result.moduleDetails.amnd.fanInCount} · Rapid forwarding: ${result.moduleDetails.amnd.rapidForwardingCount} · Chain depth: ${result.moduleDetails.amnd.chainDepth} · Density: ${result.moduleDetails.amnd.clusterDensity}`,
          sub: `Receiver investigation confidence: ${result.moduleDetails.amnd.investigationConfidence}% · Flagged proximity: ${result.moduleDetails.amnd.proximityToFlagged ?? 'None within 4 hops'}`,
        },
        {
          id: 'BEH',
          title: '4. Behavioural Baseline',
          score: result.componentScores.behavioural,
          weight: `${(result.weights.behavioural * 100).toFixed(0)}%`,
          summary: `${result.moduleDetails.behavioural.amountRatio}x typical amount · Session speed: ${result.moduleDetails.behavioural.sessionSpeedSec}s · Off-hours: ${result.moduleDetails.behavioural.offHoursTransfer ? 'Yes' : 'No'}`,
          sub: result.moduleDetails.behavioural.unusualChannel ? 'Unusual rail for sender profile' : 'Matches historical payment rail',
        },
        {
          id: 'CFTI',
          title: '5. Threat Intel & Bank Collaboration (CFTI + PPFIC)',
          score: result.componentScores.threatIntel,
          weight: `${(result.weights.threatIntel * 100).toFixed(0)}%`,
          summary: `CFTI matches: ${result.moduleDetails.cfti.matchedIndicators.length} · PPFIC cross-bank matches: ${result.moduleDetails.cfti.ppficMatches.length}`,
          sub:
            result.moduleDetails.cfti.ppficMatches.length > 0
              ? `Corroborated across: ${result.moduleDetails.cfti.ppficMatches.map((m) => m.banksContributing.join(', ')).join(' | ')}`
              : 'No active cross-bank or threat feed match',
        },
      ]
    : [];

  return (
    <div className="space-y-6">
      {/* One-Click Scenarios Bar */}
      <div className="rounded-lg border border-slate-800 bg-[#111827] p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-100">Pre-Transfer Prevention Simulator (PTFP)</h2>
            <p className="text-xs text-slate-400">
              Every synthetic transfer runs sequentially through all six modules prior to authorization.
            </p>
          </div>
          <button
            type="button"
            onClick={handleReset}
            className="inline-flex items-center gap-1.5 rounded border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset
          </button>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
          <button
            type="button"
            onClick={() =>
              applyAndRunScenario('Scenario A: Normal Customer Transaction', {
                senderId: findAcc('1001', 'ACC-1001'),
                receiverId: findAcc('1002', 'ACC-1002'),
                amount: 240,
                txType: 'ach',
                deviceFamiliarity: 'known',
                newBeneficiary: false,
                loginHour: 14,
                ipGeoMismatch: false,
                failedLogins: 0,
                sessionAnomaly: false,
                sessionSpeedSec: 185,
                txCount24hOverride: 1,
              })
            }
            className="rounded-md border border-slate-700/80 bg-[#0B1120] p-3 text-left hover:border-emerald-500/50 transition-colors"
          >
            <div className="text-xs font-semibold text-emerald-400">Scenario A · Normal</div>
            <div className="mt-0.5 text-xs text-slate-300">Routine ACH transfer · Known device & beneficiary</div>
          </button>

          <button
            type="button"
            onClick={() =>
              applyAndRunScenario('Scenario B: Unusual Login + New Beneficiary', {
                senderId: findAcc('1005', 'ACC-1005'),
                receiverId: findAcc('1014', 'ACC-1014'),
                amount: 2950,
                txType: 'instant_transfer',
                deviceFamiliarity: 'new',
                newBeneficiary: true,
                loginHour: 2,
                ipGeoMismatch: true,
                failedLogins: 2,
                sessionAnomaly: true,
                sessionSpeedSec: 32,
                txCount24hOverride: 4,
              })
            }
            className="rounded-md border border-slate-700/80 bg-[#0B1120] p-3 text-left hover:border-amber-500/50 transition-colors"
          >
            <div className="text-xs font-semibold text-amber-400">Scenario B · Identity + Beneficiary</div>
            <div className="mt-0.5 text-xs text-slate-300">02:00 UTC new device, geo mismatch, rapid add</div>
          </button>

          <button
            type="button"
            onClick={() =>
              applyAndRunScenario('Scenario C: Receiver Inside Suspicious Network', {
                senderId: findAcc('1006', 'ACC-1006'),
                receiverId: findAcc('2007', 'ACC-2007'),
                amount: 4850,
                txType: 'instant_transfer',
                deviceFamiliarity: 'new',
                newBeneficiary: true,
                loginHour: 3,
                ipGeoMismatch: true,
                failedLogins: 1,
                sessionAnomaly: true,
                sessionSpeedSec: 26,
                txCount24hOverride: 4,
              })
            }
            className="rounded-md border border-slate-700/80 bg-[#0B1120] p-3 text-left hover:border-red-500/50 transition-colors"
          >
            <div className="text-xs font-semibold text-red-400">Scenario C · Network Hub</div>
            <div className="mt-0.5 text-xs text-slate-300">Receiver has high fan-in, rapid forwarding & PPFIC match</div>
          </button>

          <button
            type="button"
            onClick={() =>
              applyAndRunScenario('False-Positive Check: Legitimate Large Transfer + New Device', {
                senderId: findAcc('1003', 'ACC-1003'),
                receiverId: findAcc('1004', 'ACC-1004'),
                amount: 6400,
                txType: 'wire',
                deviceFamiliarity: 'new',
                newBeneficiary: false,
                loginHour: 11,
                ipGeoMismatch: false,
                failedLogins: 0,
                sessionAnomaly: false,
                sessionSpeedSec: 210,
                txCount24hOverride: 1,
              })
            }
            className="rounded-md border border-slate-700/80 bg-[#0B1120] p-3 text-left hover:border-cyan-500/50 transition-colors"
          >
            <div className="text-xs font-semibold text-cyan-400">False-Positive Guardrail</div>
            <div className="mt-0.5 text-xs text-slate-300">Large wire + new device only · Must stay below HIGH</div>
          </button>
        </div>
      </div>

      {/* Main Split: Form Left + Step-by-Step Pipeline Right */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void runAssessment(form, 'Custom Manual Simulation');
          }}
          className="space-y-4 rounded-lg border border-slate-800 bg-[#111827] p-5 lg:col-span-5"
        >
          <div className="flex items-center justify-between border-b border-slate-800 pb-3">
            <h3 className="text-sm font-semibold text-slate-100">Transaction Inputs</h3>
            <span className="text-xs text-slate-400">{activeScenarioLabel}</span>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs text-slate-400">Sender Account</label>
              <select
                value={form.senderId}
                onChange={(e) => setForm({ ...form, senderId: e.target.value })}
                className="mt-1 w-full rounded border border-slate-700 bg-[#0B1120] px-2.5 py-2 text-xs text-slate-100"
              >
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.id} · {a.holderName}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs text-slate-400">Receiver Account</label>
              <select
                value={form.receiverId}
                onChange={(e) => setForm({ ...form, receiverId: e.target.value })}
                className="mt-1 w-full rounded border border-slate-700 bg-[#0B1120] px-2.5 py-2 text-xs text-slate-100"
              >
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.id} · {a.holderName}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-slate-400">Amount (USD Synthetic)</label>
              <input
                type="number"
                min={1}
                max={1000000}
                step="1"
                value={form.amount}
                onChange={(e) => setForm({ ...form, amount: Number(e.target.value) })}
                className="mt-1 w-full rounded border border-slate-700 bg-[#0B1120] px-2.5 py-2 font-mono text-xs text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs text-slate-400">Transaction Type</label>
              <select
                value={form.txType}
                onChange={(e) => setForm({ ...form, txType: e.target.value as SimulatorFormState['txType'] })}
                className="mt-1 w-full rounded border border-slate-700 bg-[#0B1120] px-2.5 py-2 text-xs text-slate-100"
              >
                <option value="ach">ACH Transfer</option>
                <option value="p2p">P2P Transfer</option>
                <option value="instant_transfer">Instant Transfer</option>
                <option value="wire">Wire Transfer</option>
                <option value="card_not_present">Card Not Present</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-slate-400">Device Familiarity</label>
              <select
                value={form.deviceFamiliarity}
                onChange={(e) =>
                  setForm({ ...form, deviceFamiliarity: e.target.value as SimulatorFormState['deviceFamiliarity'] })
                }
                className="mt-1 w-full rounded border border-slate-700 bg-[#0B1120] px-2.5 py-2 text-xs text-slate-100"
              >
                <option value="known">Known Device</option>
                <option value="recent">Recent (&lt;7 days)</option>
                <option value="new">New / Unrecognized</option>
              </select>
            </div>

            <div>
              <label className="block text-xs text-slate-400">Beneficiary Status</label>
              <select
                value={form.newBeneficiary ? 'new' : 'known'}
                onChange={(e) => setForm({ ...form, newBeneficiary: e.target.value === 'new' })}
                className="mt-1 w-full rounded border border-slate-700 bg-[#0B1120] px-2.5 py-2 text-xs text-slate-100"
              >
                <option value="known">Existing Beneficiary</option>
                <option value="new">New Beneficiary</option>
              </select>
            </div>
          </div>

          <div className="border-t border-slate-800 pt-3">
            <div className="text-xs font-medium text-slate-300">Identity & Behavioural Context</div>
            <div className="mt-2 grid grid-cols-3 gap-2.5">
              <div>
                <label className="block text-xs text-slate-400">Login Hour (UTC)</label>
                <input
                  type="number"
                  min={0}
                  max={23}
                  value={form.loginHour}
                  onChange={(e) => setForm({ ...form, loginHour: Number(e.target.value) })}
                  className="mt-1 w-full rounded border border-slate-700 bg-[#0B1120] px-2 py-1.5 font-mono text-xs text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400">Failed Logins</label>
                <input
                  type="number"
                  min={0}
                  max={10}
                  value={form.failedLogins}
                  onChange={(e) => setForm({ ...form, failedLogins: Number(e.target.value) })}
                  className="mt-1 w-full rounded border border-slate-700 bg-[#0B1120] px-2 py-1.5 font-mono text-xs text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400">Session Sec</label>
                <input
                  type="number"
                  min={5}
                  max={1800}
                  value={form.sessionSpeedSec}
                  onChange={(e) => setForm({ ...form, sessionSpeedSec: Number(e.target.value) })}
                  className="mt-1 w-full rounded border border-slate-700 bg-[#0B1120] px-2 py-1.5 font-mono text-xs text-slate-100"
                />
              </div>
            </div>

            <div className="mt-3 flex flex-wrap gap-4 text-xs text-slate-300">
              <label className="inline-flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={form.ipGeoMismatch}
                  onChange={(e) => setForm({ ...form, ipGeoMismatch: e.target.checked })}
                  className="rounded border-slate-600 bg-slate-900"
                />
                IP / Geo Mismatch
              </label>
              <label className="inline-flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={form.sessionAnomaly}
                  onChange={(e) => setForm({ ...form, sessionAnomaly: e.target.checked })}
                  className="rounded border-slate-600 bg-slate-900"
                />
                Session Anomaly
              </label>
            </div>
          </div>

          {error && (
            <div className="flex items-center gap-2 rounded border border-red-500/40 bg-red-950/30 p-2.5 text-xs text-red-300">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="inline-flex w-full items-center justify-center gap-2 rounded-md bg-blue-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-500 disabled:opacity-50"
          >
            <Play className="h-4 w-4" />
            {loading ? 'Evaluating via /api/assess...' : 'Run Pre-Transfer Assessment'}
          </button>
        </form>

        {/* Step-by-Step Decision Output */}
        <div className="space-y-4 rounded-lg border border-slate-800 bg-[#111827] p-5 lg:col-span-7">
          {!result ? (
            <div className="flex h-full min-h-[360px] flex-col items-center justify-center text-center">
              <ShieldCheck className="h-10 w-10 text-cyan-500/60" />
              <h3 className="mt-3 text-sm font-semibold text-slate-200">
                Ready for Pre-Authorization Scoring
              </h3>
              <p className="mt-1 max-w-md text-xs text-slate-400">
                Select one of the four quick scenarios above or submit custom inputs to observe each of the six signal modules feed into the Central Risk Engine.
              </p>
            </div>
          ) : (
            <div className="space-y-5">
              {/* Overall Decision Banner */}
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-800 pb-4">
                <div>
                  <div className="text-xs font-mono text-slate-400">
                    {result.assessmentId} · {result.senderId} → {result.receiverId} · ${result.amount.toLocaleString()}
                  </div>
                  <div className="mt-1 flex items-baseline gap-3">
                    <span className={`font-mono text-3xl font-bold tabular-nums ${riskTextColor(result.classification)}`}>
                      {result.overallScore.toFixed(1)}
                    </span>
                    <span className="text-xs text-slate-400">/ 100</span>
                    <span className={`text-sm font-semibold ${riskTextColor(result.classification)}`}>
                      {result.classification} RISK
                    </span>
                  </div>
                  <div className="mt-1 text-xs font-medium text-slate-200">
                    Recommended Action: {result.recommendedAction}
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      onInspectAccount(result.receiverId);
                      onNavigate('mule-investigation');
                    }}
                    className="inline-flex items-center gap-1 rounded border border-slate-700 px-3 py-1.5 text-xs text-cyan-300 hover:bg-slate-800"
                  >
                    Inspect Receiver Graph
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {/* Plain-language explanation */}
              <div className="rounded-md border border-slate-800 bg-[#0B1120] p-3.5 text-xs leading-relaxed text-slate-200">
                <div>{result.plainLanguageExplanation}</div>
                <div className="mt-2 text-slate-500">{result.policyDisclaimer}</div>
              </div>

              {/* 5 Component Modules Feeding Central Engine */}
              <div className="space-y-2.5">
                <div className="text-xs font-semibold text-slate-300">
                  Step-by-Step Signal Pipeline (PTFP Integration)
                </div>
                {pipelineSteps.map((step) => {
                  const tierColor =
                    step.score >= 60 ? 'bg-red-500' : step.score >= 30 ? 'bg-amber-500' : 'bg-emerald-500';
                  return (
                    <div key={step.id} className="rounded border border-slate-800/90 bg-[#0B1120] p-3">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-medium text-slate-200">{step.title}</span>
                        <span className="font-mono tabular-nums text-slate-300">
                          {step.score}/100 · Weight {step.weight}
                        </span>
                      </div>
                      <div className="mt-1.5 h-1.5 w-full rounded bg-slate-800">
                        <div className={`h-1.5 rounded ${tierColor}`} style={{ width: `${step.score}%` }} />
                      </div>
                      <div className="mt-1.5 text-xs text-slate-400">{step.summary}</div>
                      <div className="mt-0.5 text-xs text-cyan-300/90">{step.sub}</div>
                    </div>
                  );
                })}
              </div>

              {/* Ranked Contributing Indicators */}
              <div>
                <div className="text-xs font-semibold text-slate-300">
                  Ranked Contributing Indicators ({result.contributingIndicators.length})
                </div>
                {result.contributingIndicators.length === 0 ? (
                  <p className="mt-2 text-xs text-slate-500">
                    No elevated risk indicators triggered. Behaviour matches normal synthetic baseline.
                  </p>
                ) : (
                  <div className="mt-2 divide-y divide-slate-800 rounded border border-slate-800 bg-[#0B1120]">
                    {result.contributingIndicators.map((ind, idx) => (
                      <div key={idx} className="flex items-start justify-between gap-3 px-3 py-2 text-xs">
                        <div>
                          <div className="font-medium text-slate-200">
                            {ind.module} · {ind.indicator}
                          </div>
                          <div className="text-slate-400">{ind.detail}</div>
                        </div>
                        <span
                          className={`shrink-0 font-mono tabular-nums ${
                            ind.severity === 'high'
                              ? 'text-red-400'
                              : ind.severity === 'medium'
                                ? 'text-amber-400'
                                : 'text-slate-400'
                          }`}
                        >
                          +{ind.impactPoints}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
