"use client";

import { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  Play,
  RefreshCw,
  Search,
  Square,
  Workflow,
  XCircle,
} from "lucide-react";
import { useAuth } from "@/components/auth/auth-provider";
import { AppShell } from "@/components/shell/app-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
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

const LIFECYCLE_STEPS = [
  "PENDING",
  "DISCOVERING",
  "ASSIGNED",
  "IN_PROGRESS",
  "VERIFYING",
  "COMPLETED",
];

function LifecycleStepper({ status }: { status: string }) {
  const failedOrCancelled = status === "FAILED" || status === "CANCELLED";
  const activeIdx = failedOrCancelled
    ? LIFECYCLE_STEPS.indexOf("VERIFYING")
    : LIFECYCLE_STEPS.indexOf(status);

  return (
    <ol className="flex flex-wrap items-center gap-1.5" aria-label="Task lifecycle">
      {LIFECYCLE_STEPS.map((step, idx) => {
        const isLast = step === "COMPLETED";
        const label = isLast && failedOrCancelled ? status : step;
        const complete = !failedOrCancelled && activeIdx > idx;
        const current = activeIdx === idx || (isLast && failedOrCancelled);
        const bad = isLast && failedOrCancelled;
        return (
          <li key={step} className="flex items-center gap-1.5">
            <span
              className={`rounded-[4px] border px-2 py-0.5 font-mono text-[13px] font-medium ${
                bad
                  ? "border-[var(--danger-border)] bg-[var(--danger-soft)] text-[#f87171]"
                  : current
                    ? "border-[var(--accent-border)] bg-[var(--accent-soft)] text-[#60a5fa]"
                    : complete
                      ? "border-[var(--teal-border)] bg-[var(--teal-soft)] text-[#2dd4bf]"
                      : "border-[var(--border)] bg-[var(--bg)] text-[var(--text-muted)]"
              }`}
            >
              {label}
            </span>
            {idx < LIFECYCLE_STEPS.length - 1 && (
              <span className="text-xs text-[var(--text-muted)]">→</span>
            )}
          </li>
        );
      })}
    </ol>
  );
}

interface StreamEntry {
  event: string;
  data: Record<string, unknown>;
  at: string;
}

