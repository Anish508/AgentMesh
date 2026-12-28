"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRight, RefreshCw, X } from "lucide-react";
import { AgentNetworkFlow } from "@/components/flow/agent-network-flow";
import { AppShell } from "@/components/shell/app-shell";
import { Badge, StatusDot } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { CopyButton } from "@/components/ui/copy-button";
import { DataLoader, TableSkeleton } from "@/components/ui/data-loader";
import { EmptyState, ErrorBanner } from "@/components/ui/empty-state";
import { JsonDisclosure } from "@/components/ui/json-disclosure";
import { api, type AgentMessageItem, type AgentProfile } from "@/lib/api";
import { formatScore, formatTime, shortId } from "@/lib/format";

export default function NetworkPage() {
  const [agents, setAgents] = useState<AgentProfile[]>([]);
  const [messages, setMessages] = useState<AgentMessageItem[]>([]);
  const [showTestNodes, setShowTestNodes] = useState(true);
  const [selectedAgentId, setSelectedAgentId] = useState<string | null>(null);
  const [selectedEdge, setSelectedEdge] = useState<{
    label: string;
    messages: AgentMessageItem[];
  } | null>(null);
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

  const visibleMessages = useMemo(() => {
    const visibleIds = new Set(visibleAgents.map((a) => a.id));
    return messages.filter((m) => visibleIds.has(m.sender_agent_id));
  }, [messages, visibleAgents]);

  const verifiedCount = visibleMessages.filter(
    (m) => m.signature_verified && !m.rejected_reason
  ).length;
  const rejectedCount = visibleMessages.length - verifiedCount;

  return (
    <AppShell
      title="Agent Network"
      subtitle="Interactive topology built strictly from registered Ed25519 identities and authenticated message traffic"
      loading={loading}
      actions={
        <>
          <label className="flex items-center gap-2 text-[13.5px] text-[var(--text-secondary)]">
            <input
              type="checkbox"
              checked={showTestNodes}
              onChange={(e) => setShowTestNodes(e.target.checked)}
              className="accent-[var(--accent)]"
            />
            Sim accounts
          </label>
          <Button variant="secondary" size="sm" onClick={() => void load()} disabled={loading}>
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} strokeWidth={1.5} />
            Refresh
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {error && <ErrorBanner message={error} onRetry={() => void load()} />}

        <div className="grid gap-4 xl:grid-cols-[1.75fr_1fr]">
          <Card>
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle>Verified Communication Graph</CardTitle>
                <CardDescription>
                  Click a node to inspect identity &amp; permissions, or click an edge to inspect signed envelopes
                </CardDescription>
              </div>
              <div className="flex items-center gap-4">
                <StatusDot tone="success" label="Verified" />
                <StatusDot tone="danger" label="Rejected" />
              </div>
            </CardHeader>
            <CardContent className="p-3">
              {loading && agents.length === 0 ? (
                <div className="flex h-[460px] items-center justify-center rounded-[6px] border border-[var(--border)] bg-[var(--flow-bg)]">
                  <DataLoader label="Loading network topology…" />
                </div>
              ) : visibleAgents.length === 0 ? (
                <EmptyState
                  title="No agents to visualize"
                  description="Register agents in the Registry or enable simulation accounts to view network relationships."
                />
              ) : (
                <AgentNetworkFlow
                  agents={visibleAgents}
                  messages={visibleMessages}
                  selectedAgentId={selectedAgentId}
                  onSelectAgent={(id) => {
                    setSelectedAgentId(id);
                    if (id) setSelectedEdge(null);
                  }}
                  onSelectEdgeMessages={(edgeMessages, label) => {
                    setSelectedAgentId(null);
                    setSelectedEdge({ label, messages: edgeMessages });
                  }}
                />
              )}
            </CardContent>
          </Card>

          {/* Right-side Inspector Panel */}
          <Card>
            <CardHeader className="flex flex-row items-start justify-between gap-2">
              <div>
                <CardTitle>
                  {selectedEdge
                    ? "Edge Message Inspector"
                    : selectedAgent
                      ? "Agent Inspector"
                      : "Topology Summary"}
                </CardTitle>
                <CardDescription className="font-mono">
                  {selectedEdge
                    ? `${selectedEdge.messages.length} envelope(s) on route`
                    : selectedAgent
                      ? selectedAgent.handle
                      : "Select a node or edge on the canvas"}
                </CardDescription>
              </div>
              {(selectedEdge || selectedAgent) && (
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Clear selection"
                  onClick={() => {
                    setSelectedEdge(null);
                    setSelectedAgentId(null);
                  }}
                >
                  <X className="h-3.5 w-3.5" strokeWidth={1.5} />
                </Button>
              )}
            </CardHeader>
            <CardContent className="space-y-4 text-[13.5px]">
              {selectedEdge ? (
                <div className="max-h-[396px] space-y-2.5 overflow-y-auto pr-1">
                  {selectedEdge.messages.map((m) => {
                    const ok = m.signature_verified && !m.rejected_reason;
                    return (
                      <div
                        key={m.id}
                        className="space-y-2 rounded-[5px] border border-[var(--border)] bg-[var(--bg)] p-3"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono font-medium text-[var(--text-primary)]">
                            {m.message_type}
                          </span>
                          <StatusDot
                            tone={ok ? "success" : "danger"}
                            label={ok ? "Verified" : "Rejected"}
                          />
                        </div>
                        <div className="flex items-center justify-between gap-2 font-mono text-[12px] text-[var(--text-muted)]">
                          <span className="truncate">key: {m.signing_key_id ?? "—"}</span>
                          <span className="tabular-nums shrink-0">{formatTime(m.timestamp)}</span>
                        </div>
                        {m.rejected_reason && (
                          <p className="rounded-[4px] border border-[var(--danger-border)] bg-[var(--danger-soft)] px-2 py-1 text-[12px] text-[var(--danger-text)]">
                            {m.rejected_reason}
                          </p>
                        )}
                        <JsonDisclosure label="Signed payload" data={m.payload} />
                      </div>
                    );
                  })}
                </div>
              ) : selectedAgent ? (
                <div className="space-y-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-[14px] font-semibold text-[var(--text-primary)]">
                        {selectedAgent.name}
                      </p>
                      <div className="mt-1 flex items-center gap-1.5">
                        <span className="truncate font-mono text-[12px] text-[var(--text-muted)]">
                          {shortId(selectedAgent.id, 16)}
                        </span>
                        <CopyButton value={selectedAgent.id} />
                      </div>
                    </div>
                    <StatusDot
                      tone={
                        selectedAgent.availability_status === "available"
                          ? "success"
                          : selectedAgent.availability_status === "suspended"
                            ? "danger"
                            : "warning"
                      }
                      label={selectedAgent.availability_status}
                    />
                  </div>

                  <div className="grid grid-cols-2 divide-x divide-[var(--border)] rounded-[5px] border border-[var(--border)] bg-[var(--bg)]">
                    <div className="px-3 py-2.5">
                      <p className="font-mono text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                        Trust Score
                      </p>
                      <p className="tabular-nums mt-0.5 font-mono text-[18px] font-semibold text-[var(--text-primary)]">
                        {formatScore(selectedAgent.reputation_score)}
                      </p>
                    </div>
                    <div className="px-3 py-2.5">
                      <p className="font-mono text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                        Domain
                      </p>
                      <p className="mt-1 truncate font-mono text-[13.5px] text-[var(--text-primary)]">
                        {selectedAgent.domain}
                      </p>
                    </div>
                  </div>

                  <div>
                    <p className="mb-1.5 font-mono text-[12px] uppercase tracking-wider text-[var(--text-muted)]">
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
                    <p className="mb-1.5 font-mono text-[12px] uppercase tracking-wider text-[var(--text-muted)]">
                      Ed25519 Key ID
                    </p>
                    <div className="flex items-center justify-between gap-2 rounded-[4px] border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5">
                      <span className="truncate font-mono text-[12px] text-[var(--text-secondary)]">
                        {selectedAgent.active_key_id ?? "No active key"}
                      </span>
                      {selectedAgent.active_key_id && (
                        <CopyButton value={selectedAgent.active_key_id} />
                      )}
                    </div>
                  </div>

                  <Link href="/registry" className="block">
                    <Button variant="secondary" size="sm" className="w-full">
                      Manage in Registry
                      <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.5} />
                    </Button>
                  </Link>
                </div>
              ) : (
                <div className="space-y-3">
                  <p className="text-[var(--text-secondary)]">
                    Interactive graph generated from live registered agents and Ed25519-verified message records. Drag nodes to rearrange the layout or use zoom controls.
                  </p>
                  <div className="divide-y divide-[var(--border-subtle)] rounded-[5px] border border-[var(--border)] bg-[var(--bg)]">
                    <div className="flex justify-between px-3 py-2">
                      <span className="text-[var(--text-secondary)]">Visible agents</span>
                      <span className="tabular-nums font-mono text-[var(--text-primary)]">
                        {visibleAgents.length}
                      </span>
                    </div>
                    <div className="flex justify-between px-3 py-2">
                      <span className="text-[var(--text-secondary)]">Verified messages</span>
                      <span className="tabular-nums font-mono text-[var(--success-text)]">{verifiedCount}</span>
                    </div>
                    <div className="flex justify-between px-3 py-2">
                      <span className="text-[var(--text-secondary)]">Rejected messages</span>
                      <span className="tabular-nums font-mono text-[var(--danger-text)]">{rejectedCount}</span>
                    </div>
                    <div className="flex justify-between px-3 py-2">
                      <span className="text-[var(--text-secondary)]">Active core agents</span>
                      <span className="tabular-nums font-mono text-[var(--text-primary)]">
                        {
                          agents.filter(
                            (a) => !a.is_test_account && a.availability_status === "available"
                          ).length
                        }
                      </span>
                    </div>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Dense Authenticated Message Ledger */}
        <Card>
          <CardHeader>
            <CardTitle>Authenticated Message Ledger ({visibleMessages.length})</CardTitle>
            <CardDescription>
              Every inter-agent envelope verified against registered Ed25519 public keys
            </CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            {loading && messages.length === 0 ? (
              <TableSkeleton rows={5} cols={6} />
            ) : (
              <div className="max-h-[520px] overflow-auto">
                <table className="w-full text-left text-[13.5px]">
                  <thead className="sticky top-0 z-10 bg-[var(--table-head)]">
                    <tr className="border-b border-[var(--border)] font-mono text-[12px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                      <th className="px-4 py-2">Type / Message ID</th>
                      <th className="px-3 py-2">Sender</th>
                      <th className="px-3 py-2">Receiver</th>
                      <th className="px-3 py-2">Key Fingerprint</th>
                      <th className="px-3 py-2">Status</th>
                      <th className="px-4 py-2 text-right">UTC</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {visibleMessages.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="p-4">
                          <EmptyState
                            title="No messages recorded yet"
                            description="Launch a collaborative task or impersonation drill to populate authenticated traffic."
                          />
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
                          <tr key={m.id} className="align-top hover:bg-[var(--surface-hover)]">
                            <td className="px-4 py-2.5">
                              <div className="flex items-center gap-1.5">
                                <span className="font-mono font-medium text-[var(--text-primary)]">
                                  {m.message_type}
                                </span>
                                <CopyButton value={m.message_id} />
                              </div>
                              <div className="mt-1.5 max-w-xs">
                                <JsonDisclosure label="Payload" data={m.payload} />
                              </div>
                            </td>
                            <td className="px-3 py-2.5 font-mono text-[var(--text-secondary)]">
                              {sender?.handle ?? shortId(m.sender_agent_id)}
                            </td>
                            <td className="px-3 py-2.5 font-mono text-[var(--text-secondary)]">
                              {receiver?.handle ?? "mesh-hub"}
                            </td>
                            <td className="px-3 py-2.5 font-mono text-[12px] text-[var(--text-muted)]">
                              <div className="flex items-center gap-1.5">
                                <span>{m.signing_key_id ?? "—"}</span>
                                {m.signing_key_id && <CopyButton value={m.signing_key_id} />}
                              </div>
                            </td>
                            <td className="px-3 py-2.5">
                              <StatusDot
                                tone={ok ? "success" : "danger"}
                                label={ok ? "Verified" : "Rejected"}
                              />
                              {m.rejected_reason && (
                                <p className="mt-1 max-w-[200px] text-[12px] text-[var(--danger-text)]">
                                  {m.rejected_reason}
                                </p>
                              )}
                            </td>
                            <td className="tabular-nums px-4 py-2.5 text-right font-mono text-[12px] whitespace-nowrap text-[var(--text-muted)]">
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
