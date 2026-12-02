import React, { useEffect, useState } from 'react';
import { Play, CheckCircle2, XCircle } from 'lucide-react';
import { apiRequest } from '../api';

interface TestSuiteReport {
  seed: number;
  totalCases: number;
  positiveCount: number;
  legitimateCount: number;
  thresholdUsed: number;
  confusionMatrix: { tp: number; fp: number; tn: number; fn: number };
  metrics: {
    precision: number;
    recall: number;
    f1: number;
    falsePositiveRate: number;
    accuracy: number;
  };
  latencyMs: { median: number; p95: number; min: number; max: number };
  categoryBreakdown: Array<{ category: string; count: number; passed: number }>;
  unitAndSecurityChecks: Array<{
    name: string;
    category: string;
    passed: boolean;
    detail: string;
    observedScore?: number;
    expectedRange?: string;
  }>;
  formulas: {
    precision: string;
    recall: string;
    f1: string;
    falsePositiveRate: string;
  };
  caveat: string;
  executedAt: string;
}

export const TestingView: React.FC = () => {
  const [report, setReport] = useState<TestSuiteReport | null>(null);
  const [running, setRunning] = useState(false);

  const runTests = async () => {
    setRunning(true);
    try {
      const res = await apiRequest<TestSuiteReport>('/api/test-suite/run', { method: 'POST' });
      setReport(res);
    } finally {
      setRunning(false);
    }
  };

  useEffect(() => {
    void runTests();
  }, []);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-slate-800 bg-[#111827] p-5">
        <div>
          <h2 className="text-base font-semibold text-slate-100">Automated Evaluation & Verification Suite</h2>
          <p className="text-xs text-slate-400">
            Executes 200 deterministic labeled synthetic transactions (seed 20261202 · ~20% fraud-labeled) plus guardrail & RBAC assertions live against the risk engine.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void runTests()}
          disabled={running}
          className="inline-flex items-center gap-2 rounded bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-500 disabled:opacity-50"
        >
          <Play className="h-3.5 w-3.5" />
          {running ? 'Executing 200-Tx Suite...' : 'Run Full 200-Tx Test Suite'}
        </button>
      </div>

      {report && (
        <>
          <div className="rounded border border-amber-500/30 bg-[#111827] p-3.5 text-xs text-amber-200">
            {report.caveat}
          </div>

          {/* Core Classification & Latency Metrics */}
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
            <div className="rounded-lg border border-slate-800 bg-[#111827] p-4">
              <div className="text-xs text-slate-400">Precision</div>
              <div className="mt-1 font-mono text-2xl font-semibold text-emerald-400 tabular-nums">
                {report.metrics.precision}%
              </div>
              <div className="mt-0.5 font-mono text-xs text-slate-500">{report.formulas.precision}</div>
            </div>
            <div className="rounded-lg border border-slate-800 bg-[#111827] p-4">
              <div className="text-xs text-slate-400">Recall</div>
              <div className="mt-1 font-mono text-2xl font-semibold text-cyan-300 tabular-nums">
                {report.metrics.recall}%
              </div>
              <div className="mt-0.5 font-mono text-xs text-slate-500">{report.formulas.recall}</div>
            </div>
            <div className="rounded-lg border border-slate-800 bg-[#111827] p-4">
              <div className="text-xs text-slate-400">F1 Score</div>
              <div className="mt-1 font-mono text-2xl font-semibold text-slate-100 tabular-nums">
                {report.metrics.f1}%
              </div>
              <div className="mt-0.5 font-mono text-xs text-slate-500">{report.formulas.f1}</div>
            </div>
            <div className="rounded-lg border border-slate-800 bg-[#111827] p-4">
              <div className="text-xs text-slate-400">False-Positive Rate</div>
              <div className="mt-1 font-mono text-2xl font-semibold text-amber-400 tabular-nums">
                {report.metrics.falsePositiveRate}%
              </div>
              <div className="mt-0.5 font-mono text-xs text-slate-500">{report.formulas.falsePositiveRate}</div>
            </div>
            <div className="rounded-lg border border-slate-800 bg-[#111827] p-4">
              <div className="text-xs text-slate-400">Engine Latency</div>
              <div className="mt-1 font-mono text-xl font-semibold text-slate-100 tabular-nums">
                {report.latencyMs.median} ms
              </div>
              <div className="mt-0.5 font-mono text-xs text-slate-400 tabular-nums">
                p95: {report.latencyMs.p95} ms
              </div>
            </div>
          </div>

          {/* Confusion Matrix + Category Coverage */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="rounded-lg border border-slate-800 bg-[#111827] p-5 lg:col-span-5">
              <h3 className="text-sm font-semibold text-slate-100">
                Confusion Matrix (Positive Prediction: Score &ge; {report.thresholdUsed})
              </h3>
              <p className="text-xs text-slate-400">
                {report.positiveCount} fraud-labeled · {report.legitimateCount} legitimate · Seed {report.seed}
              </p>

              <div className="mt-4 grid grid-cols-2 gap-3 text-center text-xs">
                <div className="rounded border border-emerald-500/30 bg-emerald-950/20 p-4">
                  <div className="text-slate-400">True Positive (TP)</div>
                  <div className="mt-1 font-mono text-2xl font-bold text-emerald-400 tabular-nums">
                    {report.confusionMatrix.tp}
                  </div>
                </div>
                <div className="rounded border border-amber-500/30 bg-amber-950/20 p-4">
                  <div className="text-slate-400">False Positive (FP)</div>
                  <div className="mt-1 font-mono text-2xl font-bold text-amber-400 tabular-nums">
                    {report.confusionMatrix.fp}
                  </div>
                </div>
                <div className="rounded border border-red-500/30 bg-red-950/20 p-4">
                  <div className="text-slate-400">False Negative (FN)</div>
                  <div className="mt-1 font-mono text-2xl font-bold text-red-400 tabular-nums">
                    {report.confusionMatrix.fn}
                  </div>
                </div>
                <div className="rounded border border-blue-500/30 bg-blue-950/20 p-4">
                  <div className="text-slate-400">True Negative (TN)</div>
                  <div className="mt-1 font-mono text-2xl font-bold text-blue-300 tabular-nums">
                    {report.confusionMatrix.tn}
                  </div>
                </div>
              </div>
            </div>

            <div className="rounded-lg border border-slate-800 bg-[#111827] p-5 lg:col-span-7">
              <h3 className="text-sm font-semibold text-slate-100">Synthetic Scenario Coverage Breakdown</h3>
              <div className="mt-3 divide-y divide-slate-800/70 text-xs">
                {report.categoryBreakdown.map((cat) => (
                  <div key={cat.category} className="flex items-center justify-between py-2.5">
                    <span className="text-slate-200">{cat.category}</span>
                    <span className="font-mono tabular-nums text-cyan-300">
                      {cat.passed} / {cat.count} matched expected tier
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Unit, Guardrail, and Security Checks */}
          <div className="rounded-lg border border-slate-800 bg-[#111827] p-5">
            <h3 className="text-sm font-semibold text-slate-100">Guardrail, Privacy & Policy Assertions</h3>
            <div className="mt-3 divide-y divide-slate-800/70">
              {report.unitAndSecurityChecks.map((chk) => (
                <div key={chk.name} className="flex items-start justify-between gap-4 py-3 text-xs">
                  <div className="flex items-start gap-2.5">
                    {chk.passed ? (
                      <CheckCircle2 className="mt-0.5 h-4 w-4 text-emerald-400 shrink-0" />
                    ) : (
                      <XCircle className="mt-0.5 h-4 w-4 text-red-400 shrink-0" />
                    )}
                    <div>
                      <div className="font-medium text-slate-100">{chk.name}</div>
                      <div className="text-slate-400">{chk.detail}</div>
                    </div>
                  </div>
                  <span className={`font-mono shrink-0 ${chk.passed ? 'text-emerald-400' : 'text-red-400'}`}>
                    {chk.passed ? 'PASS' : 'FAIL'}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
};
