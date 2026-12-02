import type { DatabaseSync } from 'node:sqlite';

export interface GraphEdge {
  id: string;
  senderId: string;
  receiverId: string;
  amount: number;
  txType: string;
  timestamp: string;
  overallScore: number;
  isSuspiciousLink: boolean;
}

export interface RapidForwardingEvent {
  inboundTxId: string;
  outboundTxId: string;
  fromAccount: string;
  toAccount: string;
  inboundAmount: number;
  outboundAmount: number;
  minutesDelta: number;
  retentionRatio: number;
}

export interface AccountNetworkAnalysis {
  accountId: string;
  holderName: string;
  segment: string;
  inDegree: number;
  outDegree: number;
  uniqueSenders: number;
  uniqueReceivers: number;
  totalInboundAmount: number;
  totalOutboundAmount: number;
  fanInScore: number;
  commonSourceCount: number;
  rapidForwardingEvents: RapidForwardingEvent[];
  chainDepth: number;
  proximityToFlagged: number | null;
  clusterDensity: number;
  networkScore: number;
  investigationConfidence: number;
  suspiciousIndicators: string[];
  reasonsForInvestigation: string[];
  connectedAccounts: Array<{
    accountId: string;
    holderName: string;
    direction: 'inbound' | 'outbound';
    amount: number;
    txCount: number;
    latestTimestamp: string;
    isSuspiciousLink: boolean;
  }>;
}

export interface GraphNodeSummary {
  id: string;
  holderName: string;
  segment: string;
  flaggedIndicator: boolean;
  inDegree: number;
  outDegree: number;
  networkScore: number;
  investigationConfidence: number;
  riskTier: 'LOW' | 'MEDIUM' | 'HIGH';
  suspiciousIndicators: string[];
  reasonsForInvestigation: string[];
  totalVolume: number;
}

export interface FullNetworkGraph {
  nodes: GraphNodeSummary[];
  edges: GraphEdge[];
  suspiciousRelationshipCount: number;
}

interface RawAccount {
  id: string;
  holder_name: string;
  segment: string;
  flagged_indicator: number;
  indicator_reason: string | null;
}

interface RawTx {
  id: string;
  sender_id: string;
  receiver_id: string;
  amount: number;
  tx_type: string;
  timestamp: string;
  overall_score: number;
  is_suspicious_link: number;
}

function loadGraphData(db: DatabaseSync) {
  const accounts = db
    .prepare('SELECT id, holder_name, segment, flagged_indicator, indicator_reason FROM accounts')
    .all() as unknown as RawAccount[];
  const txs = db
    .prepare(
      'SELECT id, sender_id, receiver_id, amount, tx_type, timestamp, overall_score, is_suspicious_link FROM transactions ORDER BY timestamp ASC'
    )
    .all() as unknown as RawTx[];

  const accountMap = new Map<string, RawAccount>();
  const outEdges = new Map<string, RawTx[]>();
  const inEdges = new Map<string, RawTx[]>();
  const undirectedNeighbors = new Map<string, Set<string>>();

  for (const acc of accounts) {
    accountMap.set(acc.id, acc);
    outEdges.set(acc.id, []);
    inEdges.set(acc.id, []);
    undirectedNeighbors.set(acc.id, new Set());
  }

  for (const tx of txs) {
    outEdges.get(tx.sender_id)?.push(tx);
    inEdges.get(tx.receiver_id)?.push(tx);
    undirectedNeighbors.get(tx.sender_id)?.add(tx.receiver_id);
    undirectedNeighbors.get(tx.receiver_id)?.add(tx.sender_id);
  }

  return { accounts, txs, accountMap, outEdges, inEdges, undirectedNeighbors };
}

