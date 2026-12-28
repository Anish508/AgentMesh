"use client";

import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Play, RefreshCw, Search, Square, X, XCircle } from "lucide-react";
import { useAuth } from "@/components/auth/auth-provider";
import { TaskPipelineFlow } from "@/components/flow/task-pipeline-flow";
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
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { CopyButton } from "@/components/ui/copy-button";
import { DataLoader, TableSkeleton } from "@/components/ui/data-loader";
import { EmptyState, ErrorBanner } from "@/components/ui/empty-state";
import { JsonDisclosure } from "@/components/ui/json-disclosure";
import { useToast } from "@/components/ui/toast";
import {
  api,
  streamTaskRun,
  type DiscoveryCandidate,
  type TaskExecutionTimeline,
  type TaskRecord,
} from "@/lib/api";
import { formatDateTime, formatScore, formatTime, formatUsd, shortId } from "@/lib/format";

interface StreamEntry {
  event: string;
  data: Record<string, unknown>;
  at: string;
}

const EDGE_MESSAGE_MAP: Record<string, string[]> = {
  "e-task-disc": ["DISCOVERY_SEARCH", "TASK_REQUEST"],
  "e-disc-res": ["TASK_REQUEST", "ASSIGNMENT"],
  "e-res-risk": ["TASK_RESULT"],
  "e-risk-ver": ["VERIFICATION_REQUEST", "TASK_RESULT"],
  "e-ver-rep": ["VERIFICATION_RESULT"],
};

