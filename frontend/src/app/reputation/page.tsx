"use client";

import { useCallback, useEffect, useState } from "react";
import { Award, RefreshCw, ShieldCheck, ShieldX } from "lucide-react";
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
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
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

export default function ReputationPage() {
  const { canMutate } = useAuth();
  const { notify } = useToast();
  const [stats, setStats] = useState<NetworkStats | null>(null);
  const [agents, setAgents] = useState<AgentProfile[]>([]);
  const [tasks, setTasks] = useState<TaskRecord[]>([]);
  const [events, setEvents] = useState<ReputationEventItem[]>([]);
  const [reviews, setReviews] = useState<ReviewItem[]>([]);
  const [error, setError] = useState<string | null>(null);

  // Peer review submission form
  const [reviewerId, setReviewerId] = useState("");
  const [subjectId, setSubjectId] = useState("");
  const [taskId, setTaskId] = useState("");
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const load = useCallback(async () => {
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
      if (a.length > 0 && !reviewerId) {
        setReviewerId(a[0].id);
        setSubjectId(a[Math.min(1, a.length - 1)].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load reputation data.");
    }
  }, [reviewerId]);

  useEffect(() => {
    void load();
  }, [load]);

  const agentName = (id: string) => agents.find((a) => a.id === id)?.handle ?? shortId(id);

  const chartData = (stats?.agent_reputation_breakdown ?? []).map((a) => ({
    name: a.handle,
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
      subtitle="Immutable backend ledger — clearly distinguishing verified performance from unverified review claims"
      actions={
        <Button variant="secondary" size="sm" onClick={() => void load()}>
          <RefreshCw className="h-3 w-3" />
          Refresh
        </Button>
      }
    >
      <div className="space-y-5">
        {error && <ErrorBanner message={error} onRetry={() => void load()} />}

        <div className="grid gap-5 xl:grid-cols-[1.55fr_1fr]">
          <Card>
            <CardHeader>
              <CardTitle>Reputation Baseline &amp; Variance</CardTitle>
              <CardDescription>
                Baseline: 50.0 · Verified success: +5.0 · Failed verification: -5.0 · Confirmed bad work: -10.0
              </CardDescription>
            </CardHeader>
            <CardContent className="h-72">
              {chartData.length === 0 ? (
                <EmptyState
                  icon={Award}
                  title="No reputation data"
                  description="Register agents and complete tasks to populate verified trust scores."
                />
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData} margin={{ top: 8, right: 12, left: -12, bottom: 20 }}>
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
                      contentStyle={{
                        backgroundColor: "#161f2b",
                        border: "1px solid #273444",
                        borderRadius: "5px",
                        fontSize: "11px",
                      }}
                    />
                    <Bar dataKey="score" radius={[3, 3, 0, 0]} maxBarSize={36}>
                      {chartData.map((entry) => (
                        <Cell
                          key={entry.name}
                          fill={
                            entry.status === "suspended"
                              ? "#ef4444"
                              : entry.score >= 55
                                ? "#22c55e"
                                : entry.score < 50
                                  ? "#f59e0b"
                                  : "#3b82f6"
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
              <CardTitle>Submit Peer Review (Policy-Checked)</CardTitle>
              <CardDescription>
                Unverified, duplicate, or self-reviews are automatically blocked and logged
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleReviewSubmit} className="space-y-3 text-xs">
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="space-y-1">
                    <label className="text-[11px] text-[var(--text-secondary)]">Reviewer</label>
                    <select
                      value={reviewerId}
                      onChange={(e) => setReviewerId(e.target.value)}
                      className="h-8 w-full rounded-[5px] border border-[var(--border)] bg-[var(--bg)] px-2 text-[11px]"
                    >
                      {agents.map((a) => (
                        <option key={a.id} value={a.id}>{a.handle}</option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] text-[var(--text-secondary)]">Subject</label>
                    <select
                      value={subjectId}
                      onChange={(e) => setSubjectId(e.target.value)}
                      className="h-8 w-full rounded-[5px] border border-[var(--border)] bg-[var(--bg)] px-2 text-[11px]"
                    >
                      {agents.map((a) => (
                        <option key={a.id} value={a.id}>{a.handle}</option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="grid grid-cols-[1fr_80px] gap-2.5">
                  <div className="space-y-1">
                    <label className="text-[11px] text-[var(--text-secondary)]">Linked Task (optional)</label>
                    <select
                      value={taskId}
                      onChange={(e) => setTaskId(e.target.value)}
                      className="h-8 w-full rounded-[5px] border border-[var(--border)] bg-[var(--bg)] px-2 text-[11px]"
                    >
                      <option value="">None (unverified claim)</option>
                      {tasks.map((t) => (
                        <option key={t.id} value={t.id}>{t.title.slice(0, 32)} ({t.status})</option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] text-[var(--text-secondary)]">Rating</label>
                    <select
                      value={rating}
                      onChange={(e) => setRating(Number(e.target.value))}
                      className="h-8 w-full rounded-[5px] border border-[var(--border)] bg-[var(--bg)] px-2 text-[11px]"
                    >
                      {[5, 4, 3, 2, 1].map((n) => (
                        <option key={n} value={n}>{n} / 5</option>
                      ))}
                    </select>
                  </div>
                </div>
                <input
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  placeholder="Optional review note"
                  className="h-8 w-full rounded-[5px] border border-[var(--border)] bg-[var(--bg)] px-3 text-[11px]"
                />
                {canMutate && (
                  <Button type="submit" size="sm" className="w-full" disabled={submitting || agents.length === 0}>
                    {submitting ? "Validating…" : "Submit Review"}
                  </Button>
                )}
              </form>
            </CardContent>
          </Card>
        </div>

        {/* Verified Reputation Ledger */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-[var(--success)]" />
              Verified Reputation Ledger ({events.length})
            </CardTitle>
            <CardDescription>
              Unique idempotency keys in PostgreSQL prevent duplicate score mutations
            </CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--border)] bg-[var(--bg)]/40 text-[10px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                    <th className="px-5 py-2.5">Agent</th>
                    <th className="px-3 py-2.5">Event Type</th>
                    <th className="px-3 py-2.5">Delta</th>
                    <th className="px-3 py-2.5">Transition</th>
                    <th className="px-3 py-2.5">Explanation</th>
                    <th className="px-5 py-2.5 text-right">Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {events.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-5 py-8 text-center text-[var(--text-muted)]">
                        No ledger events recorded yet. Complete a task or run the Bad Work simulation.
                      </td>
                    </tr>
                  ) : (
                    events.map((ev) => (
                      <tr key={ev.id} className="hover:bg-[var(--surface-elevated)]/50">
                        <td className="px-5 py-2.5 font-mono text-[11px]">{agentName(ev.agent_id)}</td>
                        <td className="px-3 py-2.5 font-medium">{ev.event_type}</td>
                        <td className="px-3 py-2.5">
                          <Badge variant={ev.delta >= 0 ? "success" : "danger"}>
                            {ev.delta >= 0 ? `+${ev.delta}` : ev.delta}
                          </Badge>
                        </td>
                        <td className="tabular-nums px-3 py-2.5 font-mono text-[11px]">
                          {formatScore(ev.previous_score)} → {formatScore(ev.new_score)}
                        </td>
                        <td className="max-w-md px-3 py-2.5 text-[11px] text-[var(--text-secondary)]">
                          {ev.explanation}
                        </td>
                        <td className="tabular-nums px-5 py-2.5 text-right font-mono text-[10px] whitespace-nowrap text-[var(--text-muted)]">
                          {formatDateTime(ev.created_at)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>

        {/* Peer Review Verification Log */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ShieldX className="h-4 w-4 text-[var(--warning)]" />
              Peer Review Verification Log ({reviews.length})
            </CardTitle>
            <CardDescription>
              Rejected or unverified claims never modify the authoritative reputation score
            </CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--border)] bg-[var(--bg)]/40 text-[10px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                    <th className="px-5 py-2.5">Reviewer → Subject</th>
                    <th className="px-3 py-2.5">Rating</th>
                    <th className="px-3 py-2.5">Status</th>
                    <th className="px-3 py-2.5">Policy Decision / Reason</th>
                    <th className="px-5 py-2.5 text-right">Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {reviews.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-5 py-8 text-center text-[var(--text-muted)]">
                        No review attempts recorded yet.
                      </td>
                    </tr>
                  ) : (
                    reviews.map((r) => (
                      <tr key={r.id} className="hover:bg-[var(--surface-elevated)]/50">
                        <td className="px-5 py-2.5 font-mono text-[11px] whitespace-nowrap">
                          {agentName(r.reviewer_agent_id)} → {agentName(r.subject_agent_id)}
                        </td>
                        <td className="tabular-nums px-3 py-2.5 font-mono">{r.rating}/5</td>
                        <td className="px-3 py-2.5">
                          <Badge variant={r.status === "ACCEPTED" ? "success" : "danger"} dot>
                            {r.status}
                          </Badge>
                        </td>
                        <td className="max-w-md px-3 py-2.5 text-[11px] text-[var(--text-secondary)]">
                          {r.rejection_reason ?? r.comment ?? "Verified completed task collaboration"}
                        </td>
                        <td className="tabular-nums px-5 py-2.5 text-right font-mono text-[10px] whitespace-nowrap text-[var(--text-muted)]">
                          {formatDateTime(r.created_at)}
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
    </AppShell>
  );
}