function computeProximityToFlagged(
  startId: string,
  accountMap: Map<string, RawAccount>,
  undirectedNeighbors: Map<string, Set<string>>
): number | null {
  const startAcc = accountMap.get(startId);
  if (!startAcc) return null;
  if (startAcc.flagged_indicator === 1) return 0;

  const visited = new Set<string>([startId]);
  const queue: Array<{ id: string; dist: number }> = [{ id: startId, dist: 0 }];

  while (queue.length > 0) {
    const current = queue.shift()!;
    if (current.dist >= 4) continue;
    const neighbors = undirectedNeighbors.get(current.id);
    if (!neighbors) continue;
    for (const nextId of neighbors) {
      if (visited.has(nextId)) continue;
      visited.add(nextId);
      const nextAcc = accountMap.get(nextId);
      if (nextAcc && nextAcc.flagged_indicator === 1) {
        return current.dist + 1;
      }
      queue.push({ id: nextId, dist: current.dist + 1 });
    }
  }

  return null;
}

function computeChainDepth(
  targetId: string,
  inEdges: Map<string, RawTx[]>,
  outEdges: Map<string, RawTx[]>
): number {
  // Upstream max depth (up to 4 hops) + downstream max depth (up to 4 hops)
  const maxUpstream = (nodeId: string, depth: number, visited: Set<string>): number => {
    if (depth >= 4) return depth;
    const incoming = inEdges.get(nodeId) || [];
    let best = depth;
    for (const tx of incoming) {
      if (!visited.has(tx.sender_id)) {
        const nextVisited = new Set(visited);
        nextVisited.add(tx.sender_id);
        best = Math.max(best, maxUpstream(tx.sender_id, depth + 1, nextVisited));
      }
    }
    return best;
  };

  const maxDownstream = (nodeId: string, depth: number, visited: Set<string>): number => {
    if (depth >= 4) return depth;
    const outgoing = outEdges.get(nodeId) || [];
    let best = depth;
    for (const tx of outgoing) {
      if (!visited.has(tx.receiver_id)) {
        const nextVisited = new Set(visited);
        nextVisited.add(tx.receiver_id);
        best = Math.max(best, maxDownstream(tx.receiver_id, depth + 1, nextVisited));
      }
    }
    return best;
  };

  const up = maxUpstream(targetId, 0, new Set([targetId]));
  const down = maxDownstream(targetId, 0, new Set([targetId]));
  if (up === 0 && down === 0) return 0;
  // An intermediary sits inside a chain when both up >= 1 and down >= 1
  if (up >= 1 && down >= 1) return Math.min(5, up + down);
  return Math.max(up, down);
}

