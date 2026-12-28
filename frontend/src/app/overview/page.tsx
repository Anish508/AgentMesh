"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useTheme } from "next-themes";
import { ArrowRight, ArrowUpRight, RefreshCw } from "lucide-react";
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
    <div className="rounded-[6px] border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-xs">
      <p className="font-mono font-medium text-[var(--text-primary)]">{d.name}</p>
      <p className="text-[11px] text-[var(--text-secondary)]">{d.fullName}</p>
      <div className="mt-2 space-y-1 border-t border-[var(--border-subtle)] pt-1.5">
        <div className="flex items-center justify-between gap-4">
          <span className="text-[var(--text-secondary)]">Reputation</span>
          <span className="tabular-nums font-mono font-medium text-[var(--text-primary)]">
            {formatScore(d.score)} / 100
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-[var(--text-secondary)]">Status</span>
          <StatusDot tone={tone} label={d.status} />
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-[var(--text-secondary)]">Type</span>
          <span className="font-mono text-[11px] text-[var(--text-primary)]">
            {d.isTest ? "Simulation" : "Production"}
          </span>
        </div>
      </div>
    </div>
  );
}

export default function OverviewPage() {
  const { resolvedTheme } = useTheme();
  const isLight = resolvedTheme === "light";

  const [stats, setStats] = useState<NetworkStats | null>(null);
  const [alerts, setAlerts] = useState<SecurityEventItem[]>([]);
  const [audits, setAudits] = useState<AuditLogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [s, ev, al] = await Promise.all([
        api.stats(),
        api.securityEvents(),
        api.auditLogs(),
      ]);
      setStats(s);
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
      tone: (stats?.suspended_agents ?? 0) > 0 ? "text-[var(--danger-text)]" : undefined,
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
      tone: (stats?.completed_tasks ?? 0) > 0 ? "text-[var(--success-text)]" : undefined,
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
      tone: (stats?.security_incidents ?? 0) > 0 ? "text-[var(--warning-text)]" : undefined,
    },
  ];

  const chartData: ChartEntry[] = (stats?.agent_reputation_breakdown ?? [])
    .slice(0, 12)
    .map((a) => ({
      name: a.handle,
      fullName: a.name,
      score: a.reputation_score,
      status: a.status,
      isTest: a.is_test_account,
    }));

  return (
    <AppShell
      title="Overview"
      subtitle="Operational posture, trust distribution, and recent collaboration activity"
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

        {/* 60-Second Guided Demo Flow */}
        <section aria-label="60-second demo flow" className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          {[
            {
              step: "1. Pick dataset",
              note: "Attach CSV/JSON or upload your own.",
              href: "/orchestration",
            },
            {
              step: "2. Run 3-agent task",
              note: "Watch live signed handoffs over SSE.",
              href: "/orchestration",
            },
            {
              step: "3. Execute 3 attack drills",
              note: "Impersonation, Sybil reviews, Bad Work.",
              href: "/security",
            },
            {
              step: "4. Verify ledger & stop",
              note: "Inspect Audit Logs and emergency stop.",
              href: "/audit",
            },
          ].map((item) => (
            <Link
              key={item.step}
              href={item.href}
              className="group flex items-center justify-between gap-3 rounded-[6px] bg-[var(--surface)] px-4 py-3 transition-colors hover:bg-[var(--surface-elevated)]"
            >
              <div className="min-w-0">
                <p className="tabular-nums font-mono text-[12.5px] font-medium text-[var(--accent-text)]">
                  {item.step}
                </p>
                <p className="mt-0.5 truncate text-[12.5px] text-[var(--text-secondary)]">
                  {item.note}
                </p>
              </div>
              <ArrowRight
                className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)] transition-transform group-hover:translate-x-0.5 group-hover:text-[var(--text-primary)]"
                strokeWidth={1.5}
              />
            </Link>
          ))}
        </section>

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
                <p className="text-[12px] font-medium text-[var(--text-secondary)]">
                  {m.label}
                </p>
                <p
                  className={`tabular-nums mt-1.5 font-mono text-[26px] leading-8 font-semibold tracking-[-0.025em] ${
                    m.tone ?? "text-[var(--text-primary)]"
                  }`}
                >
                  {m.value ?? "—"}
                </p>
                <p className="mt-1 text-[12px] text-[var(--text-muted)]">{m.meta}</p>
              </div>
            ))}
          </section>
        )}

        {/* Full-width Agent Trust Distribution (technical infra probes moved to Settings) */}
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <div>
              <CardTitle>Agent Trust Distribution</CardTitle>
              <CardDescription>
                Authoritative scores from the verification ledger (green ≥55, neutral default, red suspended)
              </CardDescription>
            </div>
            <Link
              href="/reputation"
              className="inline-flex shrink-0 items-center gap-1 text-[13px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              Ledger
              <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={1.5} />
            </Link>
          </CardHeader>
          <CardContent
            className="pt-4"
            style={{ height: chartData.length > 0 ? Math.max(240, chartData.length * 36 + 36) : 256 }}
          >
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
                <BarChart
                  data={chartData}
                  layout="vertical"
                  margin={{ top: 4, right: 20, left: 12, bottom: 4 }}
                >
                  <CartesianGrid
                    strokeDasharray="2 3"
                    stroke={isLight ? "#e2e5e9" : "#1e1e22"}
                    horizontal={false}
                  />
                  <XAxis
                    type="number"
                    domain={[0, 100]}
                    tick={{
                      fill: isLight ? "#6b7280" : "#76767f",
                      fontSize: 12,
                      fontFamily: "var(--font-mono)",
                    }}
                    axisLine={{ stroke: isLight ? "#e2e5e9" : "#222225" }}
                    tickLine={false}
                  />
                  <YAxis
                    type="category"
                    dataKey="name"
                    width={176}
                    tick={{
                      fill: isLight ? "#374151" : "#a1a1aa",
                      fontSize: 12,
                      fontFamily: "var(--font-mono)",
                    }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    cursor={{
                      fill: isLight ? "rgba(17,19,24,0.04)" : "rgba(255,255,255,0.03)",
                    }}
                    content={<TrustTooltip />}
                  />
                  <Bar dataKey="score" radius={[0, 3, 3, 0]} barSize={18}>
                    {chartData.map((entry) => (
                      <Cell
                        key={entry.name}
                        fill={
                          entry.status === "suspended"
                            ? isLight ? "#dc2626" : "#ef4444"
                            : entry.score >= 55 && !entry.isTest
                              ? isLight ? "#059669" : "#10b981"
                              : isLight ? "#64748b" : "#3f3f46"
                        }
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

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
                className="inline-flex shrink-0 items-center gap-1 text-[13px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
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
                  <table className="w-full min-w-[600px] text-left text-[13.5px]">
                    <thead className="sticky top-0 z-10 bg-[var(--table-head)]">
                      <tr className="border-b border-[var(--border)] text-[12px] font-medium text-[var(--text-muted)]">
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
                          <td className="tabular-nums px-4 py-2.5 text-right font-mono text-[12px] whitespace-nowrap text-[var(--text-muted)]">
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
                className="inline-flex shrink-0 items-center gap-1 text-[13px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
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
                      className="flex items-center justify-between gap-3 px-5 py-3 text-[13.5px] hover:bg-[var(--surface-hover)]"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-mono font-medium text-[var(--text-primary)]">
                          {log.action}
                        </p>
                        <p className="truncate font-mono text-[12px] text-[var(--text-muted)]">
                          {log.actor_type} · {log.actor_id ?? "system"} · {log.entity_type}
                        </p>
                      </div>
                      <span className="tabular-nums shrink-0 font-mono text-[12px] text-[var(--text-muted)]">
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
