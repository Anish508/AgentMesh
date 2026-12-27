"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowUpDown,
  Bot,
  KeyRound,
  Plus,
  Search,
  ShieldOff,
  UserX,
} from "lucide-react";
import { useAuth } from "@/components/auth/auth-provider";
import { AppShell } from "@/components/shell/app-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { CopyButton } from "@/components/ui/copy-button";
import { Drawer } from "@/components/ui/drawer";
import { EmptyState, ErrorBanner } from "@/components/ui/empty-state";
import { TableSkeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/toast";
import { api, type AgentProfile } from "@/lib/api";
import { formatDateTime, formatScore } from "@/lib/format";

type SortKey = "name" | "reputation_score" | "domain" | "availability_status";

export default function RegistryPage() {
  const { canMutate, isAdmin } = useAuth();
  const { notify } = useToast();
  const [agents, setAgents] = useState<AgentProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [domainFilter, setDomainFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [sortKey, setSortKey] = useState<SortKey>("reputation_score");
  const [sortAsc, setSortAsc] = useState(false);

  const [selected, setSelected] = useState<AgentProfile | null>(null);
  const [showRegister, setShowRegister] = useState(false);
  const [oneTimeKey, setOneTimeKey] = useState<{ handle: string; key: string } | null>(null);
  const [confirmAction, setConfirmAction] = useState<{
    title: string;
    description: string;
    consequence: string;
    label: string;
    run: () => Promise<void>;
  } | null>(null);
  const [busy, setBusy] = useState(false);

  // Register form state
  const [handle, setHandle] = useState("");
  const [name, setName] = useState("");
  const [owner, setOwner] = useState("");
  const [description, setDescription] = useState("");
  const [domain, setDomain] = useState("supply-chain");
  const [caps, setCaps] = useState("supplier_research,evidence_extraction");
  const [perms, setPerms] = useState("read_datasets,submit_results");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await api.listAgents(true);
      setAgents(list);
      setSelected((prev) => (prev ? list.find((a) => a.id === prev.id) ?? null : null));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load agent registry.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const domains = useMemo(
    () => ["all", ...Array.from(new Set(agents.map((a) => a.domain))).sort()],
    [agents]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = agents.filter((a) => {
      if (domainFilter !== "all" && a.domain !== domainFilter) return false;
      if (statusFilter !== "all" && a.availability_status !== statusFilter) return false;
      if (!q) return true;
      return (
        a.name.toLowerCase().includes(q) ||
        a.handle.toLowerCase().includes(q) ||
        a.owner.toLowerCase().includes(q) ||
        a.capabilities.some((c) => c.capability.includes(q))
      );
    });
    list.sort((a, b) => {
      const av = a[sortKey];
      const bv = b[sortKey];
      const cmp =
        typeof av === "number" && typeof bv === "number"
          ? av - bv
          : String(av).localeCompare(String(bv));
      return sortAsc ? cmp : -cmp;
    });
    return list;
  }, [agents, domainFilter, statusFilter, search, sortKey, sortAsc]);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortAsc((v) => !v);
    } else {
      setSortKey(key);
      setSortAsc(key === "name" || key === "domain");
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await api.registerAgent({
        handle: handle.trim().toLowerCase(),
        name: name.trim(),
        owner: owner.trim(),
        description: description.trim(),
        domain: domain.trim().toLowerCase(),
        capabilities: caps
          .split(",")
          .map((c) => c.trim().toLowerCase())
          .filter(Boolean)
          .map((capability) => ({ capability, proficiency: 85 })),
        permissions: perms
          .split(",")
          .map((p) => p.trim().toLowerCase())
          .filter(Boolean)
          .map((permission) => ({ permission, scope: "network" })),
      });
      setOneTimeKey({ handle: res.agent.handle, key: res.private_key_b64 });
      setShowRegister(false);
      setHandle("");
      setName("");
      setOwner("");
      setDescription("");
      notify("success", "Agent registered", `Generated Ed25519 identity for ${res.agent.handle}.`);
      await load();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Registration failed.";
      setError(msg);
      notify("error", "Registration failed", msg);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AppShell
      title="Agent Registry"
      subtitle="Cryptographic identities, declared capabilities, least-privilege permissions, and lifecycle controls"
      actions={
        canMutate && (
          <Button size="sm" onClick={() => setShowRegister(true)}>
            <Plus className="h-3.5 w-3.5" />
            Register Agent
          </Button>
        )
      }
    >
      <div className="space-y-4">
        {error && <ErrorBanner message={error} onRetry={() => void load()} />}

        {oneTimeKey && (
          <div className="rounded-[6px] border border-[var(--warning-border)] bg-[var(--warning-soft)] p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-sm font-semibold text-[#fde68a]">
                  One-time Ed25519 private key for {oneTimeKey.handle}
                </p>
                <p className="mt-0.5 text-[13px] text-[#fcd34d]/85">
                  Save this key outside the platform now. AgentMesh stores only the public key and cannot recover it.
                </p>
              </div>
              <div className="flex gap-2">
                <CopyButton value={oneTimeKey.key} label="Copy key" />
                <Button variant="secondary" size="sm" onClick={() => setOneTimeKey(null)}>
                  Dismiss
                </Button>
              </div>
            </div>
            <pre className="mt-3 overflow-x-auto rounded-[4px] border border-[var(--warning-border)] bg-[var(--bg)] p-2.5 font-mono text-[13px] text-[#fde68a]">
              {oneTimeKey.key}
            </pre>
          </div>
        )}

        {/* Filter toolbar */}
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, handle, owner, capability…"
              className="h-9 w-full rounded-[5px] border border-[var(--border)] bg-[var(--surface)] pr-3 pl-8 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-text)] focus:outline-none"
            />
          </div>
          <select
            aria-label="Filter by domain"
            value={domainFilter}
            onChange={(e) => setDomainFilter(e.target.value)}
            className="h-9 rounded-[5px] border border-[var(--border)] bg-[var(--surface)] px-2.5 text-sm text-[var(--text-primary)]"
          >
            {domains.map((d) => (
              <option key={d} value={d}>
                {d === "all" ? "All domains" : d}
              </option>
            ))}
          </select>
          <select
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="h-9 rounded-[5px] border border-[var(--border)] bg-[var(--surface)] px-2.5 text-sm text-[var(--text-primary)]"
          >
            <option value="all">All statuses</option>
            <option value="available">Available</option>
            <option value="busy">Busy</option>
            <option value="offline">Offline</option>
            <option value="suspended">Suspended</option>
          </select>
          <span className="ml-auto font-mono text-[13px] text-[var(--text-muted)]">
            {filtered.length} / {agents.length} shown
          </span>
        </div>

        {/* Enterprise structured table */}
        <Card>
          <CardContent className="p-0">
            {loading && agents.length === 0 ? (
              <div className="p-5">
                <TableSkeleton rows={6} cols={7} />
              </div>
            ) : filtered.length === 0 ? (
              <div className="p-5">
                <EmptyState
                  icon={Bot}
                  title="No matching agents"
                  description="Adjust search/filters or register a new agent with an Ed25519 identity."
                  actionLabel={canMutate ? "Register Agent" : undefined}
                  onAction={canMutate ? () => setShowRegister(true) : undefined}
                />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-[13px]">
                  <thead>
                    <tr className="border-b border-[var(--border)] bg-[var(--bg)]/40 text-[13px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                      <th className="px-5 py-2.5">
                        <button
                          type="button"
                          onClick={() => toggleSort("name")}
                          className="inline-flex items-center gap-1 hover:text-[var(--text-primary)]"
                        >
                          Agent <ArrowUpDown className="h-3 w-3" />
                        </button>
                      </th>
                      <th className="px-3 py-2.5">
                        <button
                          type="button"
                          onClick={() => toggleSort("domain")}
                          className="inline-flex items-center gap-1 hover:text-[var(--text-primary)]"
                        >
                          Domain <ArrowUpDown className="h-3 w-3" />
                        </button>
                      </th>
                      <th className="px-3 py-2.5">Capabilities</th>
                      <th className="px-3 py-2.5">Key Status</th>
                      <th className="px-3 py-2.5">
                        <button
                          type="button"
                          onClick={() => toggleSort("availability_status")}
                          className="inline-flex items-center gap-1 hover:text-[var(--text-primary)]"
                        >
                          Status <ArrowUpDown className="h-3 w-3" />
                        </button>
                      </th>
                      <th className="px-3 py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => toggleSort("reputation_score")}
                          className="inline-flex items-center gap-1 hover:text-[var(--text-primary)]"
                        >
                          Trust <ArrowUpDown className="h-3 w-3" />
                        </button>
                      </th>
                      <th className="px-5 py-2.5 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {filtered.map((ag) => (
                      <tr
                        key={ag.id}
                        onClick={() => setSelected(ag)}
                        className="cursor-pointer transition-colors hover:bg-[var(--surface-elevated)]/70"
                      >
                        <td className="px-5 py-3">
                          <div className="flex items-center gap-2">
                            <span className="font-medium text-[var(--text-primary)]">{ag.name}</span>
                            {ag.is_system && <Badge variant="teal">Core</Badge>}
                            {ag.is_test_account && <Badge variant="neutral">Sim</Badge>}
                          </div>
                          <p className="mt-0.5 font-mono text-xs text-[var(--text-muted)]">
                            {ag.handle} · {ag.owner}
                          </p>
                        </td>
                        <td className="px-3 py-3 font-mono text-[13px] text-[var(--text-secondary)]">
                          {ag.domain}
                        </td>
                        <td className="px-3 py-3">
                          <div className="flex max-w-[240px] flex-wrap gap-1">
                            {ag.capabilities.slice(0, 2).map((c) => (
                              <Badge key={c.capability} variant="neutral">
                                {c.capability}
                              </Badge>
                            ))}
                            {ag.capabilities.length > 2 && (
                              <Badge variant="neutral">+{ag.capabilities.length - 2}</Badge>
                            )}
                          </div>
                        </td>
                        <td className="px-3 py-3">
                          {ag.active_key_id ? (
                            <span className="font-mono text-xs text-[var(--text-secondary)]">
                              {ag.active_key_id}
                            </span>
                          ) : (
                            <Badge variant="danger">Revoked</Badge>
                          )}
                        </td>
                        <td className="px-3 py-3">
                          <Badge
                            variant={
                              ag.availability_status === "available"
                                ? "success"
                                : ag.availability_status === "suspended"
                                  ? "danger"
                                  : "warning"
                            }
                            dot
                          >
                            {ag.availability_status}
                          </Badge>
                        </td>
                        <td className="tabular-nums px-3 py-3 text-right font-mono text-[13px] font-medium text-[var(--text-primary)]">
                          {formatScore(ag.reputation_score)}
                        </td>
                        <td className="px-5 py-3 text-right" onClick={(e) => e.stopPropagation()}>
                          <Button variant="secondary" size="sm" onClick={() => setSelected(ag)}>
                            Inspect
                          </Button>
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

      {/* Slide-over Agent Inspection Drawer */}
      <Drawer
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        title={selected?.name ?? ""}
        subtitle={selected ? `${selected.handle} · ${selected.id}` : undefined}
      >
        {selected && (
          <div className="space-y-6 text-xs">
            <div className="grid grid-cols-3 gap-3 rounded-[5px] border border-[var(--border)] bg-[var(--bg)] p-3.5">
              <div>
                <p className="text-xs text-[var(--text-muted)]">Trust Score</p>
                <p className="tabular-nums mt-1 text-lg font-semibold text-[var(--teal)]">
                  {formatScore(selected.reputation_score)}
                </p>
              </div>
              <div>
                <p className="text-xs text-[var(--text-muted)]">Availability</p>
                <div className="mt-1.5">
                  <Badge
                    variant={
                      selected.availability_status === "available"
                        ? "success"
                        : selected.availability_status === "suspended"
                          ? "danger"
                          : "warning"
                    }
                    dot
                  >
                    {selected.availability_status}
                  </Badge>
                </div>
              </div>
              <div>
                <p className="text-xs text-[var(--text-muted)]">Registered</p>
                <p className="mt-1.5 font-mono text-xs text-[var(--text-secondary)]">
                  {formatDateTime(selected.created_at)}
                </p>
              </div>
            </div>

            {selected.description && (
              <p className="leading-5 text-[var(--text-secondary)]">{selected.description}</p>
            )}

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <p className="font-mono text-[13px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                  Ed25519 Public Key
                </p>
                {selected.public_key && <CopyButton value={selected.public_key} label="Copy" />}
              </div>
              <pre className="break-all rounded-[4px] border border-[var(--border-subtle)] bg-[var(--bg)] p-2.5 font-mono text-xs text-[var(--text-secondary)]">
                {selected.public_key ?? "No active public key (identity revoked)."}
              </pre>
            </div>

            <div className="space-y-2">
              <p className="font-mono text-[13px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                Declared Capabilities
              </p>
              <div className="space-y-2">
                {selected.capabilities.map((c) => (
                  <div
                    key={c.capability}
                    className="rounded-[4px] border border-[var(--border-subtle)] bg-[var(--bg)] p-2.5"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-[13px] font-medium text-[var(--text-primary)]">
                        {c.capability}
                      </span>
                      <span className="tabular-nums font-mono text-xs text-[var(--text-muted)]">
                        {c.proficiency}/100
                      </span>
                    </div>
                    <div className="mt-1.5 h-1 rounded bg-[var(--surface-elevated)]">
                      <div
                        className="h-1 rounded bg-[var(--accent)]"
                        style={{ width: `${c.proficiency}%` }}
                      />
                    </div>
                    {c.description && (
                      <p className="mt-1 text-xs text-[var(--text-muted)]">{c.description}</p>
                    )}
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <p className="font-mono text-[13px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                Permissions
              </p>
              <div className="divide-y divide-[var(--border-subtle)] rounded-[4px] border border-[var(--border-subtle)] bg-[var(--bg)]">
                {selected.permissions.length === 0 ? (
                  <p className="px-3 py-2.5 text-[var(--text-muted)]">No permissions granted.</p>
                ) : (
                  selected.permissions.map((p) => (
                    <div key={p.permission} className="flex items-center justify-between gap-2 px-3 py-2">
                      <div>
                        <p className="font-mono text-[13px]">{p.permission}</p>
                        <p className="text-xs text-[var(--text-muted)]">scope: {p.scope}</p>
                      </div>
                      {p.revoked_at ? (
                        <Badge variant="danger">Revoked</Badge>
                      ) : canMutate ? (
                        <Button
                          variant="danger"
                          size="sm"
                          onClick={() =>
                            setConfirmAction({
                              title: `Revoke '${p.permission}'?`,
                              description: `Remove active permission '${p.permission}' from ${selected.name}.`,
                              consequence:
                                "The agent will immediately fail discovery eligibility and permission checks requiring this grant.",
                              label: "Revoke Permission",
                              run: async () => {
                                await api.revokePermission(selected.id, p.permission);
                                notify("success", "Permission revoked", `${p.permission} removed from ${selected.handle}.`);
                                await load();
                              },
                            })
                          }
                        >
                          <ShieldOff className="h-3 w-3" />
                          Revoke
                        </Button>
                      ) : (
                        <Badge variant="success">Active</Badge>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>

            {canMutate && (
              <div className="flex flex-wrap gap-2 border-t border-[var(--border)] pt-4">
                {selected.availability_status !== "suspended" && (
                  <Button
                    variant="danger"
                    size="sm"
                    onClick={() =>
                      setConfirmAction({
                        title: `Suspend ${selected.name}?`,
                        description: `Immediately suspend ${selected.handle}.`,
                        consequence:
                          "Suspended agents are excluded from capability discovery and blocked from submitting signed messages.",
                        label: "Suspend Agent",
                        run: async () => {
                          await api.suspendAgent(selected.id, "Suspended via registry drawer");
                          notify("success", "Agent suspended", `${selected.handle} is now suspended.`);
                          await load();
                        },
                      })
                    }
                  >
                    <UserX className="h-3 w-3" />
                    Suspend Agent
                  </Button>
                )}
                {isAdmin && selected.active_key_id && (
                  <Button
                    variant="danger"
                    size="sm"
                    onClick={() =>
                      setConfirmAction({
                        title: `Revoke Ed25519 key for ${selected.name}?`,
                        description: `Revoke active key ${selected.active_key_id}.`,
                        consequence:
                          "All future messages signed with this key will fail authentication with HTTP 401 and record a security event.",
                        label: "Revoke Key",
                        run: async () => {
                          await api.revokeKey(selected.id, "Revoked via registry drawer");
                          notify("success", "Key revoked", `Key revoked for ${selected.handle}.`);
                          await load();
                        },
                      })
                    }
                  >
                    <KeyRound className="h-3 w-3" />
                    Revoke Signing Key
                  </Button>
                )}
              </div>
            )}
          </div>
        )}
      </Drawer>

      {/* Register Agent Drawer */}
      <Drawer
        open={showRegister}
        onClose={() => setShowRegister(false)}
        title="Register New Agent"
        subtitle="Generates a fresh Ed25519 identity pair (private key returned once)"
        widthClass="max-w-md"
      >
        <form onSubmit={handleRegister} className="space-y-4 text-xs">
          <div className="space-y-1">
            <label className="text-[13px] font-medium text-[var(--text-secondary)]">Handle</label>
            <input required value={handle} onChange={(e) => setHandle(e.target.value)} placeholder="logistics-analyst" className="h-9 w-full rounded-[5px] border border-[var(--border)] bg-[var(--bg)] px-3 font-mono focus:border-[var(--accent-text)] focus:outline-none" />
          </div>
          <div className="space-y-1">
            <label className="text-[13px] font-medium text-[var(--text-secondary)]">Display Name</label>
            <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="Logistics Analyst Agent" className="h-9 w-full rounded-[5px] border border-[var(--border)] bg-[var(--bg)] px-3 focus:border-[var(--accent-text)] focus:outline-none" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-[13px] font-medium text-[var(--text-secondary)]">Owner</label>
              <input required value={owner} onChange={(e) => setOwner(e.target.value)} placeholder="Operations Team" className="h-9 w-full rounded-[5px] border border-[var(--border)] bg-[var(--bg)] px-3 focus:border-[var(--accent-text)] focus:outline-none" />
            </div>
            <div className="space-y-1">
              <label className="text-[13px] font-medium text-[var(--text-secondary)]">Domain</label>
              <input required value={domain} onChange={(e) => setDomain(e.target.value)} className="h-9 w-full rounded-[5px] border border-[var(--border)] bg-[var(--bg)] px-3 font-mono focus:border-[var(--accent-text)] focus:outline-none" />
            </div>
          </div>
          <div className="space-y-1">
            <label className="text-[13px] font-medium text-[var(--text-secondary)]">Description</label>
            <textarea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Role and operating constraints" className="w-full rounded-[5px] border border-[var(--border)] bg-[var(--bg)] px-3 py-2.5 focus:border-[var(--accent-text)] focus:outline-none" />
          </div>
          <div className="space-y-1">
            <label className="text-[13px] font-medium text-[var(--text-secondary)]">Capabilities (comma-separated)</label>
            <input required value={caps} onChange={(e) => setCaps(e.target.value)} className="h-9 w-full rounded-[5px] border border-[var(--border)] bg-[var(--bg)] px-3 font-mono focus:border-[var(--accent-text)] focus:outline-none" />
          </div>
          <div className="space-y-1">
            <label className="text-[13px] font-medium text-[var(--text-secondary)]">Permissions (comma-separated)</label>
            <input value={perms} onChange={(e) => setPerms(e.target.value)} className="h-9 w-full rounded-[5px] border border-[var(--border)] bg-[var(--bg)] px-3 font-mono focus:border-[var(--accent-text)] focus:outline-none" />
          </div>
          <div className="flex justify-end gap-2 border-t border-[var(--border)] pt-4">
            <Button variant="secondary" onClick={() => setShowRegister(false)}>Cancel</Button>
            <Button type="submit" disabled={busy}>{busy ? "Registering…" : "Create Identity"}</Button>
          </div>
        </form>
      </Drawer>

      <ConfirmDialog
        open={Boolean(confirmAction)}
        title={confirmAction?.title ?? ""}
        description={confirmAction?.description ?? ""}
        consequence={confirmAction?.consequence}
        confirmLabel={confirmAction?.label ?? "Confirm"}
        danger
        loading={busy}
        onCancel={() => setConfirmAction(null)}
        onConfirm={async () => {
          if (!confirmAction) return;
          setBusy(true);
          try {
            await confirmAction.run();
            setConfirmAction(null);
          } catch (err) {
            notify("error", "Action failed", err instanceof Error ? err.message : "Unknown error");
          } finally {
            setBusy(false);
          }
        }}
      />
    </AppShell>
  );
}
