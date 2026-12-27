"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  Database,
  HardDrive,
  RefreshCw,
  Server,
  ShieldAlert,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { AppShell } from "@/components/shell/app-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { EmptyState, ErrorBanner } from "@/components/ui/empty-state";
import { Skeleton, TableSkeleton } from "@/components/ui/skeleton";
import {
  api,
  type AuditLogItem,
  type HealthResponse,
  type NetworkStats,
  type SecurityEventItem,
} from "@/lib/api";
import { formatRelative, formatScore, formatTime } from "@/lib/format";

export default function OverviewPage() {
  const [stats, setStats] = useState<NetworkStats | null>(null);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [alerts, setAlerts] = useState<SecurityEventItem[]>([]);
  const [audits, setAudits] = useState<AuditLogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [s, h, ev, al] = await Promise.all([
        api.stats(),
        api.health(),
        api.securityEvents(),
        api.auditLogs(),
      ]);
      setStats(s);
      setHealth(h);
      setAlerts(ev.slice(0, 6));
      setAudits(al.slice(0, 8));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load operational overview.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const metrics = [
    {
      label: "Registered Agents",
      value: stats?.total_agents,
      meta: `${stats?.active_agents ?? 0} available`,
    },
    {
      label: "Suspended",
      value: stats?.suspended_agents,
      meta: "Blocked from discovery",
      tone: (stats?.suspended_agents ?? 0) > 0 ? "text-[#f87171]" : undefined,
    },
    {
      label: "Running Tasks",
      value: stats?.running_tasks,
      meta: "Active lifecycle states",
    },
    {
      label: "Completed",
      value: stats?.completed_tasks,
      meta: "Independently verified",
      tone: (stats?.completed_tasks ?? 0) > 0 ? "text-[#4ade80]" : undefined,
    },
    {
      label: "Failed / Halted",
      value: stats ? stats.failed_tasks + stats.cancelled_tasks : undefined,
      meta: `${stats?.cancelled_tasks ?? 0} cancelled`,
    },
    {
      label: "Avg Network Trust",
      value: stats ? formatScore(stats.average_reputation) : undefined,
      meta: "0–100 ledger baseline",
    },
    {
      label: "Security Events",
      value: stats?.security_incidents,
      meta: "Recorded & audited",
      tone: (stats?.security_incidents ?? 0) > 0 ? "text-[#fbbf24]" : undefined,
    },
  ];

  const chartData = (stats?.agent_reputation_breakdown ?? []).slice(0, 10).map((a) => ({
    name: a.handle,
    score: a.reputation_score,
    status: a.status,
    isTest: a.is_test_account,
  }));

  return (
    <AppShell
      title="Overview"
      subtitle="Operational posture, trust distribution, and infrastructure telemetry"
      actions={
        <>
          {stats?.cache_hit && <Badge variant="teal">Stats cached</Badge>}
          <Button variant="secondary" size="sm" onClick={() => void loadAll()} disabled={loading}>
            <RefreshCw className={`h-3 w-3 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        {error && <ErrorBanner message={error} onRetry={() => void loadAll()} />}

        {/* Unified hairline metric strip instead of 7 disconnected mini-cards */}
        <section
          aria-label="Key operational metrics"
          className="grid grid-cols-2 divide-x divide-y divide-[var(--border)] overflow-hidden rounded-[6px] border border-[var(--border)] bg-[var(--surface)] sm:grid-cols-4 lg:grid-cols-7 lg:divide-y-0"
        >
          {metrics.map((m) => (
            <div key={m.label} className="px-4 py-3.5">
              <p className="text-[11px] font-medium text-[var(--text-secondary)]">{m.label}</p>
              {loading && !stats ? (
                <Skeleton className="mt-2 h-6 w-12" />
              ) : (
                <p
                  className={`tabular-nums mt-1.5 text-[20px] font-semibold tracking-[-0.02em] ${m.tone ?? "text-[var(--text-primary)]"}`}
                >
                  {m.value ?? "—"}
                </p>
              )}
              <p className="mt-1 text-[10px] text-[var(--text-muted)]">{m.meta}</p>
            </div>
          ))}
        </section>

        {/* Primary row: Reputation distribution + Infrastructure health */}
        <div className="grid gap-5 xl:grid-cols-[1.65fr_1fr]">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-2">
              <div>
                <CardTitle>Agent Trust Distribution</CardTitle>
                <CardDescription>
                  Authoritative scores computed by backend verification ledger (teal = active, muted = test, red = suspended)
                </CardDescription>
              </div>
              <Link
                href="/reputation"
                className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--accent)] hover:underline"
              >
                Ledger
                <ArrowUpRight className="h-3 w-3" />
              </Link>
            </CardHeader>
            <CardContent className="h-72 pt-4">
              {loading && !stats ? (
                <Skeleton className="h-full w-full" />
              ) : chartData.length === 0 ? (
                <EmptyState
                  icon={Server}
                  title="No agents registered yet"
                  description="Register agents in the Registry or run the seed script to populate the three core collaborative agents."
                  actionLabel="Open Registry"
                  onAction={() => {
                    window.location.href = "/registry";
                  }}
                />
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData} margin={{ top: 8, right: 12, left: -12, bottom: 16 }}>
                    <CartesianGrid strokeDasharray="2 4" stroke="#1c2633" vertical={false} />
                    <XAxis
                      dataKey="name"
                      tick={{ fill: "#94a3b8", fontSize: 10 }}
                      axisLine={{ stroke: "#273444" }}
                      tickLine={false}
                      interval={0}
                      angle={-15}
                      textAnchor="end"
                    />
                    <YAxis
                      domain={[0, 100]}
                      tick={{ fill: "#64748b", fontSize: 10 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      cursor={{ fill: "rgba(59,130,246,0.06)" }}
                      contentStyle={{
                        backgroundColor: "#161f2b",
                        border: "1px solid #273444",
                        borderRadius: "5px",
                        fontSize: "11px",
                        color: "#e5eaf0",
                      }}
                    />
                    <Bar dataKey="score" radius={[3, 3, 0, 0]} maxBarSize={38}>
                      {chartData.map((entry) => (
                        <Cell
                          key={entry.name}
                          fill={
                            entry.status === "suspended"
                              ? "#ef4444"
                              : entry.isTest
                                ? "#475569"
                                : "#14b8a6"
                          }
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <div>
                <CardTitle>Infrastructure Health</CardTitle>
                <CardDescription>Live probes from backend readiness checks</CardDescription>
              </div>
              <Badge variant={health?.status === "ok" ? "success" : "warning"} dot>
                {health ? (health.status === "ok" ? "Healthy" : "Degraded") : "Checking"}
              </Badge>
            </CardHeader>
            <CardContent className="divide-y divide-[var(--border-subtle)] p-0">
              <div className="flex items-center justify-between px-5 py-3 text-xs">
                <div className="flex items-center gap-2.5">
                  <Database className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                  <div>
                    <p className="font-medium text-[var(--text-primary)]">Neon PostgreSQL</p>
                    <p className="font-mono text-[10px] text-[var(--text-muted)]">
                      {health?.services.postgres.database ?? health?.services.postgres.host ?? "—"}
                    </p>
                  </div>
                </div>
                <Badge variant={health?.services.postgres.ok ? "success" : "danger"} dot>
                  {health?.services.postgres.ok ? "Connected" : health?.services.postgres.status ?? "—"}
                </Badge>
              </div>
              <div className="flex items-center justify-between px-5 py-3 text-xs">
                <div className="flex items-center gap-2.5">
                  <HardDrive className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                  <div>
                    <p className="font-medium text-[var(--text-primary)]">Object Storage</p>
                    <p className="font-mono text-[10px] text-[var(--text-muted)]">
                      bucket: {health?.services.object_storage.bucket ?? "—"}
                    </p>
                  </div>
                </div>
                <Badge variant={health?.services.object_storage.ok ? "success" : "danger"} dot>
                  {health?.services.object_storage.ok
                    ? "Ready"
                    : health?.services.object_storage.status ?? "—"}
                </Badge>
              </div>
              <div className="flex items-center justify-between px-5 py-3 text-xs">
                <div className="flex items-center gap-2.5">
                  <Server className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                  <div>
                    <p className="font-medium text-[var(--text-primary)]">Redis Cache</p>
                    <p className="font-mono text-[10px] text-[var(--text-muted)]">
                      {health?.services.redis.host ?? "—"} · appuser ACL
                    </p>
                  </div>
                </div>
                <Badge variant={health?.services.redis.ok ? "success" : "danger"} dot>
                  {health?.services.redis.ok ? "Connected" : "Error"}
                </Badge>
              </div>
              <div className="space-y-1.5 px-5 py-3.5 text-[11px]">
                <p className="font-mono text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                  Configured Model Routing
                </p>
                <div className="flex items-center justify-between">
                  <span className="text-[var(--text-secondary)]">Groq (classify / verify)</span>
                  <span className="font-mono text-[var(--text-primary)]">
                    {health?.services.llm_providers.groq.model ?? "—"}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[var(--text-secondary)]">Gemini (research / risk)</span>
                  <span className="font-mono text-[var(--text-primary)]">
                    {health?.services.llm_providers.gemini.model ?? "—"}
                  </span>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Secondary row: Tabular Security Events + Activity Feed */}
        <div className="grid gap-5 xl:grid-cols-[1.3fr_1fr]">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <div>
                <CardTitle>Recent Security Events</CardTitle>
                <CardDescription>Blocked identity, review, permission, and output violations</CardDescription>
              </div>
              <Link
                href="/security"
                className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--accent)] hover:underline"
              >
                Security Center
                <ArrowUpRight className="h-3 w-3" />
              </Link>
            </CardHeader>
            <CardContent className="p-0">
              {loading && alerts.length === 0 ? (
                <div className="p-5">
                  <TableSkeleton rows={4} cols={4} />
                </div>
              ) : alerts.length === 0 ? (
                <div className="p-5">
                  <EmptyState
                    icon={ShieldAlert}
                    title="No security incidents recorded"
                    description="Run impersonation, fake-review, or bad-work simulations in Security Center to validate network defenses."
                  />
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-[var(--border)] bg-[var(--bg)]/40 text-[10px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                        <th className="px-5 py-2">Event</th>
                        <th className="px-3 py-2">Severity</th>
                        <th className="px-3 py-2">Summary</th>
                        <th className="px-5 py-2 text-right">Time</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-subtle)]">
                      {alerts.map((ev) => (
                        <tr key={ev.id} className="hover:bg-[var(--surface-elevated)]/60">
                          <td className="px-5 py-2.5 font-mono text-[11px] font-medium whitespace-nowrap text-[var(--text-primary)]">
                            {ev.event_type}
                          </td>
                          <td className="px-3 py-2.5">
                            <Badge
                              variant={
                                ev.severity === "CRITICAL" || ev.severity === "HIGH"
                                  ? "danger"
                                  : "warning"
                              }
                            >
                              {ev.severity}
                            </Badge>
                          </td>
                          <td className="max-w-xs truncate px-3 py-2.5 text-[11px] text-[var(--text-secondary)]">
                            {ev.summary}
                          </td>
                          <td className="tabular-nums px-5 py-2.5 text-right font-mono text-[10px] whitespace-nowrap text-[var(--text-muted)]">
                            {formatRelative(ev.created_at)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <div>
                <CardTitle>Collaboration &amp; Audit Activity</CardTitle>
                <CardDescription>Latest human, agent, and system actions</CardDescription>
              </div>
              <Link
                href="/audit"
                className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--accent)] hover:underline"
              >
                Full log
                <ArrowUpRight className="h-3 w-3" />
              </Link>
            </CardHeader>
            <CardContent className="divide-y divide-[var(--border-subtle)] p-0">
              {audits.length === 0 ? (
                <p className="px-5 py-8 text-center text-xs text-[var(--text-muted)]">
                  No audit entries recorded yet.
                </p>
              ) : (
                audits.map((log) => (
                  <div
                    key={log.id}
                    className="flex items-center justify-between gap-3 px-5 py-2.5 text-xs hover:bg-[var(--surface-elevated)]/50"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-mono text-[11px] font-medium text-[var(--text-primary)]">
                        {log.action}
                      </p>
                      <p className="truncate text-[10px] text-[var(--text-muted)]">
                        {log.actor_type} · {log.actor_id ?? "system"} · {log.entity_type}
                      </p>
                    </div>
                    <span className="tabular-nums shrink-0 font-mono text-[10px] text-[var(--text-muted)]">
                      {formatTime(log.created_at)}
                    </span>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </AppShell>
  );
}
