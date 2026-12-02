import React, { useEffect, useMemo, useState } from 'react';
import { ZoomIn, ZoomOut, ArrowUpRight, Search } from 'lucide-react';
import { apiRequest } from '../api';
import type { AccountNetworkAnalysis, GraphEdge, GraphNodeSummary, NavSection } from '../types';

interface NetworkExplorerViewProps {
  onSelectForDeepDive: (accountId: string) => void;
  onNavigate: (section: NavSection) => void;
}

interface PositionedNode extends GraphNodeSummary {
  x: number;
  y: number;
}

function layoutGraphNodes(nodes: GraphNodeSummary[]): Map<string, { x: number; y: number }> {
  const coords = new Map<string, { x: number; y: number }>();
  const normalNodes = nodes.filter((n) => n.networkScore < 30 && !n.id.includes('200') && !n.id.includes('201'));
  const clusterNodes = nodes.filter((n) => !normalNodes.includes(n));

  // Normal customer accounts arranged neatly on left/bottom arc
  normalNodes.forEach((n, idx) => {
    const col = idx % 3;
    const row = Math.floor(idx / 3);
    coords.set(n.id, {
      x: 110 + col * 125 + (row % 2 === 1 ? 35 : 0),
      y: 95 + row * 115,
    });
  });

  // Suspicious multi-hop / fan-in subgraph arranged cleanly left-to-right by structural role on right side
  const fixedOrder: Record<string, { x: number; y: number }> = {
    '2001': { x: 475, y: 120 },
    '2002': { x: 605, y: 80 },
    '2003': { x: 605, y: 165 },
    '2004': { x: 605, y: 250 },
    '2005': { x: 605, y: 335 },
    '2006': { x: 605, y: 420 },
    '2007': { x: 760, y: 250 },
    '2008': { x: 890, y: 170 },
    '2009': { x: 890, y: 330 },
    '2010': { x: 1010, y: 250 },
    '1014': { x: 475, y: 420 },
  };

  let fallbackIdx = 0;
  clusterNodes.forEach((n) => {
    const suffix = n.id.slice(-4);
    if (fixedOrder[suffix]) {
      coords.set(n.id, fixedOrder[suffix]);
    } else {
      coords.set(n.id, { x: 500 + (fallbackIdx % 3) * 140, y: 470 + Math.floor(fallbackIdx / 3) * 80 });
      fallbackIdx += 1;
    }
  });

  return coords;
}

