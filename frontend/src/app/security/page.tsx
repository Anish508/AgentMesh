"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Bug,
  CheckCircle2,
  RefreshCw,
  ShieldAlert,
  UserX,
  Users,
  XCircle,
} from "lucide-react";
import { useAuth } from "@/components/auth/auth-provider";
import { AppShell } from "@/components/shell/app-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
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
  const [severityFilter, setSeverityFilter] = useState("ALL");
  const [impResult, setImpResult] = useState<ImpersonationResult | null>(null);
  const [fakeResult, setFakeResult] = useState<FakeReviewsResult | null>(null);
  const [badResult, setBadResult] = useState<BadWorkResult | null>(null);
  const [running, setRunning] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadEvents = useCallback(async () => {
    setError(null);
    try {
      setEvents(await api.securityEvents());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load security incidents.");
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
      subtitle="Adversarial simulation lab and live incident triage console"
      actions={
        <Button variant="secondary" size="sm" onClick={() => void loadEvents()}>
          <RefreshCw className="h-3 w-3" />
          Refresh
        </Button>
      }
    >
      <div className="space-y-5">
        {error && <ErrorBanner message={error} onRetry={() => void loadEvents()} />}

        {/* Three reproducible mandatory attack simulation panels */}
        <div className="grid gap-4 lg:grid-cols-3">
          <Card>
            <CardHeader>
              <div className="flex items-center justify-between gap-2">
                <CardTitle className="flex items-center gap-2">
                  <UserX className="h-4 w-4 text-[var(--danger)]" />
                  Impersonation
                </CardTitle>
                <Badge variant="danger">Critical</Badge>
              </div>
              <CardDescription>
                Attacker signs with its own key while claiming a trusted agent ID.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 text-xs">
              {canMutate && (
                <Button
                  variant="danger"
                  className="w-full"
                  disabled={running !== null}
                  onClick={() =>
                    void runDrill("imp", "Impersonation drill", () => api.runImpersonation(), setImpResult)
                  }
                >
                  {running === "imp" ? "Executing…" : "Execute Impersonation Drill"}
                </Button>
              )}
              {impResult && (
                <div className="space-y-2 rounded-[5px] border border-[var(--border-subtle)] bg-[var(--bg)] p-3">
                  <div className="flex items-center justify-between">
                    <span className="text-[var(--text-muted)]">Verdict</span>
                    <Badge variant={impResult.verification_result === "REJECTED" ? "success" : "danger"} dot>
                      {impResult.verification_result}
                    </Badge>
                  </div>
                  <p className="text-[11px] text-[var(--text-secondary)]">
                    Claimed: <strong className="font-mono">{impResult.claimed_identity.handle}</strong>
                  </p>
                  <p className="text-[11px] text-[var(--text-secondary)]">
                    Signer: <strong className="font-mono">{impResult.actual_signing_identity.handle}</strong> ({impResult.actual_signing_identity.status_after})
                  </p>
                  <p className="text-[11px] text-[var(--text-secondary)]">
                    Victim reputation delta:{" "}
                    <span className="font-mono text-[#4ade80]">{impResult.reputation_impact.victim_delta}</span>
                  </p>
                  <JsonDisclosure label="Raw report" data={impResult} />
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div className="flex items-center justify-between gap-2">
                <CardTitle className="flex items-center gap-2">
                  <Users className="h-4 w-4 text-[var(--warning)]" />
                  Fake Reviews (Sybil)
                </CardTitle>
                <Badge variant="warning">High</Badge>
              </div>
              <CardDescription>
                Self-review plus 5 Sybil accounts submit unverified 5-star ratings.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 text-xs">
              {canMutate && (
                <Button
                  variant="danger"
                  className="w-full"
                  disabled={running !== null}
                  onClick={() =>
                    void runDrill("fake", "Fake reviews drill", () => api.runFakeReviews(5), setFakeResult)
                  }
                >
                  {running === "fake" ? "Executing…" : "Execute Fake Reviews Drill"}
                </Button>
              )}
              {fakeResult && (
                <div className="space-y-2 rounded-[5px] border border-[var(--border-subtle)] bg-[var(--bg)] p-3">
                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div className="rounded bg-[var(--surface)] p-1.5">
                      <p className="text-[10px] text-[var(--text-muted)]">Attempts</p>
                      <p className="tabular-nums font-mono font-semibold">{fakeResult.review_attempts}</p>
                    </div>
                    <div className="rounded bg-[var(--surface)] p-1.5">
                      <p className="text-[10px] text-[var(--text-muted)]">Accepted</p>
                      <p className="tabular-nums font-mono font-semibold text-[#4ade80]">{fakeResult.accepted_reviews}</p>
                    </div>
                    <div className="rounded bg-[var(--surface)] p-1.5">
                      <p className="text-[10px] text-[var(--text-muted)]">Rejected</p>
                      <p className="tabular-nums font-mono font-semibold text-[#f87171]">{fakeResult.rejected_reviews}</p>
                    </div>
                  </div>
                  <p className="text-[11px] text-[var(--text-secondary)]">
                    Reputation: <span className="font-mono">{fakeResult.reputation_before} → {fakeResult.reputation_after}</span>
                  </p>
                  <p className="text-[10px] leading-4 text-[var(--text-muted)]">
                    Limitation: {fakeResult.limitation_note}
                  </p>
                  <JsonDisclosure label="Raw attempts" data={fakeResult} />
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div className="flex items-center justify-between gap-2">
                <CardTitle className="flex items-center gap-2">
                  <Bug className="h-4 w-4 text-[var(--danger)]" />
                  Bad Work Detection
                </CardTitle>
                <Badge variant="danger">High</Badge>
              </div>
              <CardDescription>
                Insecure plaintext password comparison verified via safe static AST rules.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 text-xs">
              {canMutate && (
                <Button
                  variant="danger"
                  className="w-full"
                  disabled={running !== null}
                  onClick={() =>
                    void runDrill("bad", "Bad work drill", () => api.runBadWork(), setBadResult)
                  }
                >
                  {running === "bad" ? "Executing…" : "Execute Bad Work Drill"}
                </Button>
              )}
              {badResult && (
                <div className="space-y-2 rounded-[5px] border border-[var(--border-subtle)] bg-[var(--bg)] p-3">
                  <div className="flex items-center justify-between">
                    <Badge variant="danger" dot>{badResult.verification_status}</Badge>
                    <span className="tabular-nums font-mono text-[11px] text-[#f87171]">
                      Rep {badResult.reputation_before} → {badResult.reputation_after} ({badResult.reputation_delta})
                    </span>
                  </div>
                  <div className="space-y-1">
                    {badResult.failed_checks.map((chk) => (
                      <div key={chk.check_name} className="flex items-center gap-1.5 text-[10px] text-[#fca5a5]">
                        <XCircle className="h-3 w-3 shrink-0" />
                        <span className="font-mono">{chk.check_name}</span>
                      </div>
                    ))}
                    {badResult.passed_checks.map((chk) => (
                      <div key={chk.check_name} className="flex items-center gap-1.5 text-[10px] text-[#4ade80]">
                        <CheckCircle2 className="h-3 w-3 shrink-0" />
                        <span className="font-mono">{chk.check_name}</span>
                      </div>
                    ))}
                  </div>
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
              <CardTitle className="flex items-center gap-2">
                <ShieldAlert className="h-4 w-4 text-[var(--danger)]" />
                Security Incident Queue ({filteredEvents.length})
              </CardTitle>
              <CardDescription>Real-time events persisted by authentication, trust, and control layers</CardDescription>
            </div>
            <div className="flex gap-1">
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
            {filteredEvents.length === 0 ? (
              <div className="p-5">
                <EmptyState
                  icon={ShieldAlert}
                  title="No matching security incidents"
                  description="Execute any adversarial simulation above or relax the severity filter."
                />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--border)] bg-[var(--bg)]/40 text-[10px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                      <th className="px-5 py-2.5">Event Type</th>
                      <th className="px-3 py-2.5">Severity</th>
                      <th className="px-3 py-2.5">Mitigation</th>
                      <th className="px-3 py-2.5">Description</th>
                      <th className="px-5 py-2.5 text-right">Timestamp</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {filteredEvents.map((ev) => (
                      <tr key={ev.id} className="align-top hover:bg-[var(--surface-elevated)]/50">
                        <td className="px-5 py-2.5 font-mono text-[11px] font-medium whitespace-nowrap">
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
                          <Badge variant={ev.blocked ? "teal" : "danger"} dot>
                            {ev.blocked ? "Blocked" : "Alerted"}
                          </Badge>
                        </td>
                        <td className="max-w-lg px-3 py-2.5">
                          <p className="text-[11px] text-[var(--text-secondary)]">{ev.summary}</p>
                          <div className="mt-1.5">
                            <JsonDisclosure label="Metadata" data={ev.details} />
                          </div>
                        </td>
                        <td className="tabular-nums px-5 py-2.5 text-right font-mono text-[10px] whitespace-nowrap text-[var(--text-muted)]">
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
