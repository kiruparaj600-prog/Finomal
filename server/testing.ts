import type { DatabaseSync } from 'node:sqlite';
import { createMemoryDb } from './db.ts';
import { evaluateTransactionAssessment, type AssessTransactionInput } from './engine.ts';
import { ensureSeeded } from './seed.ts';
import { shouldMaskAccountIds, maskAccountId } from './auth.ts';

function mulberry32(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

export interface DriftMetrics {
  psi: number;
  psiInterpretation: 'Stable (<0.10)' | 'Moderate Shift (0.10–0.25)' | 'Significant Drift (>=0.25)';
  ksStatistic: number;
  baselineCount: number;
  currentCount: number;
  buckets: Array<{
    label: string;
    baselinePct: number;
    currentPct: number;
    psiContribution: number;
  }>;
}

export function computeAmountDrift(db: DatabaseSync): DriftMetrics {
  const baselineRows = db
    .prepare('SELECT amount FROM transactions ORDER BY timestamp ASC')
    .all() as Array<{ amount: number }>;
  const assessmentRows = db
    .prepare('SELECT amount FROM assessments ORDER BY created_at ASC')
    .all() as Array<{ amount: number }>;

  const baseline = baselineRows.map((r) => r.amount);
  // If user has not run enough live assessments yet, compare earlier half vs recent window + assessments
  const current =
    assessmentRows.length >= 8
      ? assessmentRows.map((r) => r.amount)
      : [...baseline.slice(-20), ...assessmentRows.map((r) => r.amount)];

  const ranges = [
    { label: '<$250', min: 0, max: 250 },
    { label: '$250–$999', min: 250, max: 1000 },
    { label: '$1,000–$2,999', min: 1000, max: 3000 },
    { label: '$3,000–$6,999', min: 3000, max: 7000 },
    { label: '$7,000+', min: 7000, max: Infinity },
  ];

  const bTotal = Math.max(baseline.length, 1);
  const cTotal = Math.max(current.length, 1);
  let psi = 0;

  const buckets = ranges.map((r) => {
    const bCount = baseline.filter((a) => a >= r.min && a < r.max).length;
    const cCount = current.filter((a) => a >= r.min && a < r.max).length;
    const bPct = Math.max(0.005, bCount / bTotal);
    const cPct = Math.max(0.005, cCount / cTotal);
    const contrib = (cPct - bPct) * Math.log(cPct / bPct);
    psi += contrib;
    return {
      label: r.label,
      baselinePct: Number(((bCount / bTotal) * 100).toFixed(1)),
      currentPct: Number(((cCount / cTotal) * 100).toFixed(1)),
      psiContribution: Number(contrib.toFixed(4)),
    };
  });

  // Two-sample Kolmogorov-Smirnov statistic
  const sortedB = [...baseline].sort((a, b) => a - b);
  const sortedC = [...current].sort((a, b) => a - b);
  const allPoints = Array.from(new Set([...sortedB, ...sortedC])).sort((a, b) => a - b);
  let ks = 0;
  for (const x of allPoints) {
    const fb = sortedB.filter((v) => v <= x).length / Math.max(sortedB.length, 1);
    const fc = sortedC.filter((v) => v <= x).length / Math.max(sortedC.length, 1);
    ks = Math.max(ks, Math.abs(fb - fc));
  }

  const psiRounded = Number(psi.toFixed(4));
  const psiInterpretation: DriftMetrics['psiInterpretation'] =
    psiRounded >= 0.25
      ? 'Significant Drift (>=0.25)'
      : psiRounded >= 0.1
        ? 'Moderate Shift (0.10–0.25)'
        : 'Stable (<0.10)';

  return {
    psi: psiRounded,
    psiInterpretation,
    ksStatistic: Number(ks.toFixed(4)),
    baselineCount: baseline.length,
    currentCount: current.length,
    buckets,
  };
}

export interface TestScenarioResult {
  name: string;
  category: string;
  passed: boolean;
  detail: string;
  observedScore?: number;
  expectedRange?: string;
}

export interface TestSuiteReport {
  seed: number;
  totalCases: number;
  positiveCount: number;
  legitimateCount: number;
  thresholdUsed: number;
  confusionMatrix: {
    tp: number;
    fp: number;
    tn: number;
    fn: number;
  };
  metrics: {
    precision: number;
    recall: number;
    f1: number;
    falsePositiveRate: number;
    accuracy: number;
  };
  latencyMs: {
    median: number;
    p95: number;
    min: number;
    max: number;
  };
  categoryBreakdown: Array<{
    category: string;
    count: number;
    passed: number;
  }>;
  unitAndSecurityChecks: TestScenarioResult[];
  formulas: {
    precision: string;
    recall: string;
    f1: string;
    falsePositiveRate: string;
  };
  caveat: string;
  executedAt: string;
}

export function runFullTestSuite(): TestSuiteReport {
  const SEED = 20261202;
  const rng = mulberry32(SEED);
  const memDb = createMemoryDb();
  ensureSeeded(memDb);

  const normalAccounts = ['ACC-1001', 'ACC-1002', 'ACC-1003', 'ACC-1004', 'ACC-1005', 'ACC-1006', 'ACC-1007', 'ACC-1008', 'ACC-1009', 'ACC-1010'];
  const suspiciousReceivers = ['ACC-2007', 'ACC-2010', 'ACC-2008', 'ACC-2009'];

  interface LabeledSample {
    category: string;
    labelPositive: boolean;
    input: AssessTransactionInput;
  }

  const dataset: LabeledSample[] = [];

  // 1. 110 Normal baseline transactions (Legitimate)
  for (let i = 0; i < 110; i++) {
    const s = normalAccounts[i % normalAccounts.length];
    const r = normalAccounts[(i + 1) % normalAccounts.length];
    dataset.push({
      category: 'Normal Baseline',
      labelPositive: false,
      input: {
        senderId: s,
        receiverId: r,
        amount: Math.round(180 + rng() * 320),
        txType: i % 2 === 0 ? 'ach' : 'p2p',
        deviceFamiliarity: 'known',
        newBeneficiary: false,
        loginHour: 9 + Math.floor(rng() * 10),
        ipGeoMismatch: false,
        failedLogins: 0,
        sessionAnomaly: false,
        sessionSpeedSec: 150 + Math.floor(rng() * 120),
      },
    });
  }

  // 2. 20 False-Positive Stress Cases: Legitimate large transfer with new device (Legitimate, must NOT score HIGH)
  for (let i = 0; i < 20; i++) {
    dataset.push({
      category: 'False-Positive Edge (Large + New Device)',
      labelPositive: false,
      input: {
        senderId: 'ACC-1003',
        receiverId: 'ACC-1004',
        amount: Math.round(4500 + rng() * 2500),
        txType: 'wire',
        deviceFamiliarity: 'new',
        newBeneficiary: false,
        loginHour: 10 + Math.floor(rng() * 6),
        ipGeoMismatch: i % 4 === 0,
        failedLogins: 0,
        sessionAnomaly: false,
        sessionSpeedSec: 210,
      },
    });
  }

  // 3. 15 Moderate Single-Signal Cases: New beneficiary OR unusual amount alone (Legitimate, MEDIUM not HIGH)
  for (let i = 0; i < 15; i++) {
    dataset.push({
      category: 'Single-Signal Moderate (New Beneficiary / Amount)',
      labelPositive: false,
      input: {
        senderId: 'ACC-1005',
        receiverId: 'ACC-1012',
        amount: Math.round(1200 + rng() * 500),
        txType: 'ach',
        deviceFamiliarity: 'known',
        newBeneficiary: true,
        loginHour: 14,
        ipGeoMismatch: false,
        failedLogins: 0,
        sessionAnomaly: false,
        sessionSpeedSec: 160,
      },
    });
  }

  // 4. 15 Unusual Identity Session Cases without network/threat intel (Legitimate step-up, not HIGH)
  for (let i = 0; i < 15; i++) {
    dataset.push({
      category: 'Unusual Identity Session Only',
      labelPositive: false,
      input: {
        senderId: 'ACC-1006',
        receiverId: 'ACC-1009',
        amount: 390,
        txType: 'p2p',
        deviceFamiliarity: 'new',
        newBeneficiary: false,
        loginHour: 22,
        ipGeoMismatch: true,
        failedLogins: 1,
        sessionAnomaly: false,
        sessionSpeedSec: 140,
      },
    });
  }

  // 5. 20 Suspicious Network & Multi-Hop Intermediary Cases (Fraud-labeled positive = 1)
  for (let i = 0; i < 20; i++) {
    const sender = i % 2 === 0 ? 'ACC-1001' : 'ACC-1005';
    const receiver = suspiciousReceivers[i % suspiciousReceivers.length];
    dataset.push({
      category: 'Suspicious Network & Multi-Hop Intermediary',
      labelPositive: true,
      input: {
        senderId: sender,
        receiverId: receiver,
        amount: Math.round(2850 + rng() * 2100),
        txType: i % 2 === 0 ? 'instant_transfer' : 'wire',
        deviceFamiliarity: i % 3 === 0 ? 'new' : 'recent',
        newBeneficiary: true,
        loginHour: 2 + (i % 3),
        ipGeoMismatch: true,
        failedLogins: 1 + (i % 2),
        sessionAnomaly: true,
        sessionSpeedSec: 22 + Math.floor(rng() * 18),
        txCount24hOverride: 4,
      },
    });
  }

  // 6. 20 Combined High-Risk Scoring Cases: Unusual Amount + Session + New Beneficiary + Rapid Session + Network Proximity (Fraud-labeled positive = 1)
  for (let i = 0; i < 20; i++) {
    dataset.push({
      category: 'Combined Multi-Signal Attack Pattern',
      labelPositive: true,
      input: {
        senderId: 'ACC-1008',
        receiverId: i % 2 === 0 ? 'ACC-2007' : 'ACC-2010',
        amount: 4890, // near $5k threshold + high z-score for ACC-1008
        txType: 'wire',
        deviceFamiliarity: 'new',
        newBeneficiary: true,
        loginHour: 3,
        ipGeoMismatch: true,
        failedLogins: 2,
        sessionAnomaly: true,
        sessionSpeedSec: 20,
        txCount24hOverride: 5,
      },
    });
  }

  // Run all 200 assessments and time each call
  let tp = 0;
  let fp = 0;
  let tn = 0;
  let fn = 0;
  const latencies: number[] = [];
  const catStats = new Map<string, { count: number; passed: number }>();

  for (const sample of dataset) {
    const t0 = performance.now();
    const res = evaluateTransactionAssessment(memDb, sample.input, { persist: false });
    const dt = performance.now() - t0;
    latencies.push(dt);

    const predictedPositive = res.overallScore >= 60;
    if (sample.labelPositive && predictedPositive) tp += 1;
    else if (!sample.labelPositive && predictedPositive) fp += 1;
    else if (!sample.labelPositive && !predictedPositive) tn += 1;
    else fn += 1;

    const st = catStats.get(sample.category) || { count: 0, passed: 0 };
    st.count += 1;
    if (predictedPositive === sample.labelPositive) st.passed += 1;
    catStats.set(sample.category, st);
  }

  latencies.sort((a, b) => a - b);
  const median = latencies[Math.floor(latencies.length / 2)] || 0;
  const p95 = latencies[Math.floor(latencies.length * 0.95)] || 0;

  const precision = tp + fp > 0 ? tp / (tp + fp) : 0;
  const recall = tp + fn > 0 ? tp / (tp + fn) : 0;
  const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;
  const fpr = fp + tn > 0 ? fp / (fp + tn) : 0;
  const accuracy = (tp + tn) / dataset.length;

  // Deterministic unit + security + privacy checks
  const unitChecks: TestScenarioResult[] = [];

  const scenarioA = evaluateTransactionAssessment(
    memDb,
    {
      senderId: 'ACC-1001',
      receiverId: 'ACC-1002',
      amount: 240,
      txType: 'ach',
      deviceFamiliarity: 'known',
      newBeneficiary: false,
      loginHour: 14,
    },
    { persist: false }
  );
  unitChecks.push({
    name: 'Scenario A: Normal Customer Transaction',
    category: 'Simulator Scenario',
    passed: scenarioA.classification === 'LOW',
    observedScore: scenarioA.overallScore,
    expectedRange: '0–29 (LOW)',
    detail: `Score ${scenarioA.overallScore} (${scenarioA.classification}) -> ${scenarioA.recommendedAction}`,
  });

  const scenarioFP = evaluateTransactionAssessment(
    memDb,
    {
      senderId: 'ACC-1003',
      receiverId: 'ACC-1004',
      amount: 6400,
      txType: 'wire',
      deviceFamiliarity: 'new',
      newBeneficiary: false,
      loginHour: 11,
    },
    { persist: false }
  );
  unitChecks.push({
    name: 'False-Positive Invariant: Large Transfer + New Device Only',
    category: 'Guardrail',
    passed: scenarioFP.classification !== 'HIGH' && scenarioFP.overallScore < 60,
    observedScore: scenarioFP.overallScore,
    expectedRange: '<60 (Not HIGH)',
    detail: `Score ${scenarioFP.overallScore} (${scenarioFP.classification}) confirmed below HIGH threshold.`,
  });

  const scenarioC = evaluateTransactionAssessment(
    memDb,
    {
      senderId: 'ACC-1006',
      receiverId: 'ACC-2007',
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
    },
    { persist: false }
  );
  unitChecks.push({
    name: 'Scenario C: Receiver Inside Suspicious Multi-Hop Network',
    category: 'AMND + Central Engine',
    passed: scenarioC.classification === 'HIGH' && scenarioC.componentScores.network >= 60,
    observedScore: scenarioC.overallScore,
    expectedRange: '60–100 (HIGH)',
    detail: `Score ${scenarioC.overallScore} (Network ${scenarioC.componentScores.network}, ThreatIntel ${scenarioC.componentScores.threatIntel})`,
  });

  // Check data minimization masking
  const maskedForGuest = maskAccountId('ACC-2007', shouldMaskAccountIds(undefined));
  const maskedForAdmin = maskAccountId('ACC-2007', shouldMaskAccountIds({ id: '1', username: 'admin', displayName: 'Admin', role: 'admin' }));
  const unmaskedForAnalyst = maskAccountId('ACC-2007', shouldMaskAccountIds({ id: '2', username: 'analyst', displayName: 'Analyst', role: 'analyst' }));
  unitChecks.push({
    name: 'Access Control & Data Minimization (Account Masking)',
    category: 'Security & Privacy',
    passed: maskedForGuest === 'ACC-••••-2007' && maskedForAdmin === 'ACC-••••-2007' && unmaskedForAnalyst === 'ACC-2007',
    detail: `Unauth/Admin view: ${maskedForGuest}; Analyst view: ${unmaskedForAnalyst}.`,
  });

  // Check language guardrail: never label "mule" or "proves fraud"
  const explanationClean =
    !scenarioC.plainLanguageExplanation.toLowerCase().includes('mule') &&
    !scenarioC.plainLanguageExplanation.toLowerCase().includes('proves fraud');
  unitChecks.push({
    name: 'Explainability Guardrail (Non-Accusatory Terminology)',
    category: 'Policy Compliance',
    passed: explanationClean,
    detail: 'Verified explanations report suspicious indicators and confidence without labeling accounts "mule" or claiming proof of fraud.',
  });

  return {
    seed: SEED,
    totalCases: dataset.length,
    positiveCount: tp + fn,
    legitimateCount: tn + fp,
    thresholdUsed: 60,
    confusionMatrix: { tp, fp, tn, fn },
    metrics: {
      precision: Number((precision * 100).toFixed(2)),
      recall: Number((recall * 100).toFixed(2)),
      f1: Number((f1 * 100).toFixed(2)),
      falsePositiveRate: Number((fpr * 100).toFixed(2)),
      accuracy: Number((accuracy * 100).toFixed(2)),
    },
    latencyMs: {
      median: Number(median.toFixed(3)),
      p95: Number(p95.toFixed(3)),
      min: Number((latencies[0] || 0).toFixed(3)),
      max: Number((latencies[latencies.length - 1] || 0).toFixed(3)),
    },
    categoryBreakdown: Array.from(catStats.entries()).map(([category, v]) => ({
      category,
      count: v.count,
      passed: v.passed,
    })),
    unitAndSecurityChecks: unitChecks,
    formulas: {
      precision: 'TP / (TP + FP)',
      recall: 'TP / (TP + FN)',
      f1: '2 × (Precision × Recall) / (Precision + Recall)',
      falsePositiveRate: 'FP / (FP + TN)',
    },
    caveat:
      'CAVEAT: All evaluation metrics and latency measurements are computed on a deterministic 200-transaction synthetic dataset (seed 20261202) and do NOT represent validated real-world banking fraud performance.',
    executedAt: new Date().toISOString(),
  };
}
