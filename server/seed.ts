import type { DatabaseSync } from 'node:sqlite';
import { DEFAULT_RISK_WEIGHTS } from './config.ts';
import { updateEngineWeights, logAudit } from './db.ts';
import { evaluateTransactionAssessment } from './engine.ts';
import { hashAccountRef } from './ppfic.ts';

function mulberry32(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

export function ensureSeeded(db: DatabaseSync): void {
  const row = db.prepare('SELECT COUNT(*) as cnt FROM accounts').get() as { cnt: number };
  if (row.cnt === 0) {
    seedAllDemoData(db, false);
  }
}

export function resetDemoData(db: DatabaseSync, actor = 'admin', actorRole = 'admin'): void {
  // Preserve registered user accounts so active sessions remain valid during reset
  db.exec(`
    DELETE FROM case_notes;
    DELETE FROM case_evidence;
    DELETE FROM analyst_feedback;
    DELETE FROM cases;
    DELETE FROM model_updates;
    DELETE FROM assessments;
    DELETE FROM transactions;
    DELETE FROM login_events;
    DELETE FROM threat_indicators;
    DELETE FROM ppfic_bank_records;
    DELETE FROM accounts;
    DELETE FROM audit_logs;
  `);
  updateEngineWeights(db, DEFAULT_RISK_WEIGHTS, actor);
  seedAllDemoData(db, true, actor, actorRole);
}

function seedAllDemoData(db: DatabaseSync, isReset: boolean, actor = 'system', actorRole = 'admin'): void {
  const rng = mulberry32(20261202);
  const baseTime = new Date('2026-11-28T10:00:00.000Z').getTime();

  const accountsData = [
    // Normal retail & business accounts (12)
    { id: 'ACC-1001', holder: 'Clara Morales', segment: 'Retail Checking', mean: 280, std: 95, hs: 8, he: 21, types: 'ach,p2p', dev: 'DEV-CM-01', region: 'US-West', flagged: 0, reason: null, age: 840 },
    { id: 'ACC-1002', holder: 'Liam Ortiz', segment: 'Retail Checking', mean: 310, std: 110, hs: 8, he: 22, types: 'ach,p2p', dev: 'DEV-LO-01', region: 'US-West', flagged: 0, reason: null, age: 620 },
    { id: 'ACC-1003', holder: 'Nadia Patel', segment: 'Private Wealth', mean: 2600, std: 1200, hs: 7, he: 20, types: 'wire,ach', dev: 'DEV-NP-01', region: 'US-East', flagged: 0, reason: null, age: 1450 },
    { id: 'ACC-1004', holder: 'Apex Property Mgmt', segment: 'Commercial Escrow', mean: 4800, std: 1400, hs: 8, he: 18, types: 'wire,ach', dev: 'DEV-AP-01', region: 'US-East', flagged: 0, reason: null, age: 1820 },
    { id: 'ACC-1005', holder: 'Devon Brooks', segment: 'Small Business', mean: 640, std: 210, hs: 9, he: 19, types: 'ach,p2p', dev: 'DEV-DB-01', region: 'US-Central', flagged: 0, reason: null, age: 490 },
    { id: 'ACC-1006', holder: 'Hannah Kim', segment: 'Retail Checking', mean: 410, std: 140, hs: 8, he: 21, types: 'ach,p2p,card_not_present', dev: 'DEV-HK-01', region: 'US-West', flagged: 0, reason: null, age: 710 },
    { id: 'ACC-1007', holder: 'Northstar Logistics', segment: 'Commercial Operating', mean: 1950, std: 520, hs: 7, he: 19, types: 'ach,wire', dev: 'DEV-NL-01', region: 'US-Central', flagged: 0, reason: null, age: 1100 },
    { id: 'ACC-1008', holder: 'Samuel Green', segment: 'Retail Checking', mean: 230, std: 85, hs: 9, he: 22, types: 'p2p,ach', dev: 'DEV-SG-01', region: 'US-East', flagged: 0, reason: null, age: 380 },
    { id: 'ACC-1009', holder: 'Maya Lin', segment: 'Retail Savings', mean: 520, std: 175, hs: 8, he: 20, types: 'ach,p2p', dev: 'DEV-ML-01', region: 'US-West', flagged: 0, reason: null, age: 910 },
    { id: 'ACC-1010', holder: 'Civic Utility Co', segment: 'Merchant Settlement', mean: 1400, std: 420, hs: 6, he: 18, types: 'ach', dev: 'DEV-CU-01', region: 'US-Central', flagged: 0, reason: null, age: 2100 },
    { id: 'ACC-1011', holder: 'Owen Wright', segment: 'Retail Checking', mean: 350, std: 120, hs: 8, he: 21, types: 'ach,p2p', dev: 'DEV-OW-01', region: 'US-East', flagged: 0, reason: null, age: 540 },
    { id: 'ACC-1012', holder: 'Brianna Foster', segment: 'Freelance Checking', mean: 720, std: 250, hs: 9, he: 22, types: 'ach,p2p', dev: 'DEV-BF-01', region: 'US-West', flagged: 0, reason: null, age: 430 },
    { id: 'ACC-1014', holder: 'Unverified Recipient 14', segment: 'Newly Opened Digital', mean: 190, std: 80, hs: 10, he: 23, types: 'instant_transfer', dev: 'DEV-UR-14', region: 'US-East', flagged: 0, reason: null, age: 19 },

    // Network Cluster 1 & 2 (9 accounts forming multi-hop / fan-in / rapid-forwarding structures)
    { id: 'ACC-2001', holder: 'Relay Source 01', segment: 'Digital Checking', mean: 1200, std: 480, hs: 0, he: 23, types: 'instant_transfer,wire', dev: 'DEV-RS-01', region: 'EU-West', flagged: 1, reason: 'Synthetic indicator: coordinated outbound distribution pattern', age: 28 },
    { id: 'ACC-2002', holder: 'Pass-Through 02', segment: 'Digital Checking', mean: 920, std: 320, hs: 10, he: 23, types: 'instant_transfer', dev: 'DEV-PT-02', region: 'US-East', flagged: 0, reason: null, age: 34 },
    { id: 'ACC-2003', holder: 'Pass-Through 03', segment: 'Digital Checking', mean: 880, std: 310, hs: 10, he: 23, types: 'instant_transfer', dev: 'DEV-PT-03', region: 'US-East', flagged: 0, reason: null, age: 31 },
    { id: 'ACC-2004', holder: 'Pass-Through 04', segment: 'Digital Checking', mean: 940, std: 330, hs: 10, he: 23, types: 'instant_transfer', dev: 'DEV-PT-04', region: 'US-Central', flagged: 0, reason: null, age: 25 },
    { id: 'ACC-2005', holder: 'Pass-Through 05', segment: 'Digital Checking', mean: 760, std: 260, hs: 11, he: 22, types: 'instant_transfer', dev: 'DEV-PT-05', region: 'US-West', flagged: 0, reason: null, age: 41 },
    { id: 'ACC-2006', holder: 'Pass-Through 06', segment: 'Digital Checking', mean: 810, std: 290, hs: 11, he: 22, types: 'instant_transfer', dev: 'DEV-PT-06', region: 'US-West', flagged: 0, reason: null, age: 22 },
    { id: 'ACC-2007', holder: 'Aggregation Hub 07', segment: 'Digital Checking', mean: 1500, std: 620, hs: 12, he: 23, types: 'instant_transfer,wire', dev: 'DEV-AH-07', region: 'US-East', flagged: 0, reason: null, age: 18 },
    { id: 'ACC-2008', holder: 'Intermediary Node 08', segment: 'Digital Checking', mean: 2100, std: 800, hs: 12, he: 23, types: 'wire,instant_transfer', dev: 'DEV-IN-08', region: 'US-East', flagged: 0, reason: null, age: 16 },
    { id: 'ACC-2009', holder: 'Intermediary Node 09', segment: 'Digital Checking', mean: 1800, std: 740, hs: 12, he: 23, types: 'wire,instant_transfer', dev: 'DEV-IN-09', region: 'EU-West', flagged: 0, reason: null, age: 15 },
    { id: 'ACC-2010', holder: 'Terminal Collector 10', segment: 'Cross-Border Settlement', mean: 4200, std: 1500, hs: 0, he: 23, types: 'wire', dev: 'DEV-TC-10', region: 'APAC-SG', flagged: 1, reason: 'Synthetic indicator: terminal aggregation across rapid forwarding hops', age: 21 },
  ];

  const insertAcc = db.prepare(`
    INSERT INTO accounts (
      id, holder_name, segment, mean_amount, std_amount, usual_hour_start, usual_hour_end,
      usual_types, known_devices, home_region, flagged_indicator, indicator_reason, account_age_days, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const createdIso = new Date(baseTime - 30 * 86400_000).toISOString();
  for (const a of accountsData) {
    insertAcc.run(
      a.id,
      a.holder,
      a.segment,
      a.mean,
      a.std,
      a.hs,
      a.he,
      a.types,
      a.dev,
      a.region,
      a.flagged,
      a.reason,
      a.age,
      createdIso
    );
  }

  // Threat Indicators (CFTI)
  const indicatorsData = [
    {
      id: 'TI-901',
      type: 'account',
      val: 'ACC-2001',
      pattern: 'Coordinated upstream distribution hub',
      conf: 0.88,
      age: 4,
      src: 'AMND + Analyst Review',
      desc: 'Synthetic account exhibited multi-branch distribution into newly opened intermediary profiles.',
    },
    {
      id: 'TI-902',
      type: 'account',
      val: 'ACC-2010',
      pattern: 'Cross-border rapid settlement endpoint',
      conf: 0.92,
      age: 3,
      src: 'CFTI + PPFIC',
      desc: 'Synthetic terminal account correlated with rapid multi-hop forwarding across simulated institutions.',
    },
    {
      id: 'TI-903',
      type: 'account',
      val: 'ACC-2007',
      pattern: 'High fan-in pass-through intermediary',
      conf: 0.81,
      age: 2,
      src: 'AMND Detector',
      desc: 'Account receives funds from multiple sources and forwards within 35 minutes.',
    },
    {
      id: 'TI-904',
      type: 'pattern',
      val: 'rapid_beneficiary_wire',
      pattern: 'Rapid new-beneficiary transfer (<60s session)',
      conf: 0.74,
      age: 6,
      src: 'CFTI Behavioural Feed',
      desc: 'Observed pattern where new beneficiaries are added and funded within 60 seconds.',
    },
    {
      id: 'TI-905',
      type: 'pattern',
      val: 'structuring_threshold',
      pattern: 'Threshold-adjacent transfer clustering',
      conf: 0.69,
      age: 9,
      src: 'STA Pattern Monitor',
      desc: 'Amounts positioned within 6% below standard reporting limits.',
    },
  ];

  const insertTI = db.prepare(`
    INSERT INTO threat_indicators (
      id, indicator_type, indicator_value, pattern_name, confidence, age_days, source_module, description, active, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
  `);
  for (const ti of indicatorsData) {
    insertTI.run(ti.id, ti.type, ti.val, ti.pattern, ti.conf, ti.age, ti.src, ti.desc, createdIso);
  }

  // PPFIC Cross-Bank Pseudonymized Records (Banks A, B, C)
  const ppficSeed = [
    { bank: 'Bank A', ref: 'ACC-2007', ind: 'High fan-in velocity (synthetic indicator)', sev: 'high', conf: 0.82, offsetHr: 28 },
    { bank: 'Bank B', ref: 'ACC-2007', ind: 'Rapid pass-through timing (<45m)', sev: 'high', conf: 0.79, offsetHr: 19 },
    { bank: 'Bank A', ref: 'ACC-2010', ind: 'Terminal aggregation endpoint', sev: 'high', conf: 0.91, offsetHr: 24 },
    { bank: 'Bank B', ref: 'ACC-2010', ind: 'Off-hours wire concentration', sev: 'medium', conf: 0.76, offsetHr: 16 },
    { bank: 'Bank C', ref: 'ACC-2010', ind: 'Repeated new-sender inflows', sev: 'high', conf: 0.85, offsetHr: 12 },
    { bank: 'Bank B', ref: 'ACC-2001', ind: 'Coordinated split disbursements', sev: 'high', conf: 0.86, offsetHr: 32 },
    { bank: 'Bank C', ref: 'ACC-2008', ind: 'Intermediary forwarding relay', sev: 'medium', conf: 0.72, offsetHr: 14 },
    { bank: 'Bank A', ref: 'ACC-1014', ind: 'Newly opened profile with sudden inflow', sev: 'low', conf: 0.58, offsetHr: 8 },
  ] as const;

  const insertPpfic = db.prepare(`
    INSERT INTO ppfic_bank_records (
      id, bank_id, raw_synthetic_ref, pseudonym_hash, permitted_indicator, severity, confidence, observed_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  ppficSeed.forEach((p, idx) => {
    insertPpfic.run(
      `PPF-${100 + idx}`,
      p.bank,
      p.ref,
      hashAccountRef(p.ref),
      p.ind,
      p.sev,
      p.conf,
      new Date(baseTime - p.offsetHr * 3600_000).toISOString()
    );
  });

  // Seed 58 synthetic transactions (42 normal + 16 suspicious network/anomalous edges)
  const txSpecs: Array<{
    senderId: string;
    receiverId: string;
    amount: number;
    txType: 'ach' | 'p2p' | 'wire' | 'instant_transfer' | 'card_not_present';
    minutesOffset: number;
    deviceFamiliarity: 'known' | 'recent' | 'new';
    newBeneficiary: boolean;
    ipGeoMismatch: boolean;
    failedLogins: number;
    sessionAnomaly: boolean;
    sessionSpeedSec: number;
    loginHour: number;
    suspiciousLink: boolean;
  }> = [];

  // 42 normal baseline transactions among ACC-1001..ACC-1012
  const normalIds = ['ACC-1001', 'ACC-1002', 'ACC-1003', 'ACC-1004', 'ACC-1005', 'ACC-1006', 'ACC-1007', 'ACC-1008', 'ACC-1009', 'ACC-1010', 'ACC-1011', 'ACC-1012'];
  const normalPairs: Array<[string, string, number, 'ach' | 'p2p' | 'wire']> = [
    ['ACC-1001', 'ACC-1002', 245, 'p2p'],
    ['ACC-1002', 'ACC-1001', 190, 'p2p'],
    ['ACC-1001', 'ACC-1010', 165, 'ach'],
    ['ACC-1003', 'ACC-1004', 2850, 'wire'],
    ['ACC-1003', 'ACC-1004', 3100, 'ach'],
    ['ACC-1005', 'ACC-1007', 580, 'ach'],
    ['ACC-1006', 'ACC-1009', 340, 'p2p'],
    ['ACC-1007', 'ACC-1010', 1650, 'ach'],
    ['ACC-1008', 'ACC-1001', 210, 'p2p'],
    ['ACC-1009', 'ACC-1006', 390, 'ach'],
    ['ACC-1011', 'ACC-1012', 315, 'p2p'],
    ['ACC-1012', 'ACC-1007', 690, 'ach'],
    ['ACC-1006', 'ACC-1010', 420, 'ach'],
    ['ACC-1005', 'ACC-1012', 520, 'p2p'],
  ];

  for (let i = 0; i < 42; i++) {
    const pair = normalPairs[i % normalPairs.length];
    const jitter = 0.85 + rng() * 0.32;
    const amt = Math.round(pair[2] * jitter);
    const hr = 9 + Math.floor(rng() * 10);
    const minOffset = -4200 + i * 95 + Math.floor(rng() * 20);
    txSpecs.push({
      senderId: pair[0],
      receiverId: pair[1],
      amount: amt,
      txType: pair[3],
      minutesOffset: minOffset,
      deviceFamiliarity: i === 17 ? 'new' : 'known', // one legitimate new-device example
      newBeneficiary: false,
      ipGeoMismatch: false,
      failedLogins: 0,
      sessionAnomaly: false,
      sessionSpeedSec: 160 + Math.floor(rng() * 180),
      loginHour: hr,
      suspiciousLink: false,
    });
  }

  // Ensure ACC-1005 & ACC-1006 have some moderate activity
  // Suspicious Network Cluster 1 (16 transactions creating fan-in, common source, rapid forwarding, multi-hop chains)
  const suspiciousNetworkTxs: typeof txSpecs = [
    // Common source ACC-2001 funds 3 pass-through accounts within 20 mins
    { senderId: 'ACC-2001', receiverId: 'ACC-2002', amount: 2400, txType: 'instant_transfer', minutesOffset: -360, deviceFamiliarity: 'new', newBeneficiary: true, ipGeoMismatch: true, failedLogins: 1, sessionAnomaly: false, sessionSpeedSec: 42, loginHour: 3, suspiciousLink: true },
    { senderId: 'ACC-2001', receiverId: 'ACC-2003', amount: 2350, txType: 'instant_transfer', minutesOffset: -352, deviceFamiliarity: 'new', newBeneficiary: true, ipGeoMismatch: true, failedLogins: 1, sessionAnomaly: false, sessionSpeedSec: 38, loginHour: 3, suspiciousLink: true },
    { senderId: 'ACC-2001', receiverId: 'ACC-2004', amount: 2450, txType: 'instant_transfer', minutesOffset: -344, deviceFamiliarity: 'new', newBeneficiary: true, ipGeoMismatch: true, failedLogins: 2, sessionAnomaly: true, sessionSpeedSec: 29, loginHour: 3, suspiciousLink: true },

    // Fan-in into ACC-2007 from 5 distinct senders
    { senderId: 'ACC-2002', receiverId: 'ACC-2007', amount: 2280, txType: 'instant_transfer', minutesOffset: -320, deviceFamiliarity: 'recent', newBeneficiary: true, ipGeoMismatch: false, failedLogins: 0, sessionAnomaly: false, sessionSpeedSec: 44, loginHour: 14, suspiciousLink: true },
    { senderId: 'ACC-2003', receiverId: 'ACC-2007', amount: 2210, txType: 'instant_transfer', minutesOffset: -312, deviceFamiliarity: 'recent', newBeneficiary: true, ipGeoMismatch: false, failedLogins: 0, sessionAnomaly: false, sessionSpeedSec: 39, loginHour: 14, suspiciousLink: true },
    { senderId: 'ACC-2004', receiverId: 'ACC-2007', amount: 2320, txType: 'instant_transfer', minutesOffset: -305, deviceFamiliarity: 'new', newBeneficiary: true, ipGeoMismatch: true, failedLogins: 1, sessionAnomaly: false, sessionSpeedSec: 35, loginHour: 15, suspiciousLink: true },
    { senderId: 'ACC-2005', receiverId: 'ACC-2007', amount: 1850, txType: 'instant_transfer', minutesOffset: -298, deviceFamiliarity: 'recent', newBeneficiary: true, ipGeoMismatch: false, failedLogins: 0, sessionAnomaly: false, sessionSpeedSec: 50, loginHour: 15, suspiciousLink: true },
    { senderId: 'ACC-2006', receiverId: 'ACC-2007', amount: 1920, txType: 'instant_transfer', minutesOffset: -290, deviceFamiliarity: 'new', newBeneficiary: true, ipGeoMismatch: false, failedLogins: 0, sessionAnomaly: false, sessionSpeedSec: 41, loginHour: 15, suspiciousLink: true },

    // Rapid forwarding out of ACC-2007 into ACC-2008 & ACC-2009 (18-26 min delta!)
    { senderId: 'ACC-2007', receiverId: 'ACC-2008', amount: 4780, txType: 'wire', minutesOffset: -278, deviceFamiliarity: 'new', newBeneficiary: true, ipGeoMismatch: true, failedLogins: 1, sessionAnomaly: true, sessionSpeedSec: 27, loginHour: 16, suspiciousLink: true },
    { senderId: 'ACC-2007', receiverId: 'ACC-2009', amount: 4650, txType: 'wire', minutesOffset: -268, deviceFamiliarity: 'new', newBeneficiary: true, ipGeoMismatch: true, failedLogins: 0, sessionAnomaly: true, sessionSpeedSec: 31, loginHour: 16, suspiciousLink: true },

    // Multi-hop forwarding into terminal collector ACC-2010 (22 min delta!)
    { senderId: 'ACC-2008', receiverId: 'ACC-2010', amount: 4590, txType: 'wire', minutesOffset: -254, deviceFamiliarity: 'new', newBeneficiary: true, ipGeoMismatch: true, failedLogins: 2, sessionAnomaly: true, sessionSpeedSec: 24, loginHour: 16, suspiciousLink: true },
    { senderId: 'ACC-2009', receiverId: 'ACC-2010', amount: 4480, txType: 'wire', minutesOffset: -242, deviceFamiliarity: 'new', newBeneficiary: true, ipGeoMismatch: true, failedLogins: 1, sessionAnomaly: false, sessionSpeedSec: 33, loginHour: 16, suspiciousLink: true },

    // Dense cluster cross-links & anomalous retail trigger
    { senderId: 'ACC-2008', receiverId: 'ACC-2002', amount: 950, txType: 'instant_transfer', minutesOffset: -210, deviceFamiliarity: 'recent', newBeneficiary: false, ipGeoMismatch: false, failedLogins: 0, sessionAnomaly: false, sessionSpeedSec: 75, loginHour: 17, suspiciousLink: true },
    { senderId: 'ACC-2009', receiverId: 'ACC-2003', amount: 920, txType: 'instant_transfer', minutesOffset: -195, deviceFamiliarity: 'recent', newBeneficiary: false, ipGeoMismatch: false, failedLogins: 0, sessionAnomaly: false, sessionSpeedSec: 82, loginHour: 17, suspiciousLink: true },
    { senderId: 'ACC-1008', receiverId: 'ACC-2007', amount: 2890, txType: 'instant_transfer', minutesOffset: -150, deviceFamiliarity: 'new', newBeneficiary: true, ipGeoMismatch: true, failedLogins: 2, sessionAnomaly: true, sessionSpeedSec: 28, loginHour: 2, suspiciousLink: true },
    { senderId: 'ACC-1011', receiverId: 'ACC-1014', amount: 2940, txType: 'instant_transfer', minutesOffset: -110, deviceFamiliarity: 'new', newBeneficiary: true, ipGeoMismatch: true, failedLogins: 1, sessionAnomaly: false, sessionSpeedSec: 40, loginHour: 3, suspiciousLink: true },
  ];

  txSpecs.push(...suspiciousNetworkTxs);

  const insertTx = db.prepare(`
    INSERT INTO transactions (
      id, sender_id, receiver_id, amount, tx_type, timestamp,
      device_familiarity, new_beneficiary, ip_geo_mismatch, failed_logins,
      session_anomaly, session_speed_sec, login_hour,
      overall_score, classification, is_suspicious_link, assessment_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertLogin = db.prepare(`
    INSERT INTO login_events (
      id, account_id, timestamp, device_id, device_familiarity, region,
      ip_geo_mismatch, failed_attempts, login_hour, session_anomaly, identity_score, recommended_step
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const accRegionMap = new Map(accountsData.map((a) => [a.id, a]));

  txSpecs.forEach((spec, index) => {
    const txId = `TX-${1001 + index}`;
    const ts = new Date(baseTime + spec.minutesOffset * 60_000).toISOString();

    // Evaluate deterministically without persisting a separate simulator assessment row, then insert into transactions
    const evalRes = evaluateTransactionAssessment(
      db,
      {
        senderId: spec.senderId,
        receiverId: spec.receiverId,
        amount: spec.amount,
        txType: spec.txType,
        deviceFamiliarity: spec.deviceFamiliarity,
        newBeneficiary: spec.newBeneficiary,
        loginHour: spec.loginHour,
        ipGeoMismatch: spec.ipGeoMismatch,
        failedLogins: spec.failedLogins,
        sessionAnomaly: spec.sessionAnomaly,
        sessionSpeedSec: spec.sessionSpeedSec,
        timestamp: ts,
      },
      { persist: false }
    );

    insertTx.run(
      txId,
      spec.senderId,
      spec.receiverId,
      spec.amount,
      spec.txType,
      ts,
      spec.deviceFamiliarity,
      spec.newBeneficiary ? 1 : 0,
      spec.ipGeoMismatch ? 1 : 0,
      spec.failedLogins,
      spec.sessionAnomaly ? 1 : 0,
      spec.sessionSpeedSec,
      spec.loginHour,
      evalRes.overallScore,
      evalRes.classification,
      spec.suspiciousLink || evalRes.classification === 'HIGH' ? 1 : 0,
      JSON.stringify(evalRes)
    );

    if (index % 2 === 0 || spec.suspiciousLink) {
      const accMeta = accRegionMap.get(spec.senderId);
      const region = spec.ipGeoMismatch ? 'Foreign-Relay' : accMeta?.region || 'US-East';
      const devId = spec.deviceFamiliarity === 'known' ? accMeta?.dev || 'DEV-KNOWN' : `DEV-NEW-${100 + index}`;
      insertLogin.run(
        `LGN-${2001 + index}`,
        spec.senderId,
        ts,
        devId,
        spec.deviceFamiliarity,
        region,
        spec.ipGeoMismatch ? 1 : 0,
        spec.failedLogins,
        spec.loginHour,
        spec.sessionAnomaly ? 1 : 0,
        evalRes.componentScores.identity,
        evalRes.moduleDetails.iip.recommendedVerification
      );
    }
  });

  // Preload 4 realistic Investigation Cases linked to real transactions/accounts
  const casesData = [
    {
      id: 'CASE-401',
      title: 'High fan-in & rapid pass-through cluster around ACC-2007',
      status: 'Under Investigation',
      priority: 'High',
      accountId: 'ACC-2007',
      txId: 'TX-1051',
      score: 79.4,
      conf: 89,
      assignedTo: 'Elena Vance (Analyst)',
      summary: 'Five distinct upstream accounts funded ACC-2007 within 30 minutes, followed by rapid wire forwarding to ACC-2008 and ACC-2009. Cross-bank pseudonymized indicators corroborate activity.',
    },
    {
      id: 'CASE-402',
      title: 'Multi-hop terminal collector ACC-2010 cross-bank match',
      status: 'Escalated for Review',
      priority: 'High',
      accountId: 'ACC-2010',
      txId: 'TX-1053',
      score: 82.1,
      conf: 92,
      assignedTo: 'Marcus Chen (Supervisor)',
      summary: 'Terminal endpoint received multi-hop relays from ACC-2008 and ACC-2009 and matched pseudonymized indicators across Banks A, B, and C.',
    },
    {
      id: 'CASE-403',
      title: 'Off-hours session + threshold-adjacent transfer to ACC-1014',
      status: 'Requires Verification',
      priority: 'Medium',
      accountId: 'ACC-1011',
      txId: 'TX-1058',
      score: 52.8,
      conf: 64,
      assignedTo: 'Elena Vance (Analyst)',
      summary: 'Transfer of $2,940 initiated at 03:00 UTC from unrecognized device to newly opened recipient. Out-of-band verification queued.',
    },
    {
      id: 'CASE-404',
      title: 'New-device retail transfer verification (ACC-1003)',
      status: 'Closed - No Suspicious Activity',
      priority: 'Low',
      accountId: 'ACC-1003',
      txId: 'TX-1018',
      score: 18.4,
      conf: 15,
      assignedTo: 'Elena Vance (Analyst)',
      summary: 'Confirmed legitimate device upgrade by private wealth client transferring to known commercial escrow beneficiary.',
    },
  ];

  const insertCase = db.prepare(`
    INSERT INTO cases (
      id, title, status, priority, account_id, transaction_id, assessment_id,
      overall_score, confidence, assigned_to, summary, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?)
  `);
  const insertNote = db.prepare(`
    INSERT INTO case_notes (id, case_id, author, author_role, note_text, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  const insertEvidence = db.prepare(`
    INSERT INTO case_evidence (id, case_id, evidence_type, reference_id, summary, added_by, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);

  casesData.forEach((c, idx) => {
    const ts = new Date(baseTime - (180 - idx * 35) * 60_000).toISOString();
    insertCase.run(
      c.id,
      c.title,
      c.status,
      c.priority,
      c.accountId,
      c.txId,
      c.score,
      c.conf,
      c.assignedTo,
      c.summary,
      ts,
      ts
    );
    insertNote.run(
      `NOTE-${500 + idx}`,
      c.id,
      'Elena Vance',
      'analyst',
      'Initial triage completed. Verified upstream graph hops and session telemetry.',
      ts
    );
    insertEvidence.run(
      `EVD-${600 + idx}`,
      c.id,
      'Graph Snapshot',
      c.txId,
      `Captured AMND subgraph & IIP session record for ${c.accountId}.`,
      'Elena Vance',
      ts
    );
  });

  // Seed analyst feedback & human-in-the-loop model updates
  db.prepare(`
    INSERT INTO analyst_feedback (
      id, case_id, assessment_id, account_id, verdict, rationale,
      submitted_by, validated_by_analyst, approved_by_supervisor, status, created_at, updated_at
    ) VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    'FB-101',
    'CASE-401',
    'ACC-2007',
    'confirmed_suspicious',
    'Confirmed coordinated rapid pass-through indicators across 5 upstream accounts.',
    'analyst',
    'analyst',
    'supervisor',
    'supervisor_approved',
    createdIso,
    createdIso
  );

  db.prepare(`
    INSERT INTO analyst_feedback (
      id, case_id, assessment_id, account_id, verdict, rationale,
      submitted_by, validated_by_analyst, approved_by_supervisor, status, created_at, updated_at
    ) VALUES (?, ?, NULL, ?, ?, ?, ?, ?, NULL, ?, ?, ?)
  `).run(
    'FB-102',
    'CASE-404',
    'ACC-1003',
    'false_positive',
    'Device upgrade by verified wealth client should remain below HIGH threshold when network is clean.',
    'analyst',
    'analyst',
    'analyst_validated',
    createdIso,
    createdIso
  );

  db.prepare(`
    INSERT INTO model_updates (
      id, version_label, change_summary, feedback_count, proposed_by,
      analyst_validated_by, analyst_validated_at, supervisor_approved_by, supervisor_approved_at,
      status, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    'MOD-2026-01',
    'Calibration v1.2 (Synthetic)',
    'Calibrate new-device + known-beneficiary interaction penalty to reduce false positives on wealth transfers.',
    2,
    'analyst',
    'analyst',
    createdIso,
    null,
    null,
    'analyst_validated',
    createdIso
  );

  logAudit(
    db,
    actor,
    actorRole,
    isReset ? 'RESET_DEMO_DATA' : 'SEED_INITIAL_DATA',
    'system',
    'finomal-demo',
    isReset
      ? 'Demo dataset restored to initial deterministic synthetic baseline (23 accounts, 58 transactions).'
      : 'Initial deterministic synthetic baseline seeded (23 accounts, 58 transactions).'
  );
}
