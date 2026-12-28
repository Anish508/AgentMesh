"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRight, CheckCircle2, RefreshCw, XCircle } from "lucide-react";
import { useAuth } from "@/components/auth/auth-provider";
import { AttackFlowDiagram } from "@/components/flow/attack-flow-diagram";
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
import { TableSkeleton } from "@/components/ui/data-loader";
import { EmptyState, ErrorBanner } from "@/components/ui/empty-state";
import { JsonDisclosure } from "@/components/ui/json-disclosure";
import { useToast } from "@/components/ui/toast";
import { api, type SecurityEventItem } from "@/lib/api";
import { formatDateTime } from "@/lib/format";

interface ImpersonationResult {
  attack_type: string;
  message_id: string;
  claimed_identity: { handle: string; name: string };
  actual_signing_identity: { handle: string; name: string; status_after: string };
  verification_result: string;
  rejection_reason: string;
  reputation_impact: { victim_before: number; victim_after: number; victim_delta: number };
}

interface FakeReviewsResult {
  fake_account_count: number;
  review_attempts: number;
  accepted_reviews: number;
  rejected_reviews: number;
  reputation_before: number;
  reputation_after: number;
  limitation_note: string;
  attempts: Array<{ reviewer_handle: string; kind: string; status: string; reason: string | null }>;
}

interface BadWorkResult {
  assigned_task: string;
  submitted_output: string;
  verification_status: string;
  deterministic_score: number;
  reputation_before: number;
  reputation_after: number;
  reputation_delta: number;
  passed_checks: Array<{ check_name: string; actual: string }>;
  failed_checks: Array<{ check_name: string; actual: string; detail: string }>;
}