export default function TasksPage() {
  const { canMutate } = useAuth();
  const { notify } = useToast();
  const [tasks, setTasks] = useState<TaskRecord[]>([]);
  const [title, setTitle] = useState("Analyse hypothetical supplier disruption");
  const [description, setDescription] = useState(
    "Analyse the potential impact of a hypothetical 18-day manufacturing supplier disruption at Kuroda Precision Micro, quantify affected SKUs and revenue at risk, and recommend mitigations."
  );
  const [discoveryResults, setDiscoveryResults] = useState<DiscoveryCandidate[]>([]);
  const [discoveryCacheHit, setDiscoveryCacheHit] = useState(false);
  const [streamEvents, setStreamEvents] = useState<StreamEntry[]>([]);
  const [liveStatus, setLiveStatus] = useState<string>("PENDING");
  const [timeline, setTimeline] = useState<TaskExecutionTimeline | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cancelTarget, setCancelTarget] = useState<TaskRecord | null>(null);
  const [busy, setBusy] = useState(false);

  const loadTasks = useCallback(async () => {
    try {
      setTasks(await api.listTasks());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load tasks.");
    }
  }, []);

  useEffect(() => {
    void loadTasks();
  }, [loadTasks]);

  const handleDiscover = async () => {
    setError(null);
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
    }
  };

  const handleRunTask = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setStreamEvents([]);
    setTimeline(null);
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
          { event, data, at: new Date().toLocaleTimeString() },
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
    try {
      const data = await api.getTaskExecution(taskId);
      setTimeline(data);
      setLiveStatus(data.task.status);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load execution timeline.");
    }
  };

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

  return (
    <AppShell
      title="Task Orchestration"
      subtitle="Autonomous discovery, signed LangGraph execution, and independent deterministic verification"
      actions={
        <Button variant="secondary" size="sm" onClick={() => void loadTasks()}>
          <RefreshCw className="h-3 w-3" />
          Refresh
        </Button>
      }
    >
      <div className="space-y-5">
        {error && <ErrorBanner message={error} onRetry={() => void loadTasks()} />}

        {/* Active Lifecycle Strip */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[6px] border border-[var(--border)] bg-[var(--surface)] px-5 py-3">
          <div className="flex items-center gap-2 text-[13px] font-medium text-[var(--text-secondary)]">
            <Workflow className="h-3.5 w-3.5 text-[var(--accent-text)]" />
            <span>Lifecycle State</span>
          </div>
          <LifecycleStepper status={timeline?.task.status ?? liveStatus} />
        </div>

        {/* Submit + Discovery Row */}
        <div className="grid gap-5 xl:grid-cols-[1.15fr_1fr]">
          <Card>
            <CardHeader>
              <CardTitle>Submit Collaborative Task</CardTitle>
              <CardDescription>
                Executes Research → Risk Analysis → Independent Verification over live SSE
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleRunTask} className="space-y-3 text-xs">
                <div className="space-y-1">
                  <label className="text-[13px] font-medium text-[var(--text-secondary)]">
                    Task Title
                  </label>
                  <input
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    className="h-9 w-full rounded-[5px] border border-[var(--border)] bg-[var(--bg)] px-3 focus:border-[var(--accent-text)] focus:outline-none"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[13px] font-medium text-[var(--text-secondary)]">
                    Objective &amp; Constraints
                  </label>
                  <textarea
                    required
                    rows={4}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    className="w-full rounded-[5px] border border-[var(--border)] bg-[var(--bg)] px-3 py-2.5 leading-5 focus:border-[var(--accent-text)] focus:outline-none"
                  />
                </div>
                <div className="flex flex-wrap gap-2 pt-1">
                  <Button type="button" variant="secondary" onClick={() => void handleDiscover()}>
                    <Search className="h-3.5 w-3.5" />
                    Preview Discovery
                  </Button>
                  {canMutate && (
                    <Button type="submit" disabled={running}>
                      <Play className="h-3.5 w-3.5" />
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
                <CardDescription>0.40 Capability · 0.30 Reputation · 0.15 Avail · 0.15 Perm</CardDescription>
              </div>
              {discoveryCacheHit && <Badge variant="teal">Redis Hit</Badge>}
            </CardHeader>
            <CardContent className="max-h-72 space-y-2.5 overflow-y-auto text-xs">
              {discoveryResults.length === 0 ? (
                <EmptyState
                  icon={Search}
                  title="No discovery query run"
                  description="Preview Discovery to inspect deterministic ranking scores and hard permission eligibility."
                />
              ) : (
                discoveryResults.map((c) => (
                  <div
                    key={c.agent_id}
                    className="rounded-[5px] border border-[var(--border-subtle)] bg-[var(--bg)] p-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-[var(--text-primary)]">{c.name}</span>
                      <div className="flex items-center gap-1.5">
                        <span className="tabular-nums font-mono text-sm font-semibold text-[var(--accent-text)]">
                          {formatScore(c.discovery_score)}
                        </span>
                        <Badge variant={c.eligible ? "success" : "danger"} dot>
                          {c.eligible ? "Eligible" : "Excluded"}
                        </Badge>
                      </div>
                    </div>
                    <div className="mt-2 grid grid-cols-4 gap-2 text-xs text-[var(--text-muted)]">
                      <span>Cap {Math.round(c.capability_match_score)}</span>
                      <span>Rep {Math.round(c.reputation_component)}</span>
                      <span>Avail {Math.round(c.availability_component)}</span>
                      <span>Perm {Math.round(c.permission_component)}</span>
                    </div>
                    <p className="mt-1.5 text-[13px] leading-5 text-[var(--text-secondary)]">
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
              <CardDescription>Real-time events streamed from LangGraph on FastAPI</CardDescription>
            </CardHeader>
            <CardContent className="divide-y divide-[var(--border-subtle)] p-0">
              {streamEvents.map((ev, idx) => (
                <div key={idx} className="space-y-1.5 px-5 py-3 text-xs">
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
                      <span className="font-mono text-[13px] text-[var(--text-secondary)]">
                        {String(ev.data.node ?? ev.data.role ?? ev.data.status ?? "")}
                      </span>
                    </div>
                    <span className="tabular-nums font-mono text-xs text-[var(--text-muted)]">
                      {ev.at}
                    </span>
                  </div>
                  <JsonDisclosure label="Event payload" data={ev.data} />
                </div>
              ))}
            </CardContent>
          </Card>
        )}

        {/* Structured Execution Replay Inspector */}
        {timeline && (
          <Card>
            <CardHeader className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle>Execution Timeline — {timeline.task.title}</CardTitle>
                <CardDescription className="font-mono">
                  {timeline.task.id} · dataset: {timeline.task.dataset_object_key ?? "—"}
                </CardDescription>
              </div>
              <Badge
                variant={
                  timeline.task.status === "COMPLETED"
                    ? "success"
                    : timeline.task.status === "FAILED" || timeline.task.status === "CANCELLED"
                      ? "danger"
                      : "warning"
                }
                dot
              >
                {timeline.task.status}
              </Badge>
            </CardHeader>
            <CardContent className="space-y-5 text-xs">
              {/* Assigned Collaborators */}
              <div>
                <p className="mb-2 font-mono text-[13px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                  Selected Collaborators
                </p>
                <div className="divide-y divide-[var(--border-subtle)] rounded-[5px] border border-[var(--border-subtle)] bg-[var(--bg)]">
                  {timeline.assignments.map((a) => (
                    <div key={`${a.agent_id}-${a.role}`} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
                      <div>
                        <p className="font-medium text-[var(--text-primary)]">
                          {a.name ?? a.handle ?? shortId(a.agent_id)}{" "}
                          <span className="font-mono text-xs text-[var(--teal)]">({a.role})</span>
                        </p>
                        <p className="mt-0.5 text-[13px] text-[var(--text-secondary)]">
                          {a.selection_reason}
                        </p>
                      </div>
                      <Badge variant="accent">Score {formatScore(a.discovery_score)}</Badge>
                    </div>
                  ))}
                </div>
              </div>

              {/* Risk SKU Quantification Table */}
              {riskReport && Array.isArray(riskReport.sku_impacts) && (
                <div>
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <p className="font-mono text-[13px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                      Quantified Operational Impact
                    </p>
                    <div className="flex items-center gap-3 font-mono text-[13px]">
                      <span>Units: <strong>{riskReport.total_units_at_risk}</strong></span>
                      <span>Revenue: <strong>{formatUsd(riskReport.total_revenue_at_risk_usd)}</strong></span>
                      <span>SLA: <strong>{formatUsd(riskReport.total_sla_penalty_usd)}</strong></span>
                    </div>
                  </div>
                  <div className="overflow-x-auto rounded-[5px] border border-[var(--border-subtle)]">
                    <table className="w-full text-left text-[13px]">
                      <thead>
                        <tr className="border-b border-[var(--border)] bg-[var(--bg)] text-xs uppercase tracking-wider text-[var(--text-muted)]">
                          <th className="px-4 py-2">SKU</th>
                          <th className="px-3 py-2.5 text-right">Gap (days)</th>
                          <th className="px-3 py-2.5 text-right">Units at Risk</th>
                          <th className="px-3 py-2.5 text-right">Revenue at Risk</th>
                          <th className="px-3 py-2.5 text-right">SLA Penalty</th>
                          <th className="px-4 py-2.5 text-right">Severity</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-subtle)]">
                        {riskReport.sku_impacts.map((sku) => (
                          <tr key={sku.sku_id}>
                            <td className="px-4 py-2.5 font-mono text-[13px]">{sku.sku_id}</td>
                            <td className="tabular-nums px-3 py-2.5 text-right">{sku.buffer_gap_days}</td>
                            <td className="tabular-nums px-3 py-2.5 text-right">{sku.units_at_risk}</td>
                            <td className="tabular-nums px-3 py-2.5 text-right">{formatUsd(sku.revenue_at_risk_usd)}</td>
                            <td className="tabular-nums px-3 py-2.5 text-right">{formatUsd(sku.sla_penalty_usd)}</td>
                            <td className="px-4 py-2.5 text-right">
                              <Badge variant={sku.severity === "HIGH" ? "danger" : sku.severity === "MEDIUM" ? "warning" : "success"}>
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
                    <p className="font-mono text-[13px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                      Independent Deterministic Verification
                    </p>
                    <Badge variant={ver.status === "PASSED" ? "success" : "danger"} dot>
                      {ver.status} · {formatScore(ver.deterministic_score)}%
                    </Badge>
                  </div>
                  <div className="divide-y divide-[var(--border-subtle)] rounded-[5px] border border-[var(--border-subtle)] bg-[var(--bg)]">
                    {[...ver.passed_checks.map((c) => ({ ...c, ok: true })), ...ver.failed_checks.map((c) => ({ ...c, ok: false }))].map((chk) => (
                      <div key={chk.check_name} className="flex items-start gap-2.5 px-4 py-2.5">
                        {chk.ok ? (
                          <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--success)]" />
                        ) : (
                          <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--danger)]" />
                        )}
                        <div className="min-w-0 flex-1">
                          <p className="font-mono text-[13px] font-medium">{chk.check_name}</p>
                          <p className="text-[13px] text-[var(--text-secondary)]">{chk.detail}</p>
                          <p className="mt-0.5 font-mono text-xs text-[var(--text-muted)]">
                            actual: {chk.actual}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                  {ver.llm_notes && (
                    <p className="mt-2 rounded-[4px] border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-3 py-2.5 text-[13px] text-[var(--text-secondary)]">
                      Secondary Groq note: {ver.llm_notes}
                    </p>
                  )}
                </div>
              ))}

              {/* Signed Message Exchange */}
              {timeline.messages.length > 0 && (
                <div>
                  <p className="mb-2 font-mono text-[13px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                    Verified Inter-Agent Messages ({timeline.messages.length})
                  </p>
                  <div className="divide-y divide-[var(--border-subtle)] rounded-[5px] border border-[var(--border-subtle)] bg-[var(--bg)]">
                    {timeline.messages.map((m) => (
                      <div key={m.message_id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-[13px] font-medium">{m.message_type}</span>
                          <span className="font-mono text-xs text-[var(--text-muted)]">{m.signing_key_id}</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <Badge variant={m.signature_verified ? "teal" : "danger"} dot>
                            {m.signature_verified ? "Ed25519 Verified" : "Rejected"}
                          </Badge>
                          <span className="tabular-nums font-mono text-xs text-[var(--text-muted)]">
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
            <CardDescription>Select any task to replay assignments, messages, outputs, and verification checks</CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[13px]">
                <thead>
                  <tr className="border-b border-[var(--border)] bg-[var(--bg)]/40 text-[13px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                    <th className="px-5 py-2.5">Task</th>
                    <th className="px-3 py-2.5">Domain</th>
                    <th className="px-3 py-2.5">Status</th>
                    <th className="px-3 py-2.5">Created</th>
                    <th className="px-5 py-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {tasks.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-5 py-8 text-center text-[var(--text-muted)]">
                        No tasks submitted yet. Launch the synthetic supplier disruption analysis above.
                      </td>
                    </tr>
                  ) : (
                    tasks.map((t) => (
                      <tr key={t.id} className="hover:bg-[var(--surface-elevated)]/60">
                        <td className="px-5 py-2.5">
                          <p className="font-medium text-[var(--text-primary)]">{t.title}</p>
                          <p className="font-mono text-xs text-[var(--text-muted)]">{shortId(t.id, 12)}</p>
                        </td>
                        <td className="px-3 py-2.5 font-mono text-[13px] text-[var(--text-secondary)]">
                          {t.domain}
                        </td>
                        <td className="px-3 py-2.5">
                          <Badge
                            variant={
                              t.status === "COMPLETED"
                                ? "success"
                                : t.status === "FAILED" || t.status === "CANCELLED"
                                  ? "danger"
                                  : "warning"
                            }
                            dot
                          >
                            {t.status}
                          </Badge>
                        </td>
                        <td className="tabular-nums px-3 py-2.5 font-mono text-xs text-[var(--text-muted)]">
                          {formatDateTime(t.created_at)}
                        </td>
                        <td className="px-5 py-2.5 text-right">
                          <div className="inline-flex gap-1.5">
                            <Button variant="secondary" size="sm" onClick={() => void inspectTask(t.id)}>
                              Inspect
                            </Button>
                            {canMutate && !["COMPLETED", "FAILED", "CANCELLED"].includes(t.status) && (
                              <Button variant="danger" size="sm" onClick={() => setCancelTarget(t)}>
                                <Square className="h-3 w-3" />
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
