"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Download, RefreshCw, Search } from "lucide-react";
import { useAuth } from "@/components/auth/auth-provider";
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
import { CopyButton } from "@/components/ui/copy-button";
import { TableSkeleton } from "@/components/ui/data-loader";
import { EmptyState, ErrorBanner } from "@/components/ui/empty-state";
import { JsonDisclosure } from "@/components/ui/json-disclosure";
import { useToast } from "@/components/ui/toast";
import { api, type AuditLogItem } from "@/lib/api";
import { formatDateTime, shortId } from "@/lib/format";

const PAGE_SIZE = 15;

export default function AuditPage() {
  const { isAdmin } = useAuth();
  const { notify } = useToast();
  const [logs, setLogs] = useState<AuditLogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [actorFilter, setActorFilter] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setLogs(await api.auditLogs(actorFilter || undefined));
      setPage(1);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load audit logs.");
    } finally {
      setLoading(false);
    }
  }, [actorFilter]);

  useEffect(() => {
    void load();
  }, [load]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return logs;
    return logs.filter(
      (l) =>
        l.action.toLowerCase().includes(q) ||
        l.entity_type.toLowerCase().includes(q) ||
        (l.actor_id ?? "").toLowerCase().includes(q) ||
        (l.task_id ?? "").toLowerCase().includes(q) ||
        JSON.stringify(l.details).toLowerCase().includes(q)
    );
  }, [logs, query]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const slice = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const handleExport = async () => {
    setExporting(true);
    try {
      const res = await api.exportAuditLogs();
      const blob = new Blob([JSON.stringify(res.snapshot, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "agentmesh-audit-export.json";
      a.click();
      URL.revokeObjectURL(url);
      notify(
        "success",
        "Audit snapshot exported",
        res.storage
          ? `Stored in Neon Object Storage (${String(res.storage.key)}).`
          : "Downloaded locally; Object Storage unavailable from current environment."
      );
    } catch (err) {
      notify("error", "Export failed", err instanceof Error ? err.message : "Error");
    } finally {
      setExporting(false);
    }
  };

  return (
    <AppShell
      title="Audit Logs"
      subtitle="Chronological, tamper-evident operational trace across human, agent, and system actors"
      loading={loading || exporting}
      actions={
        <>
          <Button variant="secondary" size="sm" onClick={() => void load()} disabled={loading}>
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} strokeWidth={1.5} />
            Refresh
          </Button>
          {isAdmin && (
            <Button size="sm" onClick={() => void handleExport()} disabled={exporting}>
              <Download className="h-3.5 w-3.5" strokeWidth={1.5} />
              {exporting ? "Exporting…" : "Export Snapshot"}
            </Button>
          )}
        </>
      }
    >
      <div className="space-y-4">
        {error && <ErrorBanner message={error} onRetry={() => void load()} />}

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[220px] max-w-sm flex-1">
            <Search
              className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]"
              strokeWidth={1.5}
            />
            <input
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(1);
              }}
              placeholder="Filter action, actor, entity, task ID…"
              className="h-9 w-full rounded-[5px] border border-[var(--border)] bg-[var(--surface)] pr-3 pl-8 text-[13.5px] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-text)] focus:outline-none"
            />
          </div>
          <div className="flex flex-wrap gap-1">
            {["", "human", "agent", "system"].map((actor) => (
              <Button
                key={actor || "all"}
                variant={actorFilter === actor ? "default" : "secondary"}
                size="sm"
                onClick={() => setActorFilter(actor)}
              >
                {actor || "All actors"}
              </Button>
            ))}
          </div>
          <span className="tabular-nums ml-auto font-mono text-[13.5px] text-[var(--text-muted)]">
            {filtered.length} records
          </span>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Activity Ledger</CardTitle>
            <CardDescription className="font-mono">
              page {page} / {totalPages} · ordered newest first
            </CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            {loading && logs.length === 0 ? (
              <TableSkeleton rows={6} cols={5} />
            ) : slice.length === 0 ? (
              <div className="p-4">
                <EmptyState
                  title="No matching audit events"
                  description="Broaden your search filter or perform operations across tasks, registry, or security center."
                />
              </div>
            ) : (
              <div className="max-h-[600px] overflow-auto">
                <table className="w-full text-left text-[13.5px]">
                  <thead className="sticky top-0 z-10 bg-[var(--table-head)]">
                    <tr className="border-b border-[var(--border)] font-mono text-[12px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                      <th className="px-4 py-2">Timestamp (UTC)</th>
                      <th className="px-3 py-2">Actor</th>
                      <th className="px-3 py-2">Action</th>
                      <th className="px-3 py-2">Entity / Task</th>
                      <th className="px-4 py-2">Details</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {slice.map((log) => (
                      <tr key={log.id} className="align-top hover:bg-[var(--surface-hover)]">
                        <td className="tabular-nums px-4 py-2.5 font-mono text-[12px] whitespace-nowrap text-[var(--text-muted)]">
                          {formatDateTime(log.created_at)}
                        </td>
                        <td className="px-3 py-2.5">
                          <Badge
                            variant={
                              log.actor_type === "human"
                                ? "accent"
                                : log.actor_type === "agent"
                                  ? "teal"
                                  : "neutral"
                            }
                          >
                            {log.actor_type}
                          </Badge>
                          <p className="mt-1 font-mono text-[12px] text-[var(--text-muted)]">
                            {log.actor_id ?? "—"}
                          </p>
                        </td>
                        <td className="px-3 py-2.5 font-mono font-medium whitespace-nowrap text-[var(--text-primary)]">
                          {log.action}
                        </td>
                        <td className="px-3 py-2.5 font-mono text-[12px] text-[var(--text-secondary)]">
                          <p>{log.entity_type}</p>
                          {log.task_id && (
                            <div className="mt-1 flex items-center gap-1.5 text-[var(--text-muted)]">
                              <span>task:{shortId(log.task_id, 8)}</span>
                              <CopyButton value={log.task_id} />
                            </div>
                          )}
                        </td>
                        <td className="min-w-[240px] max-w-md px-4 py-2.5">
                          <JsonDisclosure label="Inspect details" data={log.details} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>

        {totalPages > 1 && (
          <div className="flex items-center justify-end gap-2">
            <Button
              variant="secondary"
              size="sm"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              <ChevronLeft className="h-3.5 w-3.5" strokeWidth={1.5} />
              Previous
            </Button>
            <span className="tabular-nums font-mono text-[13.5px] text-[var(--text-secondary)]">
              {page} / {totalPages}
            </span>
            <Button
              variant="secondary"
              size="sm"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            >
              Next
              <ChevronRight className="h-3.5 w-3.5" strokeWidth={1.5} />
            </Button>
          </div>
        )}
      </div>
    </AppShell>
  );
}