function computeAccountAnalysisInternal(
  accountId: string,
  data: ReturnType<typeof loadGraphData>,
  prospectiveEdge?: { senderId: string; receiverId: string; amount: number; timestamp: string }
): AccountNetworkAnalysis {
  const { accountMap, inEdges, outEdges, undirectedNeighbors, txs } = data;
  const acc = accountMap.get(accountId) || {
    id: accountId,
    holder_name: accountId,
    segment: 'Synthetic Account',
    flagged_indicator: 0,
    indicator_reason: null,
  };

  const incoming = [...(inEdges.get(accountId) || [])];
  const outgoing = [...(outEdges.get(accountId) || [])];

  if (prospectiveEdge) {
    if (prospectiveEdge.receiverId === accountId) {
      incoming.push({
        id: 'PROSPECTIVE-IN',
        sender_id: prospectiveEdge.senderId,
        receiver_id: prospectiveEdge.receiverId,
        amount: prospectiveEdge.amount,
        tx_type: 'prospective',
        timestamp: prospectiveEdge.timestamp,
        overall_score: 0,
        is_suspicious_link: 0,
      });
    }
    if (prospectiveEdge.senderId === accountId) {
      outgoing.push({
        id: 'PROSPECTIVE-OUT',
        sender_id: prospectiveEdge.senderId,
        receiver_id: prospectiveEdge.receiverId,
        amount: prospectiveEdge.amount,
        tx_type: 'prospective',
        timestamp: prospectiveEdge.timestamp,
        overall_score: 0,
        is_suspicious_link: 0,
      });
    }
  }

  const uniqueSendersSet = new Set(incoming.map((t) => t.sender_id));
  const uniqueReceiversSet = new Set(outgoing.map((t) => t.receiver_id));
  const totalInboundAmount = incoming.reduce((s, t) => s + t.amount, 0);
  const totalOutboundAmount = outgoing.reduce((s, t) => s + t.amount, 0);

  // 1. Fan-in & common-source detection
  let commonSourceCount = 0;
  const senderUpstreamMap = new Map<string, Set<string>>();
  for (const senderId of uniqueSendersSet) {
    const upSenders = new Set((inEdges.get(senderId) || []).map((t) => t.sender_id));
    senderUpstreamMap.set(senderId, upSenders);
  }
  const upstreamCounts = new Map<string, number>();
  for (const upSet of senderUpstreamMap.values()) {
    for (const up of upSet) {
      upstreamCounts.set(up, (upstreamCounts.get(up) || 0) + 1);
    }
  }
  for (const cnt of upstreamCounts.values()) {
    if (cnt >= 2) commonSourceCount += 1;
  }

  let fanInScore = 0;
  if (uniqueSendersSet.size >= 5) fanInScore = 24;
  else if (uniqueSendersSet.size >= 3) fanInScore = 14;
  else if (uniqueSendersSet.size >= 2 && commonSourceCount >= 1) fanInScore = 16;
  if (commonSourceCount >= 1) fanInScore = Math.min(28, fanInScore + 8);

  // 2. Rapid forwarding detection (in-to-out within <= 120 minutes with >= 55% value retention)
  const rapidForwardingEvents: RapidForwardingEvent[] = [];
  for (const inTx of incoming) {
    const inMs = new Date(inTx.timestamp).getTime();
    for (const outTx of outgoing) {
      const outMs = new Date(outTx.timestamp).getTime();
      const deltaMin = (outMs - inMs) / 60000;
      if (deltaMin >= 0 && deltaMin <= 180) {
        const retention = outTx.amount / Math.max(inTx.amount, 1);
        if (retention >= 0.5 && retention <= 2.6) {
          rapidForwardingEvents.push({
            inboundTxId: inTx.id,
            outboundTxId: outTx.id,
            fromAccount: inTx.sender_id,
            toAccount: outTx.receiver_id,
            inboundAmount: inTx.amount,
            outboundAmount: outTx.amount,
            minutesDelta: Math.round(deltaMin),
            retentionRatio: Number(retention.toFixed(2)),
          });
        }
      }
    }
  }

  let rapidForwardScore = 0;
  if (rapidForwardingEvents.length >= 2) rapidForwardScore = 28;
  else if (rapidForwardingEvents.length === 1) rapidForwardScore = 18;

  // 3. Chain depth through intermediaries
  const chainDepth = computeChainDepth(accountId, inEdges, outEdges);
  let chainScore = 0;
  if (chainDepth >= 4 && incoming.length > 0 && outgoing.length > 0) chainScore = 22;
  else if (chainDepth >= 3 && incoming.length > 0 && outgoing.length > 0) chainScore = 15;
  else if (chainDepth >= 2 && incoming.length > 0 && outgoing.length > 0) chainScore = 8;

  // 4. Proximity to flagged accounts
  const proximityToFlagged = computeProximityToFlagged(accountId, accountMap, undirectedNeighbors);
  let proximityScore = 0;
  if (proximityToFlagged === 0) proximityScore = 26;
  else if (proximityToFlagged === 1) proximityScore = 18;
  else if (proximityToFlagged === 2) proximityScore = 9;

  // 5. Cluster density in 1-hop ego network
  const egoSet = new Set<string>([accountId, ...uniqueSendersSet, ...uniqueReceiversSet]);
  let clusterDensity = 0;
  if (egoSet.size >= 3) {
    let internalEdgePairs = new Set<string>();
    for (const tx of txs) {
      if (egoSet.has(tx.sender_id) && egoSet.has(tx.receiver_id)) {
        internalEdgePairs.add(`${tx.sender_id}->${tx.receiver_id}`);
      }
    }
    const maxDirectedEdges = egoSet.size * (egoSet.size - 1);
    clusterDensity = Number((internalEdgePairs.size / maxDirectedEdges).toFixed(3));
  }
  const densityScore = clusterDensity >= 0.3 ? 12 : clusterDensity >= 0.2 ? 6 : 0;

  const networkScore = Math.min(
    100,
    Math.round(fanInScore + rapidForwardScore + chainScore + proximityScore + densityScore)
  );

  const suspiciousIndicators: string[] = [];
  const reasonsForInvestigation: string[] = [];

  if (uniqueSendersSet.size >= 3) {
    suspiciousIndicators.push(`Elevated fan-in (${uniqueSendersSet.size} distinct senders)`);
    reasonsForInvestigation.push(
      `Account received transfers from ${uniqueSendersSet.size} distinct synthetic senders within the observation window.`
    );
  }
  if (commonSourceCount >= 1) {
    suspiciousIndicators.push(`Shared upstream source pattern (${commonSourceCount} common origin)`);
    reasonsForInvestigation.push(
      `Multiple inbound senders trace back to a shared upstream funding account.`
    );
  }
  if (rapidForwardingEvents.length > 0) {
    const fastest = Math.min(...rapidForwardingEvents.map((e) => e.minutesDelta));
    suspiciousIndicators.push(`Rapid inbound-to-outbound forwarding (${fastest} min delta)`);
    reasonsForInvestigation.push(
      `Observed ${rapidForwardingEvents.length} in-to-out forwarding sequence(s) within ${fastest} minutes with high volume pass-through.`
    );
  }
  if (chainDepth >= 3 && incoming.length > 0 && outgoing.length > 0) {
    suspiciousIndicators.push(`Multi-hop intermediary chain (depth ${chainDepth})`);
    reasonsForInvestigation.push(
      `Account sits along a ${chainDepth}-hop directed transfer chain passing funds through intermediaries.`
    );
  }
  if (proximityToFlagged !== null && proximityToFlagged <= 2) {
    suspiciousIndicators.push(
      proximityToFlagged === 0
        ? 'Account carries maintained suspicious indicator flag'
        : `Close graph proximity (${proximityToFlagged} hop${proximityToFlagged > 1 ? 's' : ''}) to flagged account`
    );
    reasonsForInvestigation.push(
      proximityToFlagged === 0
        ? acc.indicator_reason || 'Account matches a maintained suspicious-indicator record.'
        : `Account is ${proximityToFlagged} hop(s) away from an account with active suspicious indicators.`
    );
  }
  if (clusterDensity >= 0.28) {
    suspiciousIndicators.push(`Dense local transfer cluster (density ${clusterDensity})`);
    reasonsForInvestigation.push(
      `Local 1-hop neighborhood exhibits unusually dense interconnection (${(clusterDensity * 100).toFixed(0)}% of possible directed links).`
    );
  }

  // Investigation confidence reflects signal breadth + corroboration (0-98%), never claiming proof of fraud
  const indicatorCount = suspiciousIndicators.length;
  const investigationConfidence =
    indicatorCount === 0
      ? Math.min(22, Math.round(networkScore * 0.6))
      : Math.min(96, Math.round(32 + networkScore * 0.52 + indicatorCount * 6));

  // Build connected accounts aggregate list
  const connMap = new Map<
    string,
    {
      accountId: string;
      holderName: string;
      direction: 'inbound' | 'outbound';
      amount: number;
      txCount: number;
      latestTimestamp: string;
      isSuspiciousLink: boolean;
    }
  >();

  for (const tx of incoming) {
    const key = `in:${tx.sender_id}`;
    const existing = connMap.get(key);
    const senderName = accountMap.get(tx.sender_id)?.holder_name || tx.sender_id;
    if (!existing) {
      connMap.set(key, {
        accountId: tx.sender_id,
        holderName: senderName,
        direction: 'inbound',
        amount: tx.amount,
        txCount: 1,
        latestTimestamp: tx.timestamp,
        isSuspiciousLink: tx.is_suspicious_link === 1,
      });
    } else {
      existing.amount += tx.amount;
      existing.txCount += 1;
      if (tx.timestamp > existing.latestTimestamp) existing.latestTimestamp = tx.timestamp;
      if (tx.is_suspicious_link === 1) existing.isSuspiciousLink = true;
    }
  }

  for (const tx of outgoing) {
    const key = `out:${tx.receiver_id}`;
    const existing = connMap.get(key);
    const recvName = accountMap.get(tx.receiver_id)?.holder_name || tx.receiver_id;
    if (!existing) {
      connMap.set(key, {
        accountId: tx.receiver_id,
        holderName: recvName,
        direction: 'outbound',
        amount: tx.amount,
        txCount: 1,
        latestTimestamp: tx.timestamp,
        isSuspiciousLink: tx.is_suspicious_link === 1,
      });
    } else {
      existing.amount += tx.amount;
      existing.txCount += 1;
      if (tx.timestamp > existing.latestTimestamp) existing.latestTimestamp = tx.timestamp;
      if (tx.is_suspicious_link === 1) existing.isSuspiciousLink = true;
    }
  }

  return {
    accountId: acc.id,
    holderName: acc.holder_name,
    segment: acc.segment,
    inDegree: incoming.length,
    outDegree: outgoing.length,
    uniqueSenders: uniqueSendersSet.size,
    uniqueReceivers: uniqueReceiversSet.size,
    totalInboundAmount: Number(totalInboundAmount.toFixed(2)),
    totalOutboundAmount: Number(totalOutboundAmount.toFixed(2)),
    fanInScore,
    commonSourceCount,
    rapidForwardingEvents,
    chainDepth,
    proximityToFlagged,
    clusterDensity,
    networkScore,
    investigationConfidence,
    suspiciousIndicators,
    reasonsForInvestigation,
    connectedAccounts: Array.from(connMap.values()).sort((a, b) => b.amount - a.amount),
  };
}