export default function TasksPage() {
  const { canMutate } = useAuth();
  const { notify } = useToast();
  const [tasks, setTasks] = useState<TaskRecord[]>([]);
  const [loadingTasks, setLoadingTasks] = useState(true);
  const [loadingTimeline, setLoadingTimeline] = useState(false);
  const [title, setTitle] = useState("Analyse hypothetical supplier disruption");
  const [description, setDescription] = useState(
    "Analyse the potential impact of a hypothetical 18-day manufacturing supplier disruption at Kuroda Precision Micro, quantify affected SKUs and revenue at risk, and recommend mitigations."
  );
  const [discoveryResults, setDiscoveryResults] = useState<DiscoveryCandidate[]>([]);
  const [discoveryCacheHit, setDiscoveryCacheHit] = useState(false);
  const [streamEvents, setStreamEvents] = useState<StreamEntry[]>([]);
  const [liveStatus, setLiveStatus] = useState<string>("PENDING");
  const [timeline, setTimeline] = useState<TaskExecutionTimeline | null>(null);
  const [selectedFlowId, setSelectedFlowId] = useState<string | null>(null);
  const [selectedFlowKind, setSelectedFlowKind] = useState<"node" | "edge" | null>(null);
  const [running, setRunning] = useState(false);
  const [discovering, setDiscovering] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cancelTarget, setCancelTarget] = useState<TaskRecord | null>(null);
  const [busy, setBusy] = useState(false);

  const loadTasks = useCallback(async () => {
    setLoadingTasks(true);
    try {
      setTasks(await api.listTasks());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load tasks.");
    } finally {
      setLoadingTasks(false);
    }
  }, []);

  useEffect(() => {
    void loadTasks();
  }, [loadTasks]);

  const handleDiscover = async () => {
    setError(null);
    setDiscovering(true);
    try {
      const res = await api.searchDiscovery({
        required_capabilities: [
          "supplier_research",
          "risk_analysis",
          "independent_verification",
        ],
        required_permissions: ["read_datasets", "submit_results"],
        include_test_accounts: false,
      });
      setDiscoveryResults(res.candidates);
      setDiscoveryCacheHit(res.cache_hit);
      notify(
        "info",
        "Discovery complete",
        `${res.candidates.length} candidate(s) ranked${res.cache_hit ? " (Redis cache hit)" : ""}.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Discovery search failed.");
    } finally {
      setDiscovering(false);
    }
  };

  const handleRunTask = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setStreamEvents([]);
    setTimeline(null);
    setSelectedFlowId(null);
    setSelectedFlowKind(null);
    setRunning(true);
    setLiveStatus("PENDING");
    try {
      const task = await api.createTask({
        title,
        description,
        domain: "supply-chain",
        required_capabilities: [
          "supplier_research",
          "risk_analysis",
          "independent_verification",
        ],
        required_permissions: ["read_datasets"],
      });
      await loadTasks();
      await streamTaskRun(task.id, (event, data) => {
        if (event === "status" && typeof data.status === "string") {
          setLiveStatus(data.status);
        }
        if (event === "completed" && typeof data.status === "string") {
          setLiveStatus(data.status);
        }
        setStreamEvents((prev) => [
          ...prev,
          { event, data, at: new Date().toISOString().slice(11, 19) },
        ]);
      });
      await loadTasks();
      const replay = await api.getTaskExecution(task.id);
      setTimeline(replay);
      setLiveStatus(replay.task.status);
      notify("success", "Collaboration complete", `Task finished with status ${replay.task.status}.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Task execution failed.";
      setError(msg);
      notify("error", "Execution failed", msg);
    } finally {
      setRunning(false);
    }
  };

  const inspectTask = async (taskId: string) => {
    setError(null);
    setLoadingTimeline(true);
    setSelectedFlowId(null);
    setSelectedFlowKind(null);
    try {
      const data = await api.getTaskExecution(taskId);
      setTimeline(data);
      setLiveStatus(data.task.status);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load execution timeline.");
    } finally {
      setLoadingTimeline(false);
    }
  };

  const taskTone = (status: string): "success" | "danger" | "warning" =>
    status === "COMPLETED"
      ? "success"
      : status === "FAILED" || status === "CANCELLED"
        ? "danger"
        : "warning";

  const riskReport = timeline?.outputs.find((o) => o.agent_role === "risk_analysis")
    ?.output_json as
    | {
        overall_severity?: string;
        summary?: string;
        total_units_at_risk?: number;
        total_revenue_at_risk_usd?: number;
        total_sla_penalty_usd?: number;
        sku_impacts?: Array<{
          sku_id: string;
          buffer_gap_days: number;
          units_at_risk: number;
          revenue_at_risk_usd: number;
          sla_penalty_usd: number;
          severity: string;
        }>;
        recommendations?: string[];
      }
    | undefined;

  const activeStatus = timeline?.task.status ?? liveStatus;

  const renderFlowSelection = () => {
    if (!selectedFlowId || !selectedFlowKind) return null;
    if (!timeline) {
      return (
        <div className="flex items-center justify-between rounded-[5px] border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2.5 text-[13.5px] text-[var(--text-secondary)]">
          <span>
            Selected <span className="font-mono text-[var(--text-primary)]">{selectedFlowId}</span> — launch a run or inspect a completed task to load structured stage data.
          </span>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => {
              setSelectedFlowId(null);
              setSelectedFlowKind(null);
            }}
            aria-label="Close inspector"
          >
            <X className="h-3.5 w-3.5" strokeWidth={1.5} />
          </Button>
        </div>
      );
    }

    if (selectedFlowKind === "edge") {
      const targetTypes = EDGE_MESSAGE_MAP[selectedFlowId] ?? [];
      const matching = timeline.messages.filter((m) =>
        targetTypes.some((t) => m.message_type.toUpperCase().includes(t))
      );
      const msgs = matching.length > 0 ? matching : timeline.messages;
      return (
        <div className="space-y-2.5 rounded-[5px] border border-[var(--border)] bg-[var(--bg)] p-3.5 text-[13.5px]">
          <div className="flex items-center justify-between gap-2">
            <p className="font-mono text-[12px] font-medium uppercase tracking-wider text-[var(--text-primary)]">
              Edge Envelope Inspector · {selectedFlowId}
            </p>
            <Button
              variant="ghost"
              size="icon"
              onClick={() => {
                setSelectedFlowId(null);
                setSelectedFlowKind(null);
              }}
              aria-label="Close edge inspector"
            >
              <X className="h-3.5 w-3.5" strokeWidth={1.5} />
            </Button>
          </div>
          {msgs.length === 0 ? (
            <p className="text-[var(--text-secondary)]">No signed messages recorded for this task yet.</p>
          ) : (
            <div className="space-y-2">
              {msgs.map((m) => (
                <div key={m.message_id} className="space-y-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] p-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono font-medium text-[var(--text-primary)]">
                        {m.message_type}
                      </span>
                      <CopyButton value={m.message_id} />
                    </div>
                    <StatusDot
                      tone={m.signature_verified && !m.rejected_reason ? "success" : "danger"}
                      label={m.signature_verified && !m.rejected_reason ? "Ed25519 Verified" : "Rejected"}
                    />
                  </div>
                  <p className="font-mono text-[12px] text-[var(--text-muted)]">
                    key: {m.signing_key_id ?? "—"} · {formatTime(m.timestamp)}
                  </p>
                  <JsonDisclosure label="Signed payload" data={m.payload} />
                </div>
              ))}
            </div>
          )}
        </div>
      );
    }

    // Node detail inspector
    let content: unknown = timeline.task;
    let label = "Stage Detail";
    if (selectedFlowId === "discovery") {
      label = "Discovery Assignments";
      content = timeline.assignments;
    } else if (selectedFlowId === "research") {
      label = "Research Agent Output";
      content = timeline.outputs.filter((o) => o.agent_role === "research");
    } else if (selectedFlowId === "risk") {
      label = "Risk Analysis Agent Output";
      content = timeline.outputs.filter((o) => o.agent_role === "risk_analysis");
    } else if (selectedFlowId === "verification") {
      label = "Independent Verification Checks";
      content = timeline.verifications;
    } else if (selectedFlowId === "report") {
      label = "Final Report & Reputation Ledger Deltas";
      content = { final_report: timeline.task.final_report, reputation_events: timeline.reputation_events };
    } else {
      label = "Submitted Task Specification";
    }

    return (
      <div className="space-y-2 rounded-[5px] border border-[var(--border)] bg-[var(--bg)] p-3.5 text-[13.5px]">
        <div className="flex items-center justify-between">
          <p className="font-mono text-[12px] font-medium uppercase tracking-wider text-[var(--text-primary)]">
            {label}
          </p>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => {
              setSelectedFlowId(null);
              setSelectedFlowKind(null);
            }}
            aria-label="Close node inspector"
          >
            <X className="h-3.5 w-3.5" strokeWidth={1.5} />
          </Button>
        </div>
        <JsonDisclosure label={`Inspect ${selectedFlowId} JSON`} data={content} defaultOpen />
      </div>
    );
  };

  return (
    <AppShell
      title="Task Orchestration"
      subtitle="Autonomous discovery, live SSE-driven LangGraph DAG, and deterministic independent verification"
      loading={loadingTasks || loadingTimeline || discovering}
      sseLive={running}
      actions={
        <Button variant="secondary" size="sm" onClick={() => void loadTasks()} disabled={loadingTasks}>
          <RefreshCw className={`h-3.5 w-3.5 ${loadingTasks ? "animate-spin" : ""}`} strokeWidth={1.5} />
          Refresh
        </Button>
      }
    >
      <div className="space-y-4">
        {error && <ErrorBanner message={error} onRetry={() => void loadTasks()} />}

        {/* Live React Flow Execution DAG */}
        <Card>
          <CardHeader className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle>Collaboration Pipeline DAG</CardTitle>
              <CardDescription>
                Click any stage node for structured output &amp; checks, or click an edge for signed message envelopes
              </CardDescription>
            </div>
            <StatusDot tone={taskTone(activeStatus)} label={activeStatus} />
          </CardHeader>
          <CardContent className="space-y-3 p-3">
            <TaskPipelineFlow
              status={activeStatus}
              timeline={timeline}
              selectedId={selectedFlowId}
              onSelectNode={(nodeId) => {
                setSelectedFlowId((prev) =>
                  prev === nodeId && selectedFlowKind === "node" ? null : nodeId
                );
                setSelectedFlowKind("node");
              }}
              onSelectEdge={(edgeId) => {
                setSelectedFlowId((prev) =>
                  prev === edgeId && selectedFlowKind === "edge" ? null : edgeId
                );
                setSelectedFlowKind("edge");
              }}
            />
            {renderFlowSelection()}
          </CardContent>
        </Card>

        {/* Submit + Discovery Row */}
        <div className="grid gap-4 xl:grid-cols-[1.15fr_1fr]">
          <Card>
            <CardHeader>
              <CardTitle>Submit Collaborative Task</CardTitle>
              <CardDescription>
                Executes Research → Risk Analysis → Independent Verification over live SSE
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleRunTask} className="space-y-3 text-[13.5px]">
                <div className="space-y-1">
                  <label className="font-mono text-[12px] uppercase tracking-wider text-[var(--text-secondary)]">
                    Task Title
                  </label>
                  <input
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    className="h-9 w-full rounded-[5px] border border-[var(--border)] bg-[var(--bg)] px-2.5 focus:border-[var(--accent-text)] focus:outline-none"
                  />
                </div>
                <div className="space-y-1">
                  <label className="font-mono text-[12px] uppercase tracking-wider text-[var(--text-secondary)]">
                    Objective &amp; Constraints
                  </label>
                  <textarea
                    required
                    rows={4}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    className="w-full rounded-[4px] border border-[var(--border)] bg-[var(--bg)] px-2.5 py-2 leading-5 focus:border-[var(--accent-text)] focus:outline-none"
                  />
                </div>
                <div className="flex flex-wrap gap-2 pt-1">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={discovering}
                    onClick={() => void handleDiscover()}
                  >
                    <Search className="h-3.5 w-3.5" strokeWidth={1.5} />
                    {discovering ? "Ranking…" : "Preview Discovery"}
                  </Button>
                  {canMutate && (
                    <Button type="submit" size="sm" disabled={running}>
                      <Play className="h-3.5 w-3.5" strokeWidth={1.5} />
                      {running ? "Executing Pipeline…" : "Launch 3-Agent Run"}
                    </Button>
                  )}
                </div>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-2">
              <div>
                <CardTitle>Capability Discovery Matrix</CardTitle>
                <CardDescription className="font-mono">
                  0.40 cap · 0.30 rep · 0.15 avail · 0.15 perm
                </CardDescription>
              </div>
              {discoveryCacheHit && <Badge variant="neutral">cache:hit</Badge>}
            </CardHeader>
            <CardContent className="max-h-72 space-y-2 overflow-y-auto text-[13.5px]">
              {discovering ? (
                <DataLoader compact label="Scoring registered agents…" />
              ) : discoveryResults.length === 0 ? (
                <EmptyState
                  title="No discovery query run"
                  description="Preview Discovery to inspect deterministic ranking scores and hard permission eligibility."
                />
              ) : (
                discoveryResults.map((c) => (
                  <div
                    key={c.agent_id}
                    className="rounded-[5px] border border-[var(--border)] bg-[var(--bg)] p-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-[var(--text-primary)]">{c.name}</span>
                      <div className="flex items-center gap-2.5">
                        <span className="tabular-nums font-mono text-[13.5px] font-semibold text-[var(--accent-text)]">
                          {formatScore(c.discovery_score)}
                        </span>
                        <StatusDot
                          tone={c.eligible ? "success" : "danger"}
                          label={c.eligible ? "Eligible" : "Excluded"}
                        />
                      </div>
                    </div>
                    <div className="mt-1.5 grid grid-cols-4 gap-2 font-mono text-[12px] text-[var(--text-muted)]">
                      <span>cap {Math.round(c.capability_match_score)}</span>
                      <span>rep {Math.round(c.reputation_component)}</span>
                      <span>avl {Math.round(c.availability_component)}</span>
                      <span>prm {Math.round(c.permission_component)}</span>
                    </div>
                    <p className="mt-1.5 text-[12px] leading-4 text-[var(--text-secondary)]">
                      {c.selection_reason}
                    </p>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>

        {/* Live SSE Log */}
        {streamEvents.length > 0 && (
          <Card>
            <CardHeader>
              <CardTitle>Live Execution Stream ({streamEvents.length} events)</CardTitle>
              <CardDescription>Real-time Server-Sent Events emitted by LangGraph on FastAPI</CardDescription>
            </CardHeader>
            <CardContent className="divide-y divide-[var(--border-subtle)] p-0">
              {streamEvents.map((ev, idx) => (
                <div key={idx} className="space-y-1.5 px-4 py-2.5 text-[13.5px]">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Badge
                        variant={
                          ev.event === "error"
                            ? "danger"
                            : ev.event === "completed"
                              ? "success"
                              : ev.event === "verification"
                                ? "teal"
                                : "accent"
                        }
                      >
                        {ev.event}
                      </Badge>
                      <span className="font-mono text-[12px] text-[var(--text-secondary)]">
                        {String(ev.data.node ?? ev.data.role ?? ev.data.status ?? "")}
                      </span>
                    </div>
                    <span className="tabular-nums font-mono text-[12px] text-[var(--text-muted)]">
                      {ev.at} UTC
                    </span>
                  </div>
                  <JsonDisclosure label="Event payload" data={ev.data} />
                </div>
              ))}
            </CardContent>
          </Card>
        )}

        {loadingTimeline && (
          <Card>
            <CardContent>
              <DataLoader compact label="Loading execution replay timeline…" />
            </CardContent>
          </Card>
        )}

        {/* Structured Execution Replay Inspector */}
        {timeline && !loadingTimeline && (
          <Card>
            <CardHeader className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <CardTitle>Execution Replay — {timeline.task.title}</CardTitle>
                <div className="mt-1 flex flex-wrap items-center gap-2 font-mono text-[12px] text-[var(--text-muted)]">
                  <span>{shortId(timeline.task.id, 14)}</span>
                  <CopyButton value={timeline.task.id} />
                  <span>· dataset: {timeline.task.dataset_object_key ?? "—"}</span>
                </div>
              </div>
              <StatusDot tone={taskTone(timeline.task.status)} label={timeline.task.status} />
            </CardHeader>
            <CardContent className="space-y-5 text-[13.5px]">
              {/* Assigned Collaborators */}
              <div>
                <p className="mb-2 font-mono text-[12px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                  Selected Collaborators
                </p>
                <div className="divide-y divide-[var(--border-subtle)] rounded-[5px] border border-[var(--border)] bg-[var(--bg)]">
                  {timeline.assignments.map((a) => (
                    <div
                      key={`${a.agent_id}-${a.role}`}
                      className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5"
                    >
                      <div>
                        <p className="font-medium text-[var(--text-primary)]">
                          {a.name ?? a.handle ?? shortId(a.agent_id)}{" "}
                          <span className="font-mono text-[12px] text-[var(--text-secondary)]">
                            ({a.role})
                          </span>
                        </p>
                        <p className="mt-0.5 text-[12px] text-[var(--text-secondary)]">
                          {a.selection_reason}
                        </p>
                      </div>
                      <Badge variant="accent">score {formatScore(a.discovery_score)}</Badge>
                    </div>
                  ))}
                </div>
              </div>

              {/* Risk SKU Quantification Table */}
              {riskReport && Array.isArray(riskReport.sku_impacts) && (
                <div>
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <p className="font-mono text-[12px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                      Quantified Operational Impact
                    </p>
                    <div className="tabular-nums flex items-center gap-3 font-mono text-[12px] text-[var(--text-secondary)]">
                      <span>
                        Units: <strong className="text-[var(--text-primary)]">{riskReport.total_units_at_risk}</strong>
                      </span>
                      <span>
                        Revenue: <strong className="text-[var(--text-primary)]">{formatUsd(riskReport.total_revenue_at_risk_usd)}</strong>
                      </span>
                      <span>
                        SLA: <strong className="text-[var(--text-primary)]">{formatUsd(riskReport.total_sla_penalty_usd)}</strong>
                      </span>
                    </div>
                  </div>
                  <div className="overflow-x-auto rounded-[5px] border border-[var(--border)]">
                    <table className="w-full text-left text-[13.5px]">
                      <thead className="bg-[var(--table-head)]">
                        <tr className="border-b border-[var(--border)] font-mono text-[12px] uppercase tracking-wider text-[var(--text-muted)]">
                          <th className="px-4 py-2">SKU</th>
                          <th className="px-3 py-2 text-right">Gap (days)</th>
                          <th className="px-3 py-2 text-right">Units at Risk</th>
                          <th className="px-3 py-2 text-right">Revenue at Risk</th>
                          <th className="px-3 py-2 text-right">SLA Penalty</th>
                          <th className="px-4 py-2 text-right">Severity</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-subtle)]">
                        {riskReport.sku_impacts.map((sku) => (
                          <tr key={sku.sku_id} className="hover:bg-[var(--surface-hover)]">
                            <td className="px-4 py-2 font-mono">{sku.sku_id}</td>
                            <td className="tabular-nums px-3 py-2 text-right font-mono">
                              {sku.buffer_gap_days}
                            </td>
                            <td className="tabular-nums px-3 py-2 text-right font-mono">
                              {sku.units_at_risk}
                            </td>
                            <td className="tabular-nums px-3 py-2 text-right font-mono">
                              {formatUsd(sku.revenue_at_risk_usd)}
                            </td>
                            <td className="tabular-nums px-3 py-2 text-right font-mono">
                              {formatUsd(sku.sla_penalty_usd)}
                            </td>
                            <td className="px-4 py-2 text-right">
                              <Badge
                                variant={
                                  sku.severity === "HIGH"
                                    ? "danger"
                                    : sku.severity === "MEDIUM"
                                      ? "warning"
                                      : "success"
                                }
                              >
                                {sku.severity}
                              </Badge>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Independent Verification Checks */}
              {timeline.verifications.map((ver) => (
                <div key={ver.id}>
                  <div className="mb-2 flex items-center justify-between">
                    <p className="font-mono text-[12px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                      Independent Deterministic Verification
                    </p>
                    <StatusDot
                      tone={ver.status === "PASSED" ? "success" : "danger"}
                      label={`${ver.status} · ${formatScore(ver.deterministic_score)}%`}
                    />
                  </div>
                  <div className="divide-y divide-[var(--border-subtle)] rounded-[5px] border border-[var(--border)] bg-[var(--bg)]">
                    {[
                      ...ver.passed_checks.map((c) => ({ ...c, ok: true })),
                      ...ver.failed_checks.map((c) => ({ ...c, ok: false })),
                    ].map((chk) => (
                      <div key={chk.check_name} className="flex items-start gap-2.5 px-4 py-2.5">
                        {chk.ok ? (
                          <CheckCircle2
                            className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--success)]"
                            strokeWidth={1.5}
                          />
                        ) : (
                          <XCircle
                            className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--danger)]"
                            strokeWidth={1.5}
                          />
                        )}
                        <div className="min-w-0 flex-1">
                          <p className="font-mono font-medium text-[var(--text-primary)]">
                            {chk.check_name}
                          </p>
                          <p className="text-[12px] text-[var(--text-secondary)]">{chk.detail}</p>
                          <p className="mt-0.5 font-mono text-[12px] text-[var(--text-muted)]">
                            actual: {chk.actual}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                  {ver.llm_notes && (
                    <p className="mt-2 rounded-[4px] border border-[var(--border)] bg-[var(--surface-elevated)] px-3 py-2 text-[12px] text-[var(--text-secondary)]">
                      Secondary Groq note: {ver.llm_notes}
                    </p>
                  )}
                </div>
              ))}

              {/* Signed Message Exchange */}
              {timeline.messages.length > 0 && (
                <div>
                  <p className="mb-2 font-mono text-[12px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                    Verified Inter-Agent Messages ({timeline.messages.length})
                  </p>
                  <div className="divide-y divide-[var(--border-subtle)] rounded-[5px] border border-[var(--border)] bg-[var(--bg)]">
                    {timeline.messages.map((m) => (
                      <div
                        key={m.message_id}
                        className="flex flex-wrap items-center justify-between gap-2 px-4 py-2"
                      >
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-medium text-[var(--text-primary)]">
                            {m.message_type}
                          </span>
                          <CopyButton value={m.message_id} />
                          <span className="font-mono text-[12px] text-[var(--text-muted)]">
                            {m.signing_key_id}
                          </span>
                        </div>
                        <div className="flex items-center gap-3">
                          <StatusDot
                            tone={m.signature_verified ? "success" : "danger"}
                            label={m.signature_verified ? "Ed25519 Verified" : "Rejected"}
                          />
                          <span className="tabular-nums font-mono text-[12px] text-[var(--text-muted)]">
                            {formatTime(m.timestamp)}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <JsonDisclosure label="Full execution replay JSON" data={timeline} />
            </CardContent>
          </Card>
        )}

        {/* Task History Table */}
        <Card>
          <CardHeader>
            <CardTitle>Task Execution History ({tasks.length})</CardTitle>
            <CardDescription>
              Select any task to replay assignments, messages, outputs, and verification checks in the DAG above
            </CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            {loadingTasks && tasks.length === 0 ? (
              <TableSkeleton rows={4} cols={5} />
            ) : (
              <div className="max-h-[480px] overflow-auto">
                <table className="w-full text-left text-[13.5px]">
                  <thead className="sticky top-0 z-10 bg-[var(--table-head)]">
                    <tr className="border-b border-[var(--border)] font-mono text-[12px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                      <th className="px-4 py-2">Task / ID</th>
                      <th className="px-3 py-2">Domain</th>
                      <th className="px-3 py-2">Status</th>
                      <th className="px-3 py-2">Created (UTC)</th>
                      <th className="px-4 py-2 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {tasks.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="p-4">
                          <EmptyState
                            title="No tasks submitted yet"
                            description="Launch the synthetic supplier disruption analysis above to start a 3-agent run."
                          />
                        </td>
                      </tr>
                    ) : (
                      tasks.map((t) => (
                        <tr key={t.id} className="hover:bg-[var(--surface-hover)]">
                          <td className="px-4 py-2.5">
                            <p className="font-medium text-[var(--text-primary)]">{t.title}</p>
                            <div className="mt-0.5 flex items-center gap-1.5 font-mono text-[12px] text-[var(--text-muted)]">
                              <span>{shortId(t.id, 12)}</span>
                              <CopyButton value={t.id} />
                            </div>
                          </td>
                          <td className="px-3 py-2.5 font-mono text-[var(--text-secondary)]">
                            {t.domain}
                          </td>
                          <td className="px-3 py-2.5">
                            <StatusDot tone={taskTone(t.status)} label={t.status} />
                          </td>
                          <td className="tabular-nums px-3 py-2.5 font-mono text-[12px] text-[var(--text-muted)]">
                            {formatDateTime(t.created_at)}
                          </td>
                          <td className="px-4 py-2.5 text-right">
                            <div className="inline-flex gap-1.5">
                              <Button
                                variant="secondary"
                                size="sm"
                                onClick={() => void inspectTask(t.id)}
                              >
                                Inspect
                              </Button>
                              {canMutate &&
                                !["COMPLETED", "FAILED", "CANCELLED"].includes(t.status) && (
                                  <Button
                                    variant="danger"
                                    size="sm"
                                    onClick={() => setCancelTarget(t)}
                                  >
                                    <Square className="h-3 w-3" strokeWidth={1.5} />
                                    Stop
                                  </Button>
                                )}
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <ConfirmDialog
        open={Boolean(cancelTarget)}
        title={`Cancel "${cancelTarget?.title ?? ""}"?`}
        description="Stops active orchestration checkpoints and records a human cancellation audit entry."
        consequence="Existing partial execution records remain preserved for auditability."
        confirmLabel="Cancel Task"
        danger
        loading={busy}
        onCancel={() => setCancelTarget(null)}
        onConfirm={async () => {
          if (!cancelTarget) return;
          setBusy(true);
          try {
            await api.cancelTask(cancelTarget.id, "Cancelled by operator from Task Orchestration");
            notify("success", "Task cancelled", cancelTarget.title);
            setCancelTarget(null);
            await loadTasks();
          } catch (err) {
            notify("error", "Cancellation failed", err instanceof Error ? err.message : "Error");
          } finally {
            setBusy(false);
          }
        }}
      />
    </AppShell>
  );
}
