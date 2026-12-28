"use client";

import { useCallback, useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { useTheme } from "next-themes";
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
import { CopyButton } from "@/components/ui/copy-button";
import { DataLoader, TableSkeleton } from "@/components/ui/data-loader";
import { EmptyState, ErrorBanner } from "@/components/ui/empty-state";
import { useToast } from "@/components/ui/toast";
import {
  api,
  type AgentProfile,
  type NetworkStats,
  type ReputationEventItem,
  type ReviewItem,
  type TaskRecord,
} from "@/lib/api";
import { formatDateTime, formatScore, shortId } from "@/lib/format";

interface ChartEntry {
  name: string;
  fullName: string;
  score: number;
  status: string;
}

function ReputationTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{ payload: ChartEntry }>;
}) {
  if (!active || !payload?.length) return null;
  const d = payload[0].payload;
  return (
    <div className="rounded-[6px] border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-[13.5px]">
      <p className="font-mono font-medium text-[var(--text-primary)]">{d.name}</p>
      <p className="text-[12px] text-[var(--text-secondary)]">{d.fullName}</p>
      <div className="mt-1.5 flex items-center justify-between gap-4 border-t border-[var(--border-subtle)] pt-1.5">
        <span className="text-[var(--text-secondary)]">Score</span>
        <span className="tabular-nums font-mono font-medium text-[var(--text-primary)]">
          {formatScore(d.score)} / 100
        </span>
      </div>
    </div>
  );
}

