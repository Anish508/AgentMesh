"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRight, Network, RefreshCw } from "lucide-react";
import { AppShell } from "@/components/shell/app-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState, ErrorBanner } from "@/components/ui/empty-state";
import { JsonDisclosure } from "@/components/ui/json-disclosure";
import { TableSkeleton } from "@/components/ui/skeleton";
import { api, type AgentMessageItem, type AgentProfile } from "@/lib/api";
import { formatScore, formatTime, shortId } from "@/lib/format";

export default function NetworkPage() {
  const [agents, setAgents] = useState<AgentProfile[]>([]);
  const [messages, setMessages] = useState<AgentMessageItem[]>([]);
  const [showTestNodes, setShowTestNodes] = useState(true);
  const [selectedAgentId, setSelectedAgentId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [a, m] = await Promise.all([api.listAgents(true), api.listMessages(80)]);
      setAgents(a);
      setMessages(m);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load network topology.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const visibleAgents = useMemo(
    () => (showTestNodes ? agents : agents.filter((a) => !a.is_test_account)),
    [agents, showTestNodes]
  );

  const agentById = useMemo(() => new Map(agents.map((a) => [a.id, a])), [agents]);

  const selectedAgent = selectedAgentId ? agentById.get(selectedAgentId) ?? null : null;

  const visibleIds = new Set(visibleAgents.map((a) => a.id));
  const visibleMessages = messages.filter((m) => visibleIds.has(m.sender_agent_id));

  // Layout coordinates derived deterministically from real agent list
  const width = 760;
  const height = 380;
  const cx = width / 2;
  const cy = height / 2;
  const rx = 250;
  const ry = 132;
  const positions = new Map<string, { x: number; y: number }>();
  visibleAgents.forEach((ag, idx) => {
    const angle = (idx / Math.max(1, visibleAgents.length)) * Math.PI * 2 - Math.PI / 2;
    positions.set(ag.id, {
      x: cx + Math.cos(angle) * rx,
      y: cy + Math.sin(angle) * ry,
    });
  });

  // Aggregate unique edges with verified vs rejected counts
  const edges = useMemo(() => {
    const map = new Map<
      string,
      { from: string; to: string; verified: number; rejected: number }
    >();
    visibleMessages.forEach((m) => {
      const target = m.receiver_agent_id && visibleIds.has(m.receiver_agent_id)
        ? m.receiver_agent_id
        : "__hub__";
      const key = `${m.sender_agent_id}->${target}`;
      const existing = map.get(key) ?? {
        from: m.sender_agent_id,
        to: target,
        verified: 0,
        rejected: 0,
      };
      if (m.signature_verified && !m.rejected_reason) {
        existing.verified += 1;
      } else {
        existing.rejected += 1;
      }
      map.set(key, existing);
    });
    return Array.from(map.values());
  }, [visibleMessages]);

  return (
    <AppShell
      title="Agent Network"
      subtitle="Live relationship graph built strictly from registered identities and authenticated message traffic"
      actions={
        <>
          <label className="flex items-center gap-2 text-[11px] text-[var(--text-secondary)]">
            <input
              type="checkbox"
              checked={showTestNodes}
              onChange={(e) => setShowTestNodes(e.target.checked)}
              className="accent-[var(--accent)]"
            />
            Include sim accounts
          </label>
          <Button variant="secondary" size="sm" onClick={() => void load()} disabled={loading}>
            <RefreshCw className={`h-3 w-3 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        {error && <ErrorBanner message={error} onRetry={() => void load()} />}

        <div className="grid gap-5 xl:grid-cols-[1.65fr_1fr]">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-2">
              <div>
                <CardTitle>Verified Communication Graph</CardTitle>
                <CardDescription>
                  Click any node to inspect capabilities, trust score, and signed message counts
                </CardDescription>
              </div>
              <div className="flex items-center gap-3 text-[10px] text-[var(--text-secondary)]">
                <span className="flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-[var(--teal)]" />
                  Verified
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-[var(--danger)]" />
                  Rejected
                </span>
              </div>
            </CardHeader>
            <CardContent className="p-2 sm:p-4">
              {visibleAgents.length === 0 ? (
                <div className="p-4">
                  <EmptyState
                    icon={Network}
                    title="No agents to visualize"
                    description="Register agents or enable simulation accounts to view network relationships."
                  />
                </div>
              ) : (
                <div className="overflow-x-auto rounded-[5px] border border-[var(--border-subtle)] bg-[var(--bg)]">
                  <svg
                    viewBox={`0 0 ${width} ${height}`}
                    className="mx-auto min-w-[520px] w-full"
                    role="img"
                    aria-label="AgentMesh communication topology"
                  >
                    <defs>
                      <marker id="arrow-ok" markerWidth="6" markerHeight="6" refX="26" refY="3" orient="auto">
                        <path d="M0,0 L6,3 L0,6 Z" fill="#14b8a6" />
                      </marker>
                      <marker id="arrow-bad" markerWidth="6" markerHeight="6" refX="26" refY="3" orient="auto">
                        <path d="M0,0 L6,3 L0,6 Z" fill="#ef4444" />
                      </marker>
                    </defs>

                    {/* Directed relationship edges */}
                    {edges.map((edge) => {
                      const from = positions.get(edge.from);
                      const to = edge.to === "__hub__" ? { x: cx, y: cy } : positions.get(edge.to);
                      if (!from || !to) return null;
                      const rejected = edge.rejected > 0;
                      const highlighted =
                        selectedAgentId === null ||
                        selectedAgentId === edge.from ||
                        selectedAgentId === edge.to;
                      return (
                        <line
                          key={`${edge.from}->${edge.to}`}
                          x1={from.x}
                          y1={from.y}
                          x2={to.x}
                          y2={to.y}
                          stroke={rejected ? "#ef4444" : "#14b8a6"}
                          strokeWidth={highlighted ? Math.min(3, 1.2 + edge.verified * 0.4) : 1}
                          strokeOpacity={highlighted ? 0.72 : 0.14}
                          strokeDasharray={rejected ? "4 3" : undefined}
                          markerEnd={rejected ? "url(#arrow-bad)" : "url(#arrow-ok)"}
                        />
                      );
                    })}

                    {/* Center Mesh Router Node */}
                    <rect
                      x={cx - 38}
                      y={cy - 18}
                      width={76}
                      height={36}
                      rx={5}
                      fill="#161f2b"
                      stroke="#3b82f6"
                      strokeWidth={1.2}
                    />
                    <text
                      x={cx}
                      y={cy + 3}
                      textAnchor="middle"
                      fill="#e5eaf0"
                      fontSize={9}
                      fontWeight={600}
                    >
                      MESH HUB
                    </text>

                    {/* Registered Agent Nodes */}
                    {visibleAgents.map((ag) => {
                      const p = positions.get(ag.id);
                      if (!p) return null;
                      const isSelected = selectedAgentId === ag.id;
                      const stroke =
                        ag.availability_status === "suspended"
                          ? "#ef4444"
                          : isSelected
                            ? "#3b82f6"
                            : ag.is_system
                              ? "#14b8a6"
                              : "#475569";
                      return (
                        <g
                          key={ag.id}
                          role="button"
                          tabIndex={0}
                          className="cursor-pointer focus:outline-none"
                          onClick={() =>
                            setSelectedAgentId((prev) => (prev === ag.id ? null : ag.id))
                          }
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              setSelectedAgentId((prev) => (prev === ag.id ? null : ag.id));
                            }
                          }}
                        >
                          <circle
                            cx={p.x}
                            cy={p.y}
                            r={21}
                            fill={isSelected ? "#1b2635" : "#111821"}
                            stroke={stroke}
                            strokeWidth={isSelected ? 2.2 : 1.4}
                          />
                          <text
                            x={p.x}
                            y={p.y + 3.5}
                            textAnchor="middle"
                            fill="#e5eaf0"
                            fontSize={10}
                            fontWeight={600}
                          >
                            {Math.round(ag.reputation_score)}
                          </text>
                          <text
                            x={p.x}
                            y={p.y + 35}
                            textAnchor="middle"
                            fill="#94a3b8"
                            fontSize={10}
                          >
                            {ag.handle}
                          </text>
                        </g>
                      );
                    })}
                  </svg>
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Node Inspector</CardTitle>
              <CardDescription>
                {selectedAgent ? selectedAgent.handle : "Select an agent node on the topology map"}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4 text-xs">
              {!selectedAgent ? (
                <div className="space-y-3">
                  <p className="text-[var(--text-secondary)]">
                    Showing <strong className="text-[var(--text-primary)]">{visibleAgents.length}</strong> agents and{" "}
                    <strong className="text-[var(--text-primary)]">{edges.length}</strong> active communication edges derived from signed database logs.
                  </p>
                  <div className="divide-y divide-[var(--border-subtle)] rounded-[5px] border border-[var(--border-subtle)] bg-[var(--bg)]">
                    <div className="flex justify-between px-3 py-2">
                      <span className="text-[var(--text-muted)]">Verified messages</span>
                      <span className="tabular-nums font-mono text-[#4ade80]">
                        {visibleMessages.filter((m) => m.signature_verified && !m.rejected_reason).length}
                      </span>
                    </div>
                    <div className="flex justify-between px-3 py-2">
                      <span className="text-[var(--text-muted)]">Rejected messages</span>
                      <span className="tabular-nums font-mono text-[#f87171]">
                        {visibleMessages.filter((m) => !m.signature_verified || m.rejected_reason).length}
                      </span>
                    </div>
                    <div className="flex justify-between px-3 py-2">
                      <span className="text-[var(--text-muted)]">Active core agents</span>
                      <span className="tabular-nums font-mono text-[var(--text-primary)]">
                        {agents.filter((a) => !a.is_test_account && a.availability_status === "available").length}
                      </span>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold">{selectedAgent.name}</p>
                      <p className="font-mono text-[10px] text-[var(--text-muted)]">
                        {selectedAgent.id}
                      </p>
                    </div>
                    <Badge
                      variant={
                        selectedAgent.availability_status === "available"
                          ? "success"
                          : selectedAgent.availability_status === "suspended"
                            ? "danger"
                            : "warning"
                      }
                      dot
                    >
                      {selectedAgent.availability_status}
                    </Badge>
                  </div>

                  <div className="grid grid-cols-2 gap-2 rounded-[5px] border border-[var(--border-subtle)] bg-[var(--bg)] p-3">
                    <div>
                      <p className="text-[10px] text-[var(--text-muted)]">Trust Score</p>
                      <p className="tabular-nums text-base font-semibold text-[var(--teal)]">
                        {formatScore(selectedAgent.reputation_score)}/100
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px] text-[var(--text-muted)]">Domain</p>
                      <p className="mt-1 font-mono text-[11px]">{selectedAgent.domain}</p>
                    </div>
                  </div>

                  <div>
                    <p className="mb-1.5 text-[10px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                      Capabilities
                    </p>
                    <div className="flex flex-wrap gap-1">
                      {selectedAgent.capabilities.map((c) => (
                        <Badge key={c.capability} variant="neutral">
                          {c.capability}
                        </Badge>
                      ))}
                    </div>
                  </div>

                  <div>
                    <p className="mb-1 text-[10px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                      Ed25519 Key
                    </p>
                    <p className="font-mono text-[11px] text-[var(--text-secondary)]">
                      {selectedAgent.active_key_id ?? "No active key"}
                    </p>
                  </div>

                  <Link href="/registry">
                    <Button variant="secondary" size="sm" className="w-full">
                      Manage in Registry
                      <ArrowRight className="h-3 w-3" />
                    </Button>
                  </Link>
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Authenticated Message Ledger ({visibleMessages.length})</CardTitle>
            <CardDescription>
              Every inter-agent envelope verified against registered Ed25519 public keys
            </CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            {loading && messages.length === 0 ? (
              <div className="p-5">
                <TableSkeleton rows={5} cols={6} />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--border)] bg-[var(--bg)]/40 text-[10px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                      <th className="px-5 py-2">Type</th>
                      <th className="px-3 py-2">Sender</th>
                      <th className="px-3 py-2">Receiver</th>
                      <th className="px-3 py-2">Key Fingerprint</th>
                      <th className="px-3 py-2">Status</th>
                      <th className="px-5 py-2 text-right">Time</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {visibleMessages.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="px-5 py-8 text-center text-[var(--text-muted)]">
                          No messages recorded yet. Launch a collaborative task or impersonation drill to populate traffic.
                        </td>
                      </tr>
                    ) : (
                      visibleMessages.map((m) => {
                        const sender = agentById.get(m.sender_agent_id);
                        const receiver = m.receiver_agent_id
                          ? agentById.get(m.receiver_agent_id)
                          : null;
                        const ok = m.signature_verified && !m.rejected_reason;
                        return (
                          <tr key={m.id} className="align-top hover:bg-[var(--surface-elevated)]/50">
                            <td className="px-5 py-2.5">
                              <p className="font-mono text-[11px] font-medium">{m.message_type}</p>
                              <div className="mt-1.5 max-w-xs">
                                <JsonDisclosure label="Payload" data={m.payload} />
                              </div>
                            </td>
                            <td className="px-3 py-2.5 font-mono text-[11px] text-[var(--text-secondary)]">
                              {sender?.handle ?? shortId(m.sender_agent_id)}
                            </td>
                            <td className="px-3 py-2.5 font-mono text-[11px] text-[var(--text-secondary)]">
                              {receiver?.handle ?? "mesh-hub"}
                            </td>
                            <td className="px-3 py-2.5 font-mono text-[10px] text-[var(--text-muted)]">
                              {m.signing_key_id ?? "—"}
                            </td>
                            <td className="px-3 py-2.5">
                              <Badge variant={ok ? "success" : "danger"} dot>
                                {ok ? "Verified" : "Rejected"}
                              </Badge>
                              {m.rejected_reason && (
                                <p className="mt-1 max-w-[200px] text-[10px] text-[#fca5a5]">
                                  {m.rejected_reason}
                                </p>
                              )}
                            </td>
                            <td className="tabular-nums px-5 py-2.5 text-right font-mono text-[10px] whitespace-nowrap text-[var(--text-muted)]">
                              {formatTime(m.timestamp)}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </AppShell>
  );
}
