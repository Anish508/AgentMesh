"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, RefreshCw } from "lucide-react";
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
import { Badge, StatusDot } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  DataLoader,
  MetricStripSkeleton,
  TableSkeleton,
} from "@/components/ui/data-loader";
import { EmptyState, ErrorBanner } from "@/components/ui/empty-state";
import {
  api,
  type AuditLogItem,
  type HealthResponse,
  type NetworkStats,
  type SecurityEventItem,
} from "@/lib/api";
import { formatRelative, formatScore, formatTime } from "@/lib/format";

interface ChartEntry {
  name: string;
  fullName: string;
  score: number;
  status: string;
  isTest: boolean;
}

function TrustTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{ payload: ChartEntry }>;
}) {
  if (!active || !payload?.length) return null;
  const d = payload[0].payload;
  const tone =
    d.status === "suspended"
      ? "danger"
      : d.status === "available"
        ? "success"
        : "warning";

  return (
    <div className="rounded-[6px] border border-[var(--border-strong)] bg-[#111113] px-3 py-2 text-xs">
      <p className="font-mono font-medium text-[#ededef]">{d.name}</p>
      <p className="text-[11px] text-[#8b8b93]">{d.fullName}</p>
      <div className="mt-2 space-y-1 border-t border-[#1e1e22] pt-1.5">
        <div className="flex items-center justify-between gap-4">
          <span className="text-[#8b8b93]">Reputation</span>
          <span className="tabular-nums font-mono font-medium text-[#ededef]">
            {formatScore(d.score)} / 100
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-[#8b8b93]">Status</span>
          <StatusDot tone={tone} label={d.status} />
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-[#8b8b93]">Type</span>
          <span className="font-mono text-[11px] text-[#ededef]">
            {d.isTest ? "Simulation" : "Production"}
          </span>
        </div>
      </div>
    </div>
  );
}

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
      tone: (stats?.completed_tasks ?? 0) > 0 ? "text-[#34d399]" : undefined,
    },
    {
      label: "Failed / Halted",
      value: stats ? stats.failed_tasks + stats.cancelled_tasks : undefined,
      meta: `${stats?.cancelled_tasks ?? 0} cancelled`,
    },
    {
      label: "Avg Trust Score",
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

  const chartData: ChartEntry[] = (stats?.agent_reputation_breakdown ?? [])
    .slice(0, 10)
    .map((a) => ({
      name: a.handle.length > 16 ? `${a.handle.slice(0, 14)}…` : a.handle,
      fullName: a.name,
      score: a.reputation_score,
      status: a.status,
      isTest: a.is_test_account,
    }));

  const serviceTone = (ok: boolean | undefined): "success" | "danger" | "neutral" => {
    if (ok === true) return "success";
    if (ok === false) return "danger";
    return "neutral";
  };

  return (
    <AppShell
      title="Overview"
      subtitle="Operational posture, trust distribution, and infrastructure telemetry"
      loading={loading}
      actions={
        <>
          {stats?.cache_hit && <Badge variant="neutral">cache:hit</Badge>}
          <Button variant="secondary" size="sm" onClick={() => void loadAll()} disabled={loading}>
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} strokeWidth={1.5} />
            Refresh
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {error && <ErrorBanner message={error} onRetry={() => void loadAll()} />}

        {/* Single-row segmented metric bar */}
        {loading && !stats ? (
          <MetricStripSkeleton count={7} />
        ) : (
          <section
            aria-label="Key operational metrics"
            className="grid grid-cols-2 divide-x divide-y divide-[var(--border)] overflow-hidden rounded-[6px] border border-[var(--border)] bg-[var(--surface)] sm:grid-cols-4 lg:grid-cols-7 lg:divide-y-0"
          >
            {metrics.map((m) => (
              <div key={m.label} className="px-4 py-3">
                <p className="font-mono text-[11px] font-medium uppercase tracking-wider text-[var(--text-secondary)]">
                  {m.label}
                </p>
                <p
                  className={`tabular-nums mt-1.5 font-mono text-[24px] leading-7 font-semibold tracking-[-0.02em] ${
                    m.tone ?? "text-[var(--text-primary)]"
                  }`}
                >
                  {m.value ?? "—"}
                </p>
                <p className="mt-1 text-[11px] text-[var(--text-muted)]">{m.meta}</p>
              </div>
            ))}
          </section>
        )}

        {/* Primary row: Reputation Distribution + Infrastructure Health */}
        <div className="grid gap-4 xl:grid-cols-[1.65fr_1fr]">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-2">
              <div>
                <CardTitle>Agent Trust Distribution</CardTitle>
                <CardDescription>
                  Authoritative scores from the verification ledger (green ≥55, zinc default, red suspended)
                </CardDescription>
              </div>
              <Link
                href="/reputation"
                className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                Ledger
                <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={1.5} />
              </Link>
            </CardHeader>
            <CardContent className="h-64 pt-4">
              {loading && !stats ? (
                <DataLoader label="Loading trust distribution…" className="h-full py-0" />
              ) : chartData.length === 0 ? (
                <EmptyState
                  title="No agents registered yet"
                  description="Register identities in the Agent Registry or seed the core collaborative agents to populate trust telemetry."
                  actionLabel="Open Registry"
                  onAction={() => {
                    window.location.href = "/registry";
                  }}
                />
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData} margin={{ top: 8, right: 12, left: -16, bottom: 4 }}>
                    <CartesianGrid strokeDasharray="2 3" stroke="#1e1e22" vertical={false} />
                    <XAxis
                      dataKey="name"
                      tick={{ fill: "#8b8b93", fontSize: 11, fontFamily: "var(--font-mono)" }}
                      axisLine={{ stroke: "#222225" }}
                      tickLine={false}
                      interval={0}
                    />
                    <YAxis
                      domain={[0, 100]}
                      tick={{ fill: "#76767f", fontSize: 11, fontFamily: "var(--font-mono)" }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip cursor={{ fill: "rgba(255,255,255,0.03)" }} content={<TrustTooltip />} />
                    <Bar dataKey="score" radius={[2, 2, 0, 0]} barSize={26}>
                      {chartData.map((entry) => (
                        <Cell
                          key={entry.name}
                          fill={
                            entry.status === "suspended"
                              ? "#ef4444"
                              : entry.score >= 55 && !entry.isTest
                                ? "#10b981"
                                : "#3f3f46"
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
            <CardHeader className="flex flex-row items-center justify-between gap-2">
              <div>
                <CardTitle>Infrastructure Health</CardTitle>
                <CardDescription>Live readiness probes from FastAPI</CardDescription>
              </div>
              <StatusDot
                tone={
                  !health ? "neutral" : health.status === "ok" ? "success" : "warning"
                }
                label={!health ? "Checking" : health.status === "ok" ? "Healthy" : "Degraded"}
              />
            </CardHeader>
            <CardContent className="p-0">
              <div className="divide-y divide-[var(--border-subtle)]">
                <div className="flex items-center justify-between gap-3 px-4 py-2.5 text-xs">
                  <div className="min-w-0">
                    <p className="font-medium text-[var(--text-primary)]">Neon PostgreSQL</p>
                    <p className="truncate font-mono text-[11px] text-[var(--text-muted)]">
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
                <div className="flex items-center justify-between gap-3 px-4 py-2.5 text-xs">
                  <div className="min-w-0">
                    <p className="font-medium text-[var(--text-primary)]">Object Storage</p>
                    <p className="truncate font-mono text-[11px] text-[var(--text-muted)]">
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
                <div className="flex items-center justify-between gap-3 px-4 py-2.5 text-xs">
                  <div className="min-w-0">
                    <p className="font-medium text-[var(--text-primary)]">Redis Cache</p>
                    <p className="truncate font-mono text-[11px] text-[var(--text-muted)]">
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

              <div className="border-t border-[var(--border)] bg-[var(--bg)]/40 px-4 py-3">
                <p className="font-mono text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                  Configured Model Routing
                </p>
                <dl className="mt-2 space-y-1.5 font-mono text-[11px]">
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-[var(--text-secondary)]">Groq (classify / verify)</dt>
                    <dd className="truncate text-[var(--text-primary)]">
                      {health?.services.llm_providers.groq.model ?? "—"}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-[var(--text-secondary)]">Gemini (research / risk)</dt>
                    <dd className="truncate text-[var(--text-primary)]">
                      {health?.services.llm_providers.gemini.model ?? "—"}
                    </dd>
                  </div>
                </dl>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Secondary row: Security Events + Audit Activity */}
        <div className="grid gap-4 xl:grid-cols-[1.3fr_1fr]">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-2">
              <div>
                <CardTitle>Recent Security Events</CardTitle>
                <CardDescription>Blocked identity, review, permission, and output violations</CardDescription>
              </div>
              <Link
                href="/security"
                className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                Security Center
                <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={1.5} />
              </Link>
            </CardHeader>
            <CardContent className="p-0">
              {loading && alerts.length === 0 ? (
                <TableSkeleton rows={4} cols={4} />
              ) : alerts.length === 0 ? (
                <div className="p-4">
                  <EmptyState
                    title="No security incidents recorded"
                    description="Run impersonation, fake-review, or bad-work simulations to validate network defenses."
                    actionLabel="Open Security Center"
                    onAction={() => {
                      window.location.href = "/security";
                    }}
                  />
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="sticky top-0 z-10 bg-[#0d0d0f]">
                      <tr className="border-b border-[var(--border)] font-mono text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                        <th className="px-4 py-2">Event</th>
                        <th className="px-3 py-2">Severity</th>
                        <th className="px-3 py-2">Summary</th>
                        <th className="px-4 py-2 text-right">UTC</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-subtle)]">
                      {alerts.map((ev) => (
                        <tr key={ev.id} className="hover:bg-[var(--surface-hover)]">
                          <td className="px-4 py-2.5 font-mono font-medium whitespace-nowrap text-[var(--text-primary)]">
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
                          <td className="max-w-xs truncate px-3 py-2.5 text-[var(--text-secondary)]">
                            {ev.summary}
                          </td>
                          <td className="tabular-nums px-4 py-2.5 text-right font-mono text-[11px] whitespace-nowrap text-[var(--text-muted)]">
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
            <CardHeader className="flex flex-row items-center justify-between gap-2">
              <div>
                <CardTitle>Audit Activity</CardTitle>
                <CardDescription>Latest human, agent, and system actions</CardDescription>
              </div>
              <Link
                href="/audit"
                className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                Full log
                <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={1.5} />
              </Link>
            </CardHeader>
            <CardContent className="p-0">
              {loading && audits.length === 0 ? (
                <TableSkeleton rows={5} cols={2} />
              ) : audits.length === 0 ? (
                <div className="p-4">
                  <EmptyState
                    title="No audit entries yet"
                    description="Actions across tasks, agent identities, and security drills appear here chronologically."
                  />
                </div>
              ) : (
                <div className="divide-y divide-[var(--border-subtle)]">
                  {audits.map((log) => (
                    <div
                      key={log.id}
                      className="flex items-center justify-between gap-3 px-4 py-2.5 text-xs hover:bg-[var(--surface-hover)]"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-mono font-medium text-[var(--text-primary)]">
                          {log.action}
                        </p>
                        <p className="truncate font-mono text-[11px] text-[var(--text-muted)]">
                          {log.actor_type} · {log.actor_id ?? "system"} · {log.entity_type}
                        </p>
                      </div>
                      <span className="tabular-nums shrink-0 font-mono text-[11px] text-[var(--text-muted)]">
                        {formatTime(log.created_at)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </AppShell>
  );
}
