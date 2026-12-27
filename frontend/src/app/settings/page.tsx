"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertOctagon, Cpu, PlayCircle, RefreshCw } from "lucide-react";
import { useAuth } from "@/components/auth/auth-provider";
import { AppShell } from "@/components/shell/app-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { ErrorBanner } from "@/components/ui/empty-state";
import { useToast } from "@/components/ui/toast";
import { api, type LLMStatusResponse, type LLMUsageItem } from "@/lib/api";
import { formatDateTime } from "@/lib/format";

export default function SettingsPage() {
  const { canMutate, isAdmin } = useAuth();
  const { notify } = useToast();
  const [emergencyStop, setEmergencyStop] = useState(false);
  const [reason, setReason] = useState("Operator emergency halt requested");
  const [llmStatus, setLlmStatus] = useState<LLMStatusResponse | null>(null);
  const [usage, setUsage] = useState<LLMUsageItem[]>([]);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [ns, ls, lu] = await Promise.all([
        api.networkState(),
        api.llmStatus(),
        api.llmUsage(),
      ]);
      setEmergencyStop(ns.emergency_stop);
      setLlmStatus(ls);
      setUsage(lu);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load control settings.");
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

  const providers = llmStatus ? Object.values(llmStatus.providers) : [];
  const routingEntries = llmStatus ? Object.entries(llmStatus.routing) : [];

  return (
    <AppShell
      title="Settings & Human Control"
      subtitle="Global kill switch, LLM provider routing matrix, and real token/cache telemetry"
      actions={
        <Button variant="secondary" size="sm" onClick={() => void load()}>
          <RefreshCw className="h-3 w-3" />
          Refresh
        </Button>
      }
    >
      <div className="space-y-5">
        {error && <ErrorBanner message={error} onRetry={() => void load()} />}

        {/* Global Emergency Stop */}
        <Card className={emergencyStop ? "border-[var(--danger-border)]" : ""}>
          <CardHeader className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle>Global Emergency Stop</CardTitle>
              <CardDescription>
                Backend-enforced kill switch stored in PostgreSQL and mirrored to Redis (app:agentmesh:control:emergency_stop)
              </CardDescription>
            </div>
            <Badge variant={emergencyStop ? "danger" : "teal"} dot>
              {emergencyStop ? "STOP ACTIVE" : "OPERATIONAL"}
            </Badge>
          </CardHeader>
          <CardContent className="flex flex-wrap items-end gap-3 text-xs">
            {!emergencyStop && (
              <div className="min-w-[260px] flex-1 max-w-md space-y-1">
                <label className="text-[13px] font-medium text-[var(--text-secondary)]">
                  Intervention Reason
                </label>
                <input
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  className="h-9 w-full rounded-[5px] border border-[var(--border)] bg-[var(--bg)] px-3 focus:border-[var(--accent-text)] focus:outline-none"
                />
              </div>
            )}
            {!emergencyStop && canMutate && (
              <Button variant="danger" className="h-9" onClick={() => setConfirmOpen(true)}>
                <AlertOctagon className="h-3.5 w-3.5" />
                Activate Emergency Stop
              </Button>
            )}
            {emergencyStop && isAdmin && (
              <Button className="h-9" onClick={() => setConfirmOpen(true)}>
                <PlayCircle className="h-3.5 w-3.5" />
                Resume Network
              </Button>
            )}
          </CardContent>
        </Card>

        {/* Provider Status + Routing Matrix */}
        <div className="grid gap-5 xl:grid-cols-[1fr_1.3fr]">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Cpu className="h-4 w-4 text-[var(--accent-text)]" />
                Provider Endpoints
              </CardTitle>
              <CardDescription>API keys remain strictly server-side; models loaded from environment</CardDescription>
            </CardHeader>
            <CardContent className="divide-y divide-[var(--border-subtle)] p-0">
              {providers.length === 0 ? (
                <p className="px-5 py-6 text-xs text-[var(--text-muted)]">Checking providers…</p>
              ) : (
                providers.map((p) => (
                  <div key={p.provider} className="flex items-center justify-between px-5 py-3.5 text-xs">
                    <div>
                      <p className="font-medium capitalize text-[var(--text-primary)]">{p.provider}</p>
                      <p className="font-mono text-xs text-[var(--text-muted)]">{p.model}</p>
                    </div>
                    <Badge variant={p.ok ? "success" : "danger"} dot>
                      {p.ok ? "Reachable" : p.error ?? "Unavailable"}
                    </Badge>
                  </div>
                ))
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Operation Routing Policy</CardTitle>
              <CardDescription>Transient-only fallback between Groq and Gemini on 429/5xx/timeout</CardDescription>
            </CardHeader>
            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-[13px]">
                  <thead>
                    <tr className="border-b border-[var(--border)] bg-[var(--bg)]/40 text-[13px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                      <th className="px-5 py-2">Operation</th>
                      <th className="px-5 py-2.5 text-right">Primary Provider</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {routingEntries.map(([op, prov]) => (
                      <tr key={op}>
                        <td className="px-5 py-2.5 font-mono text-[13px] text-[var(--text-primary)]">{op}</td>
                        <td className="px-5 py-2.5 text-right">
                          <Badge variant={prov === "gemini" ? "accent" : "teal"}>{prov}</Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* LLM Usage Log Table */}
        <Card>
          <CardHeader>
            <CardTitle>LLM Usage &amp; Cache Telemetry ({usage.length})</CardTitle>
            <CardDescription>
              Reported token usage (explicitly shows unavailable when omitted by provider) and Redis cache hits
            </CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[13px]">
                <thead>
                  <tr className="border-b border-[var(--border)] bg-[var(--bg)]/40 text-[13px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                    <th className="px-5 py-2.5">Operation</th>
                    <th className="px-3 py-2.5">Provider / Model</th>
                    <th className="px-3 py-2.5 text-right">Tokens (in / out)</th>
                    <th className="px-3 py-2.5 text-right">Latency</th>
                    <th className="px-3 py-2.5">Outcome</th>
                    <th className="px-5 py-2.5 text-right">Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {usage.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-5 py-8 text-center text-[var(--text-muted)]">
                        No LLM calls logged yet. Run a collaborative task to record usage and cache hits.
                      </td>
                    </tr>
                  ) : (
                    usage.map((u) => (
                      <tr key={u.id} className="hover:bg-[var(--surface-elevated)]/50">
                        <td className="px-5 py-2.5 font-mono text-[13px]">{u.operation}</td>
                        <td className="px-3 py-2.5 font-mono text-xs text-[var(--text-secondary)]">
                          {u.provider} / {u.model}
                        </td>
                        <td className="tabular-nums px-3 py-2.5 text-right font-mono text-[13px]">
                          {u.input_tokens ?? "unavailable"} / {u.output_tokens ?? "unavailable"}
                        </td>
                        <td className="tabular-nums px-3 py-2.5 text-right font-mono text-[13px]">
                          {u.latency_ms} ms
                        </td>
                        <td className="px-3 py-2">
                          {u.cache_hit ? (
                            <Badge variant="teal">Cache Hit</Badge>
                          ) : u.error_status ? (
                            <Badge variant="danger">{u.error_status}</Badge>
                          ) : (
                            <Badge variant="success">OK</Badge>
                          )}
                        </td>
                        <td className="tabular-nums px-5 py-2.5 text-right font-mono text-xs text-[var(--text-muted)]">
                          {formatDateTime(u.created_at)}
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
