import React from 'react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import type { NavSection } from '../types';

export interface DemoStep {
  title: string;
  section: NavSection;
  summary: string;
  judgeAction: string;
}

export const GUIDED_DEMO_STEPS: DemoStep[] = [
  {
    title: '1. Live Operational Overview',
    section: 'overview',
    summary:
      'All metrics on this screen are computed live from SQLite across 23 synthetic accounts and 58+ seeded transactions—nothing is hard-coded.',
    judgeAction: 'Inspect the LOW / MEDIUM / HIGH distribution and open cases summary, then proceed to the Pre-Transfer Simulator.',
  },
  {
    title: '2. Pre-Transfer Prevention Simulator (PTFP)',
    section: 'pre-transfer',
    summary:
      'Every transaction passes sequentially through Identity (IIP), Transaction (STA), Network (AMND), Behavioural, and Threat Intel (CFTI/PPFIC) before authorization.',
    judgeAction: 'Click Scenario A (Normal), Scenario C (Suspicious Network), and the False-Positive Stress Scenario (New Device + Large Transfer < 60) to verify the guardrail.',
  },
  {
    title: '3. Fraud Network Explorer (AMND)',
    section: 'network-explorer',
    summary:
      'The in-process directed graph detects fan-in from common sources, rapid in-to-out forwarding, multi-hop chains, flagged proximity, and cluster density.',
    judgeAction: 'Filter by "Suspicious Links Only" and click ACC-2007 or ACC-2010 to inspect investigation confidence without labeling accounts "mule".',
  },
  {
    title: '4. Single-Account Deep Dive',
    section: 'mule-investigation',
    summary:
      'Analysts inspect 1-hop inbound/outbound flows, exact rapid-forwarding minute deltas, and open linked investigation cases.',
    judgeAction: 'Select ACC-2007 to review the 18–26 minute pass-through timelines and upstream common source.',
  },
  {
    title: '5. Threat Intelligence & Drift Governance (CFTI)',
    section: 'threat-intel',
    summary:
      'Tracks emerging indicators, real PSI and Kolmogorov-Smirnov amount drift, and enforces human-in-the-loop governance: Analyst validates -> Supervisor approves.',
    judgeAction: 'Review the PSI/KS drift buckets and two-step Analyst/Supervisor model calibration workflow.',
  },
  {
    title: '6. Cross-Bank Collaboration (PPFIC)',
    section: 'bank-collab',
    summary:
      'Banks A, B, and C compare salted SHA-256 pseudonymous references and permitted risk indicators only, with an adapter ready for cryptographic PSI.',
    judgeAction: 'Test hashing an account reference and inspect multi-bank matches for ACC-2010 and ACC-2007.',
  },
  {
    title: '7. Reproducible 200-Transaction Evaluation',
    section: 'testing',
    summary:
      'Executes a fixed-seed (20261202) 200-transaction synthetic benchmark plus security and data-minimization assertions in real time.',
    judgeAction: 'Click "Run Full 200-Tx Test Suite" to inspect live Precision, Recall, F1, False-Positive Rate, Confusion Matrix, and median/p95 latency.',
  },
];

interface GuidedDemoOverlayProps {
  active: boolean;
  stepIndex: number;
  onStepChange: (index: number) => void;
  onClose: () => void;
}

export const GuidedDemoOverlay: React.FC<GuidedDemoOverlayProps> = ({
  active,
  stepIndex,
  onStepChange,
  onClose,
}) => {
  if (!active) return null;
  const step = GUIDED_DEMO_STEPS[stepIndex];

  return (
    <div className="fixed bottom-5 right-5 z-40 w-full max-w-md rounded-lg border border-cyan-500/40 bg-[#0F172A]/95 p-4 shadow-2xl backdrop-blur">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="text-xs font-mono text-cyan-400">
            Guided Demo · Step {stepIndex + 1} of {GUIDED_DEMO_STEPS.length}
          </div>
          <h3 className="mt-0.5 text-sm font-semibold text-slate-100">{step.title}</h3>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
          aria-label="Exit guided demo"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <p className="mt-2 text-xs leading-relaxed text-slate-300">{step.summary}</p>
      <div className="mt-2.5 rounded border border-slate-800 bg-[#0B1120] p-2.5 text-xs text-slate-300">
        <span className="font-semibold text-cyan-300">Try this: </span>
        {step.judgeAction}
      </div>

      <div className="mt-3 flex items-center justify-between gap-2">
        <button
          type="button"
          disabled={stepIndex === 0}
          onClick={() => onStepChange(stepIndex - 1)}
          className="inline-flex items-center gap-1 rounded border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800 disabled:opacity-40"
        >
          <ChevronLeft className="h-3.5 w-3.5" />
          Previous
        </button>

        <div className="flex items-center gap-1">
          {GUIDED_DEMO_STEPS.map((_, idx) => (
            <button
              key={idx}
              type="button"
              onClick={() => onStepChange(idx)}
              aria-label={`Jump to step ${idx + 1}`}
              className={`h-1.5 rounded-full transition-all ${
                idx === stepIndex ? 'w-5 bg-cyan-400' : 'w-1.5 bg-slate-700 hover:bg-slate-500'
              }`}
            />
          ))}
        </div>

        {stepIndex < GUIDED_DEMO_STEPS.length - 1 ? (
          <button
            type="button"
            onClick={() => onStepChange(stepIndex + 1)}
            className="inline-flex items-center gap-1 rounded bg-cyan-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-cyan-500"
          >
            Next
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        ) : (
          <button
            type="button"
            onClick={onClose}
            className="rounded bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-500"
          >
            Finish Tour
          </button>
        )}
      </div>
    </div>
  );
};