export function analyzeAccountNetwork(
  db: DatabaseSync,
  accountId: string,
  prospectiveEdge?: { senderId: string; receiverId: string; amount: number; timestamp: string }
): AccountNetworkAnalysis {
  const data = loadGraphData(db);
  return computeAccountAnalysisInternal(accountId, data, prospectiveEdge);
}

export function buildFullNetworkGraph(db: DatabaseSync): FullNetworkGraph {
  const data = loadGraphData(db);
  const nodes: GraphNodeSummary[] = data.accounts.map((acc) => {
    const analysis = computeAccountAnalysisInternal(acc.id, data);
    const riskTier: 'LOW' | 'MEDIUM' | 'HIGH' =
      analysis.networkScore >= 60 ? 'HIGH' : analysis.networkScore >= 30 ? 'MEDIUM' : 'LOW';
    return {
      id: acc.id,
      holderName: acc.holder_name,
      segment: acc.segment,
      flaggedIndicator: acc.flagged_indicator === 1,
      inDegree: analysis.inDegree,
      outDegree: analysis.outDegree,
      networkScore: analysis.networkScore,
      investigationConfidence: analysis.investigationConfidence,
      riskTier,
      suspiciousIndicators: analysis.suspiciousIndicators,
      reasonsForInvestigation: analysis.reasonsForInvestigation,
      totalVolume: Number((analysis.totalInboundAmount + analysis.totalOutboundAmount).toFixed(2)),
    };
  });

  const edges: GraphEdge[] = data.txs.map((tx) => ({
    id: tx.id,
    senderId: tx.sender_id,
    receiverId: tx.receiver_id,
    amount: tx.amount,
    txType: tx.tx_type,
    timestamp: tx.timestamp,
    overallScore: tx.overall_score,
    isSuspiciousLink: tx.is_suspicious_link === 1,
  }));

  const suspiciousRelationshipCount = edges.filter((e) => e.isSuspiciousLink).length;

  return {
    nodes,
    edges,
    suspiciousRelationshipCount,
  };
}
