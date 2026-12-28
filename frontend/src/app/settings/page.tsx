"use client";

import { useCallback, useEffect, useState } from "react";
import { OctagonX, PlayCircle, RefreshCw } from "lucide-react";
import { useAuth } from "@/components/auth/auth-provider";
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
import { DataLoader, TableSkeleton } from "@/components/ui/data-loader";
import { EmptyState, ErrorBanner } from "@/components/ui/empty-state";
import { useToast } from "@/components/ui/toast";
import {
  api,
  type HealthResponse,
  type LLMStatusResponse,
  type LLMUsageItem,
} from "@/lib/api";
import { formatDateTime } from "@/lib/format";

export default function SettingsPage() {
  const { canMutate, isAdmin } = useAuth();
  const { notify } = useToast();
  const [emergencyStop, setEmergencyStop] = useState(false);
  const [reason, setReason] = useState("Operator emergency halt requested");
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [llmStatus, setLlmStatus] = useState<LLMStatusResponse | null>(null);
  const [usage, setUsage] = useState<LLMUsageItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [ns, h, ls, lu] = await Promise.all([
        api.networkState(),
        api.health(),
        api.llmStatus(),
        api.llmUsage(),
      ]);
      setEmergencyStop(ns.emergency_stop);
      setHealth(h);
      setLlmStatus(ls);
      setUsage(lu);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load control settings.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleToggleStop = async () => {
    setBusy(true);
    try {
      if (emergencyStop) {
        await api.resumeNetwork();
        notify("success", "Network resumed", "Task assignment re-enabled across AgentMesh.");
      } else {
        await api.emergencyStop(reason);
        notify("info", "Emergency stop activated", "Active tasks halted and new assignments blocked.");
      }
      setConfirmOpen(false);
      await load();
    } catch (err) {
      notify("error", "Control action failed", err instanceof Error ? err.message : "Error");
    } finally {
      setBusy(false);
    }
  };

  const serviceTone = (ok: boolean | undefined): "success" | "danger" | "neutral" => {
    if (ok === true) return "success";
    if (ok === false) return "danger";
    return "neutral";
  };

  const providers = llmStatus ? Object.values(llmStatus.providers) : [];
  const routingEntries = llmStatus ? Object.entries(llmStatus.routing) : [];

  return (
    <AppShell
      title="Settings & Control"
      subtitle="Global kill switch, infrastructure diagnostics, LLM provider routing, and cache telemetry"
      loading={loading}
      actions={
        <Button variant="secondary" size="sm" onClick={() => void load()} disabled={loading}>
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} strokeWidth={1.5} />
          Refresh
        </Button>
      }
    >
      <div className="space-y-4">
        {error && <ErrorBanner message={error} onRetry={() => void load()} />}

        {/* Global Emergency Stop */}
        <Card className={emergencyStop ? "border-[var(--danger-border)]" : ""}>
          <CardHeader className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle>Global Emergency Stop</CardTitle>
              <CardDescription className="font-mono">
                PostgreSQL state mirrored to Redis · app:agentmesh:control:emergency_stop
              </CardDescription>
            </div>
            <StatusDot
              tone={emergencyStop ? "danger" : "success"}
              label={emergencyStop ? "STOP ACTIVE" : "OPERATIONAL"}
            />
          </CardHeader>
          <CardContent className="flex flex-wrap items-end gap-3 text-[13.5px]">
            {!emergencyStop && (
              <div className="min-w-[260px] max-w-md flex-1 space-y-1">
                <label htmlFor="stop-reason" className="text-[12px] font-medium text-[var(--text-secondary)]">
                  Intervention reason
                </label>
                <input
                  id="stop-reason"
                  name="reason"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  className="h-9 w-full rounded-[5px] border border-[var(--border)] bg-[var(--bg)] px-2.5 focus:border-[var(--accent-text)] focus:outline-none"
                />
              </div>
            )}
            {!emergencyStop && canMutate && (
              <Button variant="danger" size="sm" onClick={() => setConfirmOpen(true)}>
                <OctagonX className="h-3.5 w-3.5" strokeWidth={1.5} />
                Activate Emergency Stop
              </Button>
            )}
            {emergencyStop && isAdmin && (
              <Button size="sm" onClick={() => setConfirmOpen(true)}>
                <PlayCircle className="h-3.5 w-3.5" strokeWidth={1.5} />
                Resume Network
              </Button>
            )}
          </CardContent>
        </Card>

        {/* Infrastructure Health (relocated from Overview for operator diagnostics) */}
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <div>
              <CardTitle>Infrastructure Health</CardTitle>
              <CardDescription>Live readiness probes from FastAPI</CardDescription>
            </div>
            <StatusDot
              tone={!health ? "neutral" : health.status === "ok" ? "success" : "warning"}
              label={!health ? "Checking" : health.status === "ok" ? "Healthy" : "Degraded"}
            />
          </CardHeader>
          <CardContent className="p-0">
            <div className="grid divide-y divide-[var(--border-subtle)] md:grid-cols-3 md:divide-x md:divide-y-0">
              <div className="flex items-center justify-between gap-3 px-4 py-3 text-[13.5px]">
                <div className="min-w-0">
                  <p className="font-medium text-[var(--text-primary)]">Neon PostgreSQL</p>
                  <p className="truncate font-mono text-[12px] text-[var(--text-muted)]">
                    {health?.services.postgres.database ?? health?.services.postgres.host ?? "—"}
                  </p>
                </div>
                <StatusDot
                  tone={serviceTone(health?.services.postgres.ok)}
                  label={
                    health?.services.postgres.ok
                      ? "Connected"
                      : health?.services.postgres.status ?? "—"
                  }
                />
              </div>
              <div className="flex items-center justify-between gap-3 px-4 py-3 text-[13.5px]">
                <div className="min-w-0">
                  <p className="font-medium text-[var(--text-primary)]">Object Storage</p>
                  <p className="truncate font-mono text-[12px] text-[var(--text-muted)]">
                    bucket:{health?.services.object_storage.bucket ?? "—"}
                  </p>
                </div>
                <StatusDot
                  tone={serviceTone(health?.services.object_storage.ok)}
                  label={
                    health?.services.object_storage.ok
                      ? "Connected"
                      : health?.services.object_storage.status ?? "—"
                  }
                />
              </div>
              <div className="flex items-center justify-between gap-3 px-4 py-3 text-[13.5px]">
                <div className="min-w-0">
                  <p className="font-medium text-[var(--text-primary)]">Redis Cache</p>
                  <p className="truncate font-mono text-[12px] text-[var(--text-muted)]">
                    {health?.services.redis.host ?? "—"} · appuser ACL
                  </p>
                </div>
                <StatusDot
                  tone={serviceTone(health?.services.redis.ok)}
                  label={
                    health?.services.redis.ok
                      ? "Connected"
                      : health?.services.redis.status ?? "—"
                  }
                />
              </div>
            </div>

            <div className="border-t border-[var(--border)] bg-[var(--bg)]/50 px-4 py-3">
              <p className="font-mono text-[12px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                Configured Model Routing
              </p>
              <dl className="mt-2.5 grid gap-x-10 gap-y-2.5 font-mono text-[12px] sm:grid-cols-2">
                <div className="flex items-center justify-between gap-4 rounded-[4px] border border-[var(--border-subtle)] bg-[var(--surface)] px-3 py-2">
                  <dt className="shrink-0 text-[var(--text-secondary)]">Groq (classify / verify)</dt>
                  <dd className="truncate text-[var(--text-primary)]">
                    {health?.services.llm_providers.groq.model ?? "—"}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-4 rounded-[4px] border border-[var(--border-subtle)] bg-[var(--surface)] px-3 py-2">
                  <dt className="shrink-0 text-[var(--text-secondary)]">Gemini (research / risk)</dt>
                  <dd className="truncate text-[var(--text-primary)]">
                    {health?.services.llm_providers.gemini.model ?? "—"}
                  </dd>
                </div>
              </dl>
            </div>
          </CardContent>
        </Card>

        {/* Provider Status + Routing Matrix */}
        <div className="grid gap-4 xl:grid-cols-[1fr_1.3fr]">
          <Card>
            <CardHeader>
              <CardTitle>Provider Endpoints</CardTitle>
              <CardDescription>
                API keys remain strictly server-side; models loaded from environment
              </CardDescription>
            </CardHeader>
            <CardContent className="p-0">
              {loading && providers.length === 0 ? (
                <DataLoader compact label="Probing LLM endpoints…" />
              ) : providers.length === 0 ? (
                <div className="p-4">
                  <EmptyState
                    title="No provider telemetry"
                    description="Verify backend LLM configuration and retry."
                  />
                </div>
              ) : (
                <div className="divide-y divide-[var(--border-subtle)]">
                  {providers.map((p) => (
                    <div
                      key={p.provider}
                      className="flex items-center justify-between gap-3 px-4 py-3 text-[13.5px]"
                    >
                      <div className="min-w-0">
                        <p className="font-medium capitalize text-[var(--text-primary)]">
                          {p.provider}
                        </p>
                        <p className="truncate font-mono text-[12px] text-[var(--text-muted)]">
                          {p.model}
                        </p>
                      </div>
                      <StatusDot
                        tone={p.ok ? "success" : "danger"}
                        label={p.ok ? "Reachable" : p.error ?? "Unavailable"}
                      />
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Operation Routing Policy</CardTitle>
              <CardDescription>
                Transient-only fallback between Groq and Gemini on 429 / 5xx / timeout
              </CardDescription>
            </CardHeader>
            <CardContent className="p-0">
              {loading && routingEntries.length === 0 ? (
                <TableSkeleton rows={4} cols={2} />
              ) : (
                <table className="w-full text-left text-[13.5px]">
                  <thead className="bg-[var(--table-head)]">
                    <tr className="border-b border-[var(--border)] font-mono text-[12px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                      <th className="px-4 py-2">Operation</th>
                      <th className="px-4 py-2 text-right">Primary Provider</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {routingEntries.map(([op, prov]) => (
                      <tr key={op} className="hover:bg-[var(--surface-hover)]">
                        <td className="px-4 py-2.5 font-mono text-[var(--text-primary)]">{op}</td>
                        <td className="px-4 py-2.5 text-right">
                          <Badge variant={prov === "gemini" ? "accent" : "neutral"}>{prov}</Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </CardContent>
          </Card>
        </div>

        {/* LLM Usage Log Table */}
        <Card>
          <CardHeader>
            <CardTitle>LLM Usage &amp; Cache Telemetry ({usage.length})</CardTitle>
            <CardDescription>
              Reported token usage (explicitly marks unavailable when omitted by provider) and Redis cache hits
            </CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            {loading && usage.length === 0 ? (
              <TableSkeleton rows={5} cols={6} />
            ) : (
              <div className="max-h-[480px] overflow-x-auto overflow-y-auto">
                <table className="w-full min-w-[720px] text-left text-[13.5px]">
                  <thead className="sticky top-0 z-10 bg-[var(--table-head)]">
                    <tr className="border-b border-[var(--border)] text-[12px] font-medium text-[var(--text-muted)]">
                      <th className="px-4 py-2">Operation</th>
                      <th className="px-3 py-2">Provider / Model</th>
                      <th className="px-3 py-2 text-right">Tokens (in / out)</th>
                      <th className="px-3 py-2 text-right">Latency</th>
                      <th className="px-3 py-2">Outcome</th>
                      <th className="px-4 py-2 text-right">UTC</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {usage.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="p-4">
                          <EmptyState
                            title="No LLM calls logged yet"
                            description="Run a collaborative task to record provider latency, tokens, and Redis cache hits."
                          />
                        </td>
                      </tr>
                    ) : (
                      usage.map((u) => (
                        <tr key={u.id} className="hover:bg-[var(--surface-hover)]">
                          <td className="px-4 py-2.5 font-mono text-[var(--text-primary)]">
                            {u.operation}
                          </td>
                          <td className="px-3 py-2.5 font-mono text-[12px] text-[var(--text-secondary)]">
                            {u.provider} / {u.model}
                          </td>
                          <td className="tabular-nums px-3 py-2.5 text-right font-mono">
                            {u.input_tokens ?? "unavailable"} / {u.output_tokens ?? "unavailable"}
                          </td>
                          <td className="tabular-nums px-3 py-2.5 text-right font-mono">
                            {u.latency_ms} ms
                          </td>
                          <td className="px-3 py-2.5">
                            {u.cache_hit ? (
                              <Badge variant="neutral">cache:hit</Badge>
                            ) : u.error_status ? (
                              <Badge variant="danger">{u.error_status}</Badge>
                            ) : (
                              <StatusDot tone="success" label="OK" />
                            )}
                          </td>
                          <td className="tabular-nums px-4 py-2.5 text-right font-mono text-[12px] whitespace-nowrap text-[var(--text-muted)]">
                            {formatDateTime(u.created_at)}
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
        open={confirmOpen}
        title={emergencyStop ? "Resume AgentMesh Network?" : "Activate Global Emergency Stop?"}
        description={
          emergencyStop
            ? "Clear the emergency stop state in PostgreSQL and Redis."
            : "Halt network task execution immediately."
        }
        consequence={
          emergencyStop
            ? "Operators will again be able to create and execute collaborative tasks."
            : "All pending and active tasks will be marked CANCELLED, new task requests will return HTTP 423 Locked, and a critical security intervention will be logged."
        }
        confirmLabel={emergencyStop ? "Resume Network" : "Stop All Execution"}
        danger={!emergencyStop}
        loading={busy}
        onCancel={() => setConfirmOpen(false)}
        onConfirm={() => void handleToggleStop()}
      />
    </AppShell>
  );
}