export default function SecurityPage() {
  const { canMutate } = useAuth();
  const { notify } = useToast();
  const [events, setEvents] = useState<SecurityEventItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [severityFilter, setSeverityFilter] = useState("ALL");
  const [impResult, setImpResult] = useState<ImpersonationResult | null>(null);
  const [fakeResult, setFakeResult] = useState<FakeReviewsResult | null>(null);
  const [badResult, setBadResult] = useState<BadWorkResult | null>(null);
  const [running, setRunning] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadEvents = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setEvents(await api.securityEvents());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load security incidents.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadEvents();
  }, [loadEvents]);

  const filteredEvents = useMemo(
    () =>
      severityFilter === "ALL"
        ? events
        : events.filter((ev) => ev.severity === severityFilter),
    [events, severityFilter]
  );

  const runDrill = async <T,>(
    key: string,
    label: string,
    fn: () => Promise<Record<string, unknown>>,
    setter: (data: T) => void
  ) => {
    setError(null);
    setRunning(key);
    try {
      const res = await fn();
      setter(res as unknown as T);
      notify("success", `${label} completed`, "Defense outcome recorded in security log.");
      await loadEvents();
    } catch (err) {
      const msg = err instanceof Error ? err.message : `${label} failed.`;
      setError(msg);
      notify("error", `${label} failed`, msg);
    } finally {
      setRunning(null);
    }
  };

  return (
    <AppShell
      title="Security Center"
      subtitle="Executable adversarial simulations with visual rejection points and live incident triage"
      loading={loading || running !== null}
      actions={
        <Button variant="secondary" size="sm" onClick={() => void loadEvents()} disabled={loading}>
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} strokeWidth={1.5} />
          Refresh
        </Button>
      }
    >
      <div className="space-y-4">
        {error && <ErrorBanner message={error} onRetry={() => void loadEvents()} />}

        {/* Three reproducible mandatory attack simulation panels */}
        <div className="grid gap-4 lg:grid-cols-3">
          <Card>
            <CardHeader>
              <div className="flex items-center justify-between gap-2">
                <CardTitle>Impersonation Attack</CardTitle>
                <Badge variant="danger">CRITICAL</Badge>
              </div>
              <CardDescription>
                Attacker signs with its own key while claiming a trusted agent ID.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 text-[13.5px]">
              <AttackFlowDiagram kind="impersonation" executed={Boolean(impResult)} />
              {canMutate && (
                <Button
                  variant="danger"
                  size="sm"
                  className="w-full"
                  disabled={running !== null}
                  onClick={() =>
                    void runDrill(
                      "imp",
                      "Impersonation drill",
                      () => api.runImpersonation(),
                      setImpResult
                    )
                  }
                >
                  {running === "imp" ? "Executing Drill…" : "Execute Impersonation Drill"}
                </Button>
              )}
              {impResult && (
                <div className="space-y-2.5 rounded-[6px] bg-[var(--bg)] p-3.5 text-[12.5px]">
                  <div className="flex items-center justify-between">
                    <span className="text-[var(--text-secondary)]">Gate decision</span>
                    <StatusDot
                      tone={impResult.verification_result === "REJECTED" ? "success" : "danger"}
                      label="Ed25519 HTTP 401"
                    />
                  </div>
                  <p className="text-[var(--text-secondary)]">
                    Attempt: Forged <span className="font-mono text-[var(--text-primary)]">{impResult.claimed_identity.handle}</span> using{" "}
                    <span className="font-mono text-[var(--text-primary)]">{impResult.actual_signing_identity.handle}</span> ({impResult.actual_signing_identity.status_after}).
                  </p>
                  <div className="flex items-center justify-between border-t border-[var(--border-subtle)] pt-2">
                    <span className="text-[var(--text-secondary)]">Victim ledger delta</span>
                    <span className="tabular-nums font-mono font-medium text-[var(--success-text)]">
                      {impResult.reputation_impact.victim_before} → {impResult.reputation_impact.victim_after} ({impResult.reputation_impact.victim_delta})
                    </span>
                  </div>
                  <div className="flex items-center justify-between font-mono text-[12px] text-[var(--text-secondary)]">
                    <span>msg_id</span>
                    <CopyButton value={impResult.message_id} label={impResult.message_id.slice(0, 10)} />
                  </div>
                  <Link
                    href="/audit"
                    className="inline-flex items-center gap-1 text-[12.5px] font-medium text-[var(--accent-text)] hover:underline"
                  >
                    View in Audit Logs
                    <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.5} />
                  </Link>
                  <JsonDisclosure label="Raw report" data={impResult} />
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div className="flex items-center justify-between gap-2">
                <CardTitle>Fake Reviews (Sybil)</CardTitle>
                <Badge variant="warning">HIGH</Badge>
              </div>
              <CardDescription>
                Self-review plus 5 Sybil accounts submit unverified 5-star ratings.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 text-[13.5px]">
              <AttackFlowDiagram kind="fake-reviews" executed={Boolean(fakeResult)} />
              {canMutate && (
                <Button
                  variant="danger"
                  size="sm"
                  className="w-full"
                  disabled={running !== null}
                  onClick={() =>
                    void runDrill(
                      "fake",
                      "Fake reviews drill",
                      () => api.runFakeReviews(5),
                      setFakeResult
                    )
                  }
                >
                  {running === "fake" ? "Executing Drill…" : "Execute Fake Reviews Drill"}
                </Button>
              )}
              {fakeResult && (
                <div className="space-y-2.5 rounded-[6px] bg-[var(--bg)] p-3.5 text-[12.5px]">
                  <div className="flex items-center justify-between">
                    <span className="text-[var(--text-secondary)]">Policy decision</span>
                    <StatusDot tone="success" label="Missing verified task_id" />
                  </div>
                  <div className="grid grid-cols-3 divide-x divide-[var(--border)] rounded-[4px] bg-[var(--surface)] text-center">
                    <div className="p-1.5">
                      <p className="text-[11px] text-[var(--text-muted)]">Attempts</p>
                      <p className="tabular-nums font-mono font-semibold text-[var(--text-primary)]">
                        {fakeResult.review_attempts}
                      </p>
                    </div>
                    <div className="p-1.5">
                      <p className="text-[11px] text-[var(--text-muted)]">Accepted</p>
                      <p className="tabular-nums font-mono font-semibold text-[var(--success-text)]">
                        {fakeResult.accepted_reviews}
                      </p>
                    </div>
                    <div className="p-1.5">
                      <p className="text-[11px] text-[var(--text-muted)]">Rejected</p>
                      <p className="tabular-nums font-mono font-semibold text-[var(--danger-text)]">
                        {fakeResult.rejected_reviews}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center justify-between border-t border-[var(--border-subtle)] pt-2">
                    <span className="text-[var(--text-secondary)]">Target ledger delta</span>
                    <span className="tabular-nums font-mono font-medium text-[var(--text-primary)]">
                      {fakeResult.reputation_before} → {fakeResult.reputation_after}
                    </span>
                  </div>
                  <p className="text-[12px] leading-4 text-[var(--text-muted)]">
                    Limitation: {fakeResult.limitation_note}
                  </p>
                  <Link
                    href="/audit"
                    className="inline-flex items-center gap-1 text-[12.5px] font-medium text-[var(--accent-text)] hover:underline"
                  >
                    View in Audit Logs
                    <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.5} />
                  </Link>
                  <JsonDisclosure label="Raw attempts" data={fakeResult} />
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div className="flex items-center justify-between gap-2">
                <CardTitle>Bad Work Detection</CardTitle>
                <Badge variant="danger">HIGH</Badge>
              </div>
              <CardDescription>
                Insecure plaintext password comparison verified via safe static AST rules.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 text-[13.5px]">
              <AttackFlowDiagram kind="bad-work" executed={Boolean(badResult)} />
              {canMutate && (
                <Button
                  variant="danger"
                  size="sm"
                  className="w-full"
                  disabled={running !== null}
                  onClick={() =>
                    void runDrill("bad", "Bad work drill", () => api.runBadWork(), setBadResult)
                  }
                >
                  {running === "bad" ? "Executing Drill…" : "Execute Bad Work Drill"}
                </Button>
              )}
              {badResult && (
                <div className="space-y-2.5 rounded-[6px] bg-[var(--bg)] p-3.5 text-[12.5px]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[var(--text-secondary)]">Gate decision</span>
                    <StatusDot tone="danger" label="AST plaintext == check" />
                  </div>
                  <div className="flex items-center justify-between border-t border-[var(--border-subtle)] pt-2">
                    <span className="text-[var(--text-secondary)]">Reputation delta</span>
                    <span className="tabular-nums font-mono font-medium text-[var(--danger-text)]">
                      {badResult.reputation_before} → {badResult.reputation_after} ({badResult.reputation_delta})
                    </span>
                  </div>
                  <div className="space-y-1">
                    {badResult.failed_checks.map((chk) => (
                      <div
                        key={chk.check_name}
                        className="flex items-center gap-1.5 font-mono text-[12px] text-[var(--danger-text)]"
                      >
                        <XCircle className="h-3.5 w-3.5 shrink-0 text-[var(--danger)]" strokeWidth={1.5} />
                        <span className="truncate">{chk.check_name}</span>
                      </div>
                    ))}
                    {badResult.passed_checks.map((chk) => (
                      <div
                        key={chk.check_name}
                        className="flex items-center gap-1.5 font-mono text-[12px] text-[var(--success-text)]"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[var(--success)]" strokeWidth={1.5} />
                        <span className="truncate">{chk.check_name}</span>
                      </div>
                    ))}
                  </div>
                  <Link
                    href="/audit"
                    className="inline-flex items-center gap-1 text-[12.5px] font-medium text-[var(--accent-text)] hover:underline"
                  >
                    View in Audit Logs
                    <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.5} />
                  </Link>
                  <JsonDisclosure label="Submitted code & AST checks" data={badResult} />
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Incident Triage Table */}
        <Card>
          <CardHeader className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle>Security Incident Queue ({filteredEvents.length})</CardTitle>
              <CardDescription>
                Real-time events persisted by authentication, trust, and control layers
              </CardDescription>
            </div>
            <div className="flex flex-wrap gap-1">
              {["ALL", "CRITICAL", "HIGH", "MEDIUM", "LOW"].map((sev) => (
                <Button
                  key={sev}
                  variant={severityFilter === sev ? "default" : "secondary"}
                  size="sm"
                  onClick={() => setSeverityFilter(sev)}
                >
                  {sev}
                </Button>
              ))}
            </div>
          </CardHeader>
          <CardContent className="p-0">
            {loading && events.length === 0 ? (
              <TableSkeleton rows={5} cols={5} />
            ) : filteredEvents.length === 0 ? (
              <div className="p-4">
                <EmptyState
                  title="No matching security incidents"
                  description="Execute any adversarial simulation above or relax the severity filter."
                />
              </div>
            ) : (
              <div className="max-h-[540px] overflow-x-auto overflow-y-auto">
                <table className="w-full min-w-[760px] text-left text-[13.5px]">
                  <thead className="sticky top-0 z-10 bg-[var(--table-head)]">
                    <tr className="border-b border-[var(--border)] text-[12px] font-medium text-[var(--text-muted)]">
                      <th className="px-4 py-2">Event Type</th>
                      <th className="px-3 py-2">Severity</th>
                      <th className="px-3 py-2">Mitigation</th>
                      <th className="px-3 py-2">Description</th>
                      <th className="px-4 py-2 text-right">UTC</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {filteredEvents.map((ev) => (
                      <tr key={ev.id} className="align-top hover:bg-[var(--surface-hover)]">
                        <td className="px-4 py-2.5 font-mono font-medium whitespace-nowrap text-[var(--text-primary)]">
                          {ev.event_type}
                        </td>
                        <td className="px-3 py-2.5">
                          <Badge
                            variant={
                              ev.severity === "CRITICAL" || ev.severity === "HIGH"
                                ? "danger"
                                : ev.severity === "MEDIUM"
                                  ? "warning"
                                  : "neutral"
                            }
                          >
                            {ev.severity}
                          </Badge>
                        </td>
                        <td className="px-3 py-2.5">
                          <StatusDot
                            tone={ev.blocked ? "success" : "danger"}
                            label={ev.blocked ? "Blocked" : "Alerted"}
                          />
                        </td>
                        <td className="max-w-lg px-3 py-2.5">
                          <p className="text-[var(--text-secondary)]">{ev.summary}</p>
                          <div className="mt-1.5">
                            <JsonDisclosure label="Metadata" data={ev.details} />
                          </div>
                        </td>
                        <td className="tabular-nums px-4 py-2.5 text-right font-mono text-[12px] whitespace-nowrap text-[var(--text-muted)]">
                          {formatDateTime(ev.created_at)}
                        </td>
                      </tr>
                    ))}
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