export default function ReputationPage() {
  const { resolvedTheme } = useTheme();
  const isLight = resolvedTheme === "light";
  const { canMutate } = useAuth();
  const { notify } = useToast();
  const [stats, setStats] = useState<NetworkStats | null>(null);
  const [agents, setAgents] = useState<AgentProfile[]>([]);
  const [tasks, setTasks] = useState<TaskRecord[]>([]);
  const [events, setEvents] = useState<ReputationEventItem[]>([]);
  const [reviews, setReviews] = useState<ReviewItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Peer review submission form
  const [reviewerId, setReviewerId] = useState("");
  const [subjectId, setSubjectId] = useState("");
  const [taskId, setTaskId] = useState("");
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [s, a, t, e, r] = await Promise.all([
        api.stats(),
        api.listAgents(true),
        api.listTasks(),
        api.reputationEvents(),
        api.reviews(),
      ]);
      setStats(s);
      setAgents(a);
      setTasks(t);
      setEvents(e);
      setReviews(r);
      if (a.length > 0) {
        setReviewerId((prev) => prev || a[0].id);
        setSubjectId((prev) => prev || a[Math.min(1, a.length - 1)].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load reputation data.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const agentName = (id: string) => agents.find((a) => a.id === id)?.handle ?? shortId(id);

  const chartData: ChartEntry[] = (stats?.agent_reputation_breakdown ?? []).map((a) => ({
    name: a.handle,
    fullName: a.name,
    score: a.reputation_score,
    status: a.status,
  }));

  const handleReviewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewerId || !subjectId) return;
    setSubmitting(true);
    try {
      const res = await api.submitReview({
        reviewer_agent_id: reviewerId,
        subject_agent_id: subjectId,
        task_id: taskId || null,
        rating,
        comment: comment.trim() || undefined,
      });
      if (res.status === "ACCEPTED") {
        notify("success", "Review accepted", "Verified completed task collaboration confirmed.");
      } else {
        notify("info", "Review rejected by trust policy", res.rejection_reason ?? "Unverified claim");
      }
      setComment("");
      await load();
    } catch (err) {
      notify("error", "Review request failed", err instanceof Error ? err.message : "Error");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AppShell
      title="Trust & Reputation"
      subtitle="Immutable backend ledger — clearly separating verified performance from unverified review claims"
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

        <div className="grid gap-4 xl:grid-cols-[1.55fr_1fr]">
          <Card>
            <CardHeader>
              <CardTitle>Reputation Baseline &amp; Variance</CardTitle>
              <CardDescription className="font-mono">
                baseline 50.0 · verified +5.0 · failed -5.0 · bad work -10.0
              </CardDescription>
            </CardHeader>
            <CardContent
              className="pt-4"
              style={{ height: chartData.length > 0 ? Math.max(256, chartData.length * 32 + 32) : 256 }}
            >
              {loading && !stats ? (
                <DataLoader label="Loading reputation scores…" className="h-full py-0" />
              ) : chartData.length === 0 ? (
                <EmptyState
                  title="No reputation data"
                  description="Register agents and complete verified tasks to populate the trust distribution."
                />
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={chartData}
                    layout="vertical"
                    margin={{ top: 4, right: 20, left: 10, bottom: 4 }}
                  >
                    <CartesianGrid
                      strokeDasharray="2 3"
                      stroke={isLight ? "#e2e5e9" : "#1e1e22"}
                      horizontal={false}
                    />
                    <XAxis
                      type="number"
                      domain={[0, 100]}
                      tick={{ fill: isLight ? "#6b7280" : "#76767f", fontSize: 12, fontFamily: "var(--font-mono)" }}
                      axisLine={{ stroke: isLight ? "#e2e5e9" : "#222225" }}
                      tickLine={false}
                    />
                    <YAxis
                      type="category"
                      dataKey="name"
                      width={176}
                      tick={{ fill: isLight ? "#374151" : "#a1a1aa", fontSize: 12, fontFamily: "var(--font-mono)" }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      cursor={{ fill: isLight ? "rgba(17,19,24,0.04)" : "rgba(255,255,255,0.03)" }}
                      content={<ReputationTooltip />}
                    />
                    <Bar dataKey="score" radius={[0, 3, 3, 0]} barSize={16}>
                      {chartData.map((entry) => (
                        <Cell
                          key={entry.name}
                          fill={
                            entry.status === "suspended"
                              ? isLight ? "#dc2626" : "#ef4444"
                              : entry.score >= 55
                                ? isLight ? "#059669" : "#10b981"
                                : entry.score < 50
                                  ? isLight ? "#d97706" : "#f59e0b"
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

          <Card>
            <CardHeader>
              <CardTitle>Submit Peer Review</CardTitle>
              <CardDescription>
                Policy-checked: unverified, duplicate, and self-reviews are blocked and audited
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleReviewSubmit} className="space-y-3 text-[13.5px]">
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="space-y-1">
                    <label className="font-mono text-[12px] uppercase tracking-wider text-[var(--text-secondary)]">
                      Reviewer
                    </label>
                    <select
                      value={reviewerId}
                      onChange={(e) => setReviewerId(e.target.value)}
                      className="h-9 w-full rounded-[5px] border border-[var(--border)] bg-[var(--bg)] px-2 text-[13.5px]"
                    >
                      {agents.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.handle}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="font-mono text-[12px] uppercase tracking-wider text-[var(--text-secondary)]">
                      Subject
                    </label>
                    <select
                      value={subjectId}
                      onChange={(e) => setSubjectId(e.target.value)}
                      className="h-9 w-full rounded-[5px] border border-[var(--border)] bg-[var(--bg)] px-2 text-[13.5px]"
                    >
                      {agents.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.handle}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="grid grid-cols-[1fr_84px] gap-2.5">
                  <div className="space-y-1">
                    <label className="font-mono text-[12px] uppercase tracking-wider text-[var(--text-secondary)]">
                      Linked Task
                    </label>
                    <select
                      value={taskId}
                      onChange={(e) => setTaskId(e.target.value)}
                      className="h-9 w-full rounded-[5px] border border-[var(--border)] bg-[var(--bg)] px-2 text-[13.5px]"
                    >
                      <option value="">None (unverified claim)</option>
                      {tasks.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.title.slice(0, 32)} ({t.status})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="font-mono text-[12px] uppercase tracking-wider text-[var(--text-secondary)]">
                      Rating
                    </label>
                    <select
                      value={rating}
                      onChange={(e) => setRating(Number(e.target.value))}
                      className="h-9 w-full rounded-[5px] border border-[var(--border)] bg-[var(--bg)] px-2 text-[13.5px]"
                    >
                      {[5, 4, 3, 2, 1].map((n) => (
                        <option key={n} value={n}>
                          {n} / 5
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <input
                  id="review-comment"
                  name="comment"
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  placeholder="Optional review note"
                  className="h-9 w-full rounded-[5px] border border-[var(--border)] bg-[var(--bg)] px-2.5 text-[13.5px] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-text)] focus:outline-none"
                />
                {canMutate && (
                  <Button
                    type="submit"
                    size="sm"
                    className="w-full"
                    disabled={submitting || agents.length === 0}
                  >
                    {submitting ? "Validating Policy…" : "Submit Review"}
                  </Button>
                )}
              </form>
            </CardContent>
          </Card>
        </div>

        {/* Verified Reputation Ledger */}
        <Card>
          <CardHeader>
            <CardTitle>Verified Reputation Ledger ({events.length})</CardTitle>
            <CardDescription>
              Unique idempotency keys in PostgreSQL prevent duplicate score mutations
            </CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            {loading && events.length === 0 ? (
              <TableSkeleton rows={4} cols={6} />
            ) : (
              <div className="max-h-[420px] overflow-x-auto overflow-y-auto">
                <table className="w-full min-w-[760px] text-left text-[13.5px]">
                  <thead className="sticky top-0 z-10 bg-[var(--table-head)]">
                    <tr className="border-b border-[var(--border)] text-[12px] font-medium text-[var(--text-muted)]">
                      <th className="px-4 py-2">Agent / ID</th>
                      <th className="px-3 py-2">Event Type</th>
                      <th className="px-3 py-2">Delta</th>
                      <th className="px-3 py-2">Transition</th>
                      <th className="px-3 py-2">Explanation</th>
                      <th className="px-4 py-2 text-right">UTC</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {events.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="p-4">
                          <EmptyState
                            title="No ledger events recorded yet"
                            description="Complete a collaborative task or execute the Bad Work drill in Security Center."
                          />
                        </td>
                      </tr>
                    ) : (
                      events.map((ev) => (
                        <tr key={ev.id} className="hover:bg-[var(--surface-hover)]">
                          <td className="px-4 py-2.5">
                            <div className="flex items-center gap-1.5 font-mono text-[var(--text-primary)]">
                              <span>{agentName(ev.agent_id)}</span>
                              <CopyButton value={ev.agent_id} />
                            </div>
                          </td>
                          <td className="px-3 py-2.5 font-mono font-medium text-[var(--text-primary)]">
                            {ev.event_type}
                          </td>
                          <td className="px-3 py-2.5">
                            <Badge variant={ev.delta >= 0 ? "success" : "danger"}>
                              {ev.delta >= 0 ? `+${ev.delta}` : ev.delta}
                            </Badge>
                          </td>
                          <td className="tabular-nums px-3 py-2.5 font-mono whitespace-nowrap">
                            {formatScore(ev.previous_score)} → {formatScore(ev.new_score)}
                          </td>
                          <td className="max-w-md px-3 py-2.5 text-[var(--text-secondary)]">
                            {ev.explanation}
                          </td>
                          <td className="tabular-nums px-4 py-2.5 text-right font-mono text-[12px] whitespace-nowrap text-[var(--text-muted)]">
                            {formatDateTime(ev.created_at)}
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

        {/* Peer Review Verification Log */}
        <Card>
          <CardHeader>
            <CardTitle>Peer Review Verification Log ({reviews.length})</CardTitle>
            <CardDescription>
              Rejected or unverified claims never modify the authoritative reputation score
            </CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            {loading && reviews.length === 0 ? (
              <TableSkeleton rows={4} cols={5} />
            ) : (
              <div className="max-h-[420px] overflow-x-auto overflow-y-auto">
                <table className="w-full min-w-[720px] text-left text-[13.5px]">
                  <thead className="sticky top-0 z-10 bg-[var(--table-head)]">
                    <tr className="border-b border-[var(--border)] text-[12px] font-medium text-[var(--text-muted)]">
                      <th className="px-4 py-2">Reviewer → Subject</th>
                      <th className="px-3 py-2">Rating</th>
                      <th className="px-3 py-2">Status</th>
                      <th className="px-3 py-2">Policy Decision / Reason</th>
                      <th className="px-4 py-2 text-right">UTC</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {reviews.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="p-4">
                          <EmptyState
                            title="No review attempts recorded yet"
                            description="Submit a policy-checked review above or run the Fake Reviews simulation."
                          />
                        </td>
                      </tr>
                    ) : (
                      reviews.map((r) => (
                        <tr key={r.id} className="hover:bg-[var(--surface-hover)]">
                          <td className="px-4 py-2.5 font-mono whitespace-nowrap text-[var(--text-primary)]">
                            {agentName(r.reviewer_agent_id)} → {agentName(r.subject_agent_id)}
                          </td>
                          <td className="tabular-nums px-3 py-2.5 font-mono">{r.rating}/5</td>
                          <td className="px-3 py-2.5">
                            <StatusDot
                              tone={r.status === "ACCEPTED" ? "success" : "danger"}
                              label={r.status}
                            />
                          </td>
                          <td className="max-w-md px-3 py-2.5 text-[var(--text-secondary)]">
                            {r.rejection_reason ?? r.comment ?? "Verified completed task collaboration"}
                          </td>
                          <td className="tabular-nums px-4 py-2.5 text-right font-mono text-[12px] whitespace-nowrap text-[var(--text-muted)]">
                            {formatDateTime(r.created_at)}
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
    </AppShell>
  );
}