export const NetworkExplorerView: React.FC<NetworkExplorerViewProps> = ({
  onSelectForDeepDive,
  onNavigate,
}) => {
  const [nodes, setNodes] = useState<GraphNodeSummary[]>([]);
  const [edges, setEdges] = useState<GraphEdge[]>([]);
  const [suspiciousRelCount, setSuspiciousRelCount] = useState(0);
  const [filterMode, setFilterMode] = useState<'all' | 'suspicious'>('all');
  const [search, setSearch] = useState('');
  const [zoom, setZoom] = useState(1);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedAnalysis, setSelectedAnalysis] = useState<AccountNetworkAnalysis | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    setLoading(true);
    apiRequest<{
      nodes: GraphNodeSummary[];
      edges: GraphEdge[];
      suspiciousRelationshipCount: number;
    }>('/api/network/graph')
      .then((res) => {
        if (!active) return;
        setNodes(res.nodes);
        setEdges(res.edges);
        setSuspiciousRelCount(res.suspiciousRelationshipCount);
        const hub = res.nodes.find((n) => n.id.endsWith('2007')) || res.nodes[0];
        if (hub) setSelectedNodeId(hub.id);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!selectedNodeId) return;
    let active = true;
    apiRequest<AccountNetworkAnalysis>(`/api/network/account/${encodeURIComponent(selectedNodeId)}`)
      .then((res) => {
        if (active) setSelectedAnalysis(res);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [selectedNodeId]);

  const coords = useMemo(() => layoutGraphNodes(nodes), [nodes]);

  const positionedNodes: PositionedNode[] = useMemo(
    () =>
      nodes.map((n) => {
        const pos = coords.get(n.id) || { x: 200, y: 200 };
        return { ...n, ...pos };
      }),
    [nodes, coords]
  );

  const nodeMap = useMemo(() => new Map(positionedNodes.map((n) => [n.id, n])), [positionedNodes]);

  const visibleEdges = useMemo(() => {
    const base = filterMode === 'suspicious' ? edges.filter((e) => e.isSuspiciousLink) : edges;
    // Deduplicate multi-edges visually while aggregating total amount per directed pair
    const pairMap = new Map<string, { senderId: string; receiverId: string; amount: number; count: number; isSuspiciousLink: boolean }>();
    for (const e of base) {
      const key = `${e.senderId}->${e.receiverId}`;
      const cur = pairMap.get(key);
      if (!cur) {
        pairMap.set(key, {
          senderId: e.senderId,
          receiverId: e.receiverId,
          amount: e.amount,
          count: 1,
          isSuspiciousLink: e.isSuspiciousLink,
        });
      } else {
        cur.amount += e.amount;
        cur.count += 1;
        if (e.isSuspiciousLink) cur.isSuspiciousLink = true;
      }
    }
    return Array.from(pairMap.values());
  }, [edges, filterMode]);

  const matchingSearchIds = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return null;
    return new Set(
      nodes
        .filter((n) => n.id.toLowerCase().includes(q) || n.holderName.toLowerCase().includes(q))
        .map((n) => n.id)
    );
  }, [nodes, search]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-slate-800 bg-[#111827] p-4">
        <div>
          <h2 className="text-base font-semibold text-slate-100">Fraud Network Explorer (AMND Whole Graph)</h2>
          <p className="text-xs text-slate-400">
            {nodes.length} synthetic accounts · {edges.length} directed transfers · {suspiciousRelCount} suspicious links highlighted
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-500" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Find account..."
              className="w-40 rounded border border-slate-700 bg-[#0B1120] py-1.5 pl-8 pr-2.5 text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
            />
          </div>

          <div className="flex items-center rounded border border-slate-800 bg-[#0B1120] p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setFilterMode('all')}
              className={`rounded px-2.5 py-1 font-medium ${
                filterMode === 'all' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              All Links
            </button>
            <button
              type="button"
              onClick={() => setFilterMode('suspicious')}
              className={`rounded px-2.5 py-1 font-medium ${
                filterMode === 'suspicious' ? 'bg-red-600/80 text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Suspicious Only
            </button>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.7, Number((z - 0.15).toFixed(2))))}
              className="rounded border border-slate-700 p-1.5 text-slate-300 hover:bg-slate-800"
              aria-label="Zoom out"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <span className="w-11 text-center font-mono text-xs text-slate-400">{Math.round(zoom * 100)}%</span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(1.5, Number((z + 0.15).toFixed(2))))}
              className="rounded border border-slate-700 p-1.5 text-slate-300 hover:bg-slate-800"
              aria-label="Zoom in"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Interactive Directed Graph Canvas */}
        <div className="overflow-auto rounded-lg border border-slate-800 bg-[#0B1120] p-3 xl:col-span-8">
          {loading ? (
            <div className="flex h-[520px] items-center justify-center text-xs text-slate-400">
              Computing in-process directed graph layout...
            </div>
          ) : (
            <svg
              viewBox="0 0 1100 540"
              style={{ transform: `scale(${zoom})`, transformOrigin: 'top left' }}
              className="h-[520px] w-full min-w-[820px] select-none"
            >
              <defs>
                <marker id="arrow-normal" viewBox="0 0 10 10" refX="22" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                  <path d="M 0 1 L 10 5 L 0 9 z" fill="#475569" />
                </marker>
                <marker id="arrow-suspicious" viewBox="0 0 10 10" refX="22" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                  <path d="M 0 1 L 10 5 L 0 9 z" fill="#ef4444" />
                </marker>
              </defs>

              {/* Cluster background zones */}
              <rect x="20" y="20" width="405" height="500" rx="8" fill="#111827" fillOpacity="0.45" stroke="#1e293b" />
              <text x="36" y="44" fill="#94a3b8" fontSize="11" fontWeight="600">
                Normal Baseline Cluster
              </text>

              <rect x="440" y="20" width="640" height="500" rx="8" fill="#111827" fillOpacity="0.45" stroke="#334155" />
              <text x="456" y="44" fill="#38bdf8" fontSize="11" fontWeight="600">
                High-Connectivity & Intermediary Subgraph (Click any node to inspect)
              </text>

              {/* Directed Edges */}
              {visibleEdges.map((e, idx) => {
                const from = nodeMap.get(e.senderId);
                const to = nodeMap.get(e.receiverId);
                if (!from || !to) return null;
                const isSelectedAdj = selectedNodeId === from.id || selectedNodeId === to.id;
                const mx = (from.x + to.x) / 2;
                const my = (from.y + to.y) / 2 - 8;
                return (
                  <g key={idx}>
                    <line
                      x1={from.x}
                      y1={from.y}
                      x2={to.x}
                      y2={to.y}
                      stroke={e.isSuspiciousLink ? '#ef4444' : isSelectedAdj ? '#38bdf8' : '#334155'}
                      strokeWidth={isSelectedAdj ? 2.2 : e.isSuspiciousLink ? 1.7 : 1}
                      strokeOpacity={isSelectedAdj || e.isSuspiciousLink ? 0.9 : 0.45}
                      markerEnd={e.isSuspiciousLink ? 'url(#arrow-suspicious)' : 'url(#arrow-normal)'}
                    />
                    {(e.isSuspiciousLink || isSelectedAdj) && (
                      <text
                        x={mx}
                        y={my}
                        textAnchor="middle"
                        fill={e.isSuspiciousLink ? '#fca5a5' : '#7dd3fc'}
                        fontSize="9"
                        fontFamily="JetBrains Mono, monospace"
                      >
                        ${Math.round(e.amount).toLocaleString()}
                      </text>
                    )}
                  </g>
                );
              })}

              {/* Account Nodes */}
              {positionedNodes.map((n) => {
                const isSelected = n.id === selectedNodeId;
                const isDimmed = matchingSearchIds !== null && !matchingSearchIds.has(n.id);
                const fill =
                  n.riskTier === 'HIGH'
                    ? '#991b1b'
                    : n.riskTier === 'MEDIUM'
                      ? '#92400e'
                      : '#0f172a';
                const stroke = isSelected
                  ? '#22d3ee'
                  : n.riskTier === 'HIGH'
                    ? '#ef4444'
                    : n.riskTier === 'MEDIUM'
                      ? '#f59e0b'
                      : '#3b82f6';
                const r = n.inDegree + n.outDegree >= 6 ? 20 : 16;

                return (
                  <g
                    key={n.id}
                    onClick={() => setSelectedNodeId(n.id)}
                    style={{ cursor: 'pointer', opacity: isDimmed ? 0.25 : 1 }}
                  >
                    <circle
                      cx={n.x}
                      cy={n.y}
                      r={r}
                      fill={fill}
                      stroke={stroke}
                      strokeWidth={isSelected ? 3 : 1.75}
                    />
                    <text
                      x={n.x}
                      y={n.y + 3}
                      textAnchor="middle"
                      fill="#f8fafc"
                      fontSize="9"
                      fontFamily="JetBrains Mono, monospace"
                      fontWeight="600"
                    >
                      {n.id.slice(-4)}
                    </text>
                    <text
                      x={n.x}
                      y={n.y + r + 12}
                      textAnchor="middle"
                      fill="#cbd5e1"
                      fontSize="9.5"
                    >
                      {n.holderName.split(' ').slice(0, 2).join(' ')}
                    </text>
                  </g>
                );
              })}
            </svg>
          )}
        </div>

        {/* Selected Account Inspector Drawer */}
        <div className="rounded-lg border border-slate-800 bg-[#111827] p-5 xl:col-span-4">
          {!selectedAnalysis ? (
            <div className="text-xs text-slate-400">Click any account node in the graph to inspect indicators.</div>
          ) : (
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-2 border-b border-slate-800 pb-3">
                <div>
                  <div className="font-mono text-xs text-cyan-400">{selectedAnalysis.accountId}</div>
                  <h3 className="text-sm font-semibold text-slate-100">{selectedAnalysis.holderName}</h3>
                  <div className="text-xs text-slate-400">{selectedAnalysis.segment}</div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onSelectForDeepDive(selectedAnalysis.accountId);
                    onNavigate('mule-investigation');
                  }}
                  className="inline-flex items-center gap-1 rounded border border-cyan-500/40 px-2.5 py-1 text-xs font-medium text-cyan-300 hover:bg-cyan-950/40"
                >
                  Deep Dive
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="rounded border border-slate-800 bg-[#0B1120] p-2.5">
                  <div className="text-slate-400">Network Score</div>
                  <div className="mt-0.5 font-mono text-lg font-semibold text-slate-100 tabular-nums">
                    {selectedAnalysis.networkScore}/100
                  </div>
                </div>
                <div className="rounded border border-slate-800 bg-[#0B1120] p-2.5">
                  <div className="text-slate-400">Investigation Confidence</div>
                  <div className="mt-0.5 font-mono text-lg font-semibold text-cyan-300 tabular-nums">
                    {selectedAnalysis.investigationConfidence}%
                  </div>
                </div>
                <div className="rounded border border-slate-800 bg-[#0B1120] p-2.5">
                  <div className="text-slate-400">Degree (In / Out)</div>
                  <div className="mt-0.5 font-mono text-sm text-slate-200 tabular-nums">
                    {selectedAnalysis.inDegree} in · {selectedAnalysis.outDegree} out
                  </div>
                </div>
                <div className="rounded border border-slate-800 bg-[#0B1120] p-2.5">
                  <div className="text-slate-400">Chain / Flagged Hops</div>
                  <div className="mt-0.5 font-mono text-sm text-slate-200 tabular-nums">
                    Depth {selectedAnalysis.chainDepth} · {selectedAnalysis.proximityToFlagged ?? '—'} hops
                  </div>
                </div>
              </div>

              <div>
                <div className="text-xs font-semibold text-slate-300">
                  Reasons for Investigation ({selectedAnalysis.suspiciousIndicators.length})
                </div>
                {selectedAnalysis.reasonsForInvestigation.length === 0 ? (
                  <p className="mt-1.5 text-xs text-slate-500">
                    No suspicious structural indicators detected for this account.
                  </p>
                ) : (
                  <ul className="mt-2 space-y-1.5 text-xs text-slate-300">
                    {selectedAnalysis.reasonsForInvestigation.map((r, i) => (
                      <li key={i} className="rounded border border-slate-800 bg-[#0B1120] p-2">
                        {r}
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div>
                <div className="text-xs font-semibold text-slate-300">
                  Connected Accounts ({selectedAnalysis.connectedAccounts.length})
                </div>
                <div className="mt-2 max-h-48 space-y-1 overflow-y-auto text-xs">
                  {selectedAnalysis.connectedAccounts.map((c, idx) => (
                    <div
                      key={idx}
                      className="flex items-center justify-between rounded border border-slate-800/80 bg-[#0B1120] px-2.5 py-1.5"
                    >
                      <div>
                        <span className={c.direction === 'inbound' ? 'text-amber-300' : 'text-cyan-300'}>
                          {c.direction === 'inbound' ? 'IN ←' : 'OUT →'}
                        </span>{' '}
                        <span className="font-mono text-slate-200">{c.accountId}</span>
                      </div>
                      <span className="font-mono tabular-nums text-slate-300">
                        ${c.amount.toLocaleString()} ({c.txCount})
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
