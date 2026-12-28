"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Activity,
  Award,
  Bot,
  CornerDownLeft,
  FileSearch,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquareText,
  Network,
  OctagonX,
  PanelLeftClose,
  PanelLeftOpen,
  PlayCircle,
  Search,
  Settings,
  ShieldAlert,
  Workflow,
  X,
} from "lucide-react";
import { useAuth } from "@/components/auth/auth-provider";
import { ThemeToggle } from "@/components/theme/theme-toggle";
import { BrandMark } from "@/components/ui/brand-mark";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { DataLoader, TopProgressBar } from "@/components/ui/data-loader";
import { Tooltip } from "@/components/ui/tooltip";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";

const SIDEBAR_STORAGE_KEY = "agentmesh_sidebar_collapsed";

interface NavItem {
  label: string;
  href: string;
  group: string;
  keywords: string;
  icon: typeof LayoutDashboard;
}

interface NavGroup {
  label: string;
  items: NavItem[];
}

const NAV_GROUPS: NavGroup[] = [
  {
    label: "Workspace",
    items: [
      {
        label: "Overview",
        href: "/overview",
        group: "Workspace",
        keywords: "dashboard summary stats metrics home",
        icon: LayoutDashboard,
      },
      {
        label: "Task Orchestration",
        href: "/tasks",
        group: "Workspace",
        keywords: "orchestration dag pipeline dataset queue upload run sse",
        icon: Workflow,
      },
      {
        label: "Ask Data",
        href: "/ask",
        group: "Workspace",
        keywords: "qa questions chat csv citations business",
        icon: MessageSquareText,
      },
    ],
  },
  {
    label: "Network",
    items: [
      {
        label: "Agent Registry",
        href: "/registry",
        group: "Network",
        keywords: "agents register keys ed25519 permissions suspend",
        icon: Bot,
      },
      {
        label: "Agent Network",
        href: "/network",
        group: "Network",
        keywords: "graph topology messages edges verified",
        icon: Network,
      },
    ],
  },
  {
    label: "Trust & Safety",
    items: [
      {
        label: "Trust & Reputation",
        href: "/reputation",
        group: "Trust & Safety",
        keywords: "scores ledger reviews sybil rating",
        icon: Award,
      },
      {
        label: "Security Center",
        href: "/security",
        group: "Trust & Safety",
        keywords: "attacks impersonation fake reviews bad work ast incidents",
        icon: ShieldAlert,
      },
      {
        label: "Audit Logs",
        href: "/audit",
        group: "Trust & Safety",
        keywords: "history events export snapshot trace",
        icon: FileSearch,
      },
    ],
  },
  {
    label: "System",
    items: [
      {
        label: "Settings & Control",
        href: "/settings",
        group: "System",
        keywords: "emergency stop kill switch health redis neon llm groq gemini",
        icon: Settings,
      },
    ],
  },
];

const ALL_NAV_ITEMS: NavItem[] = NAV_GROUPS.flatMap((g) => g.items);

function getInitials(email: string): string {
  const local = email.split("@")[0] ?? "OP";
  const parts = local.split(/[._-]/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return local.slice(0, 2).toUpperCase();
}

export function AppShell({
  title,
  subtitle,
  actions,
  loading = false,
  sseLive = false,
  children,
}: {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
  loading?: boolean;
  sseLive?: boolean;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, loading: authLoading, logout, canMutate, isAdmin } = useAuth();
  const { notify } = useToast();

  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [emergencyStop, setEmergencyStop] = useState<boolean | null>(null);
  const [emergencyReason, setEmergencyReason] = useState<string | null>(null);
  const [stopDialogOpen, setStopDialogOpen] = useState(false);
  const [stopBusy, setStopBusy] = useState(false);
  const [resumeBusy, setResumeBusy] = useState(false);

  // Command palette state (⌘K / Ctrl+K)
  const [cmdOpen, setCmdOpen] = useState(false);
  const [cmdQuery, setCmdQuery] = useState("");
  const [cmdIndex, setCmdIndex] = useState(0);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(SIDEBAR_STORAGE_KEY);
      if (saved === "1") setCollapsed(true);
    } catch {
      // Ignore storage errors
    }
  }, []);

  useEffect(() => {
    if (!authLoading && !user) {
      router.replace("/login");
    }
  }, [authLoading, user, router]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCmdOpen((prev) => {
          if (!prev) {
            setCmdQuery("");
            setCmdIndex(0);
          }
          return !prev;
        });
      }
      if (e.key === "Escape" && cmdOpen) {
        setCmdOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [cmdOpen]);

  useEffect(() => {
    if (!user) return;
    let active = true;
    api
      .networkState()
      .then((s) => {
        if (active) {
          setEmergencyStop(s.emergency_stop);
          setEmergencyReason(s.emergency_reason);
        }
      })
      .catch(() => {
        if (active) {
          setEmergencyStop(null);
          setEmergencyReason(null);
        }
      });
    return () => {
      active = false;
    };
  }, [pathname, user]);

  const cmdMatches = useMemo(() => {
    const q = cmdQuery.trim().toLowerCase();
    if (!q) return ALL_NAV_ITEMS;
    return ALL_NAV_ITEMS.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.group.toLowerCase().includes(q) ||
        item.keywords.includes(q)
    );
  }, [cmdQuery]);

  const navigateCmd = (href: string) => {
    setCmdOpen(false);
    setCmdQuery("");
    router.push(href);
  };

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SIDEBAR_STORAGE_KEY, next ? "1" : "0");
      } catch {
        // Ignore storage errors
      }
      return next;
    });
    setUserMenuOpen(false);
  };

  const handleLogout = () => {
    logout();
    router.replace("/login");
  };

  const handleEmergencyStop = async () => {
    setStopBusy(true);
    try {
      const reasonText = "Triggered from global utility bar";
      await api.emergencyStop(reasonText);
      setEmergencyStop(true);
      setEmergencyReason(reasonText);
      setStopDialogOpen(false);
      notify("info", "Emergency stop activated", "Active tasks halted and new assignments blocked.");
    } catch (err) {
      notify("error", "Emergency stop failed", err instanceof Error ? err.message : "Error");
    } finally {
      setStopBusy(false);
    }
  };

  const handleResumeNetwork = async () => {
    setResumeBusy(true);
    try {
      await api.resumeNetwork();
      setEmergencyStop(false);
      setEmergencyReason(null);
      notify("success", "Network resumed", "Task execution and agent assignments are active again.");
    } catch (err) {
      notify("error", "Resume failed", err instanceof Error ? err.message : "Error");
    } finally {
      setResumeBusy(false);
    }
  };

  if (authLoading || !user) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[var(--bg)]">
        <DataLoader
          label={authLoading ? "Verifying operator session…" : "Redirecting to sign in…"}
        />
      </main>
    );
  }

  const renderSidebar = (isMobile = false) => {
    const isNarrow = !isMobile && collapsed;
    return (
      <div className="flex h-full flex-col bg-[var(--rail)]">
        {/* Brand Header */}
        <div
          className={cn(
            "flex h-[52px] shrink-0 items-center border-b border-[var(--border-subtle)]",
            isNarrow ? "justify-center px-2" : "justify-between px-3.5"
          )}
        >
          <Link
            href="/overview"
            onClick={() => setMobileOpen(false)}
            className="flex min-w-0 items-center gap-2.5 text-[var(--text-primary)]"
          >
            <BrandMark className="h-[18px] w-[18px] shrink-0" />
            {!isNarrow && (
              <span className="truncate text-[15px] font-semibold tracking-[-0.02em]">
                AgentMesh
              </span>
            )}
          </Link>
          {isMobile && (
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              className="rounded p-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              aria-label="Close navigation menu"
            >
              <X className="h-4 w-4" strokeWidth={1.5} />
            </button>
          )}
        </div>

        {/* Grouped Navigation */}
        <nav
          aria-label="Main navigation"
          className={cn(
            "flex-1 space-y-5 py-4",
            isNarrow ? "overflow-visible px-2" : "overflow-y-auto px-2.5"
          )}
        >
          {NAV_GROUPS.map((group) => (
            <div key={group.label}>
              {!isNarrow && (
                <p className="mb-1.5 px-2.5 text-[11.5px] font-medium text-[var(--text-muted)]">
                  {group.label}
                </p>
              )}
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active =
                    pathname.startsWith(item.href) ||
                    (item.href === "/tasks" && pathname.startsWith("/orchestration"));
                  const linkEl = (
                    <Link
                      key={item.href}
                      href={item.href}
                      onClick={() => setMobileOpen(false)}
                      aria-current={active ? "page" : undefined}
                      aria-label={isNarrow ? item.label : undefined}
                      className={cn(
                        "flex items-center rounded-[5px] text-[13.5px] transition-colors",
                        isNarrow ? "mx-auto h-9 w-9 justify-center" : "h-9 gap-2.5 px-2.5",
                        active
                          ? "bg-[var(--surface-elevated)] font-medium text-[var(--text-primary)]"
                          : "text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]"
                      )}
                    >
                      <Icon
                        strokeWidth={1.5}
                        className={cn(
                          "h-4 w-4 shrink-0",
                          active ? "text-[var(--text-primary)]" : "text-[var(--text-secondary)]"
                        )}
                      />
                      {!isNarrow && <span className="truncate">{item.label}</span>}
                    </Link>
                  );
                  return (
                    <Tooltip key={item.href} label={item.label} disabled={!isNarrow}>
                      {linkEl}
                    </Tooltip>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        {/* User Footer */}
        <div className="relative border-t border-[var(--border-subtle)] p-2.5">
          {isNarrow ? (
            <div className="flex justify-center">
              <button
                type="button"
                onClick={() => setUserMenuOpen((v) => !v)}
                title={user.email}
                aria-label="Account menu"
                className="flex h-8 w-8 items-center justify-center rounded-[5px] bg-[var(--surface)] font-mono text-[11px] font-medium text-[var(--text-primary)] hover:bg-[var(--surface-elevated)]"
              >
                {getInitials(user.email)}
              </button>
              {userMenuOpen && (
                <div className="absolute bottom-12 left-2 z-50 w-52 rounded-[6px] border border-[var(--border-strong)] bg-[var(--surface)] p-2.5">
                  <p className="truncate text-xs font-medium text-[var(--text-primary)]">
                    {user.email}
                  </p>
                  <p className="mt-0.5 font-mono text-[11px] text-[var(--text-secondary)]">
                    role: {user.role}
                  </p>
                  <Button
                    variant="secondary"
                    size="sm"
                    className="mt-2.5 w-full justify-start"
                    onClick={handleLogout}
                  >
                    <LogOut className="h-3.5 w-3.5" strokeWidth={1.5} />
                    Sign out
                  </Button>
                </div>
              )}
            </div>
          ) : (
            <div className="flex items-center justify-between gap-2 px-1">
              <div className="flex min-w-0 items-center gap-2.5">
                <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[4px] bg-[var(--surface)] font-mono text-[11px] font-medium text-[var(--text-primary)]">
                  {getInitials(user.email)}
                </div>
                <div className="min-w-0 leading-tight" title={user.email}>
                  <p className="truncate text-xs font-medium text-[var(--text-primary)]">
                    {user.email}
                  </p>
                  <p className="font-mono text-[11px] text-[var(--text-secondary)]">{user.role}</p>
                </div>
              </div>
              <Button
                variant="ghost"
                size="icon"
                onClick={handleLogout}
                title="Sign out"
                aria-label="Sign out"
              >
                <LogOut className="h-3.5 w-3.5" strokeWidth={1.5} />
              </Button>
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="flex min-h-screen bg-[var(--bg)] text-[var(--text-primary)]">
      {/* Desktop collapsible rail */}
      <aside
        className={cn(
          "hidden shrink-0 border-r border-[var(--border-subtle)] transition-[width] duration-150 lg:block",
          collapsed ? "w-14" : "w-60"
        )}
      >
        <div className="sticky top-0 h-screen">{renderSidebar(false)}</div>
      </aside>

      {/* Mobile slide-over drawer */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-50 flex lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Navigation"
        >
          <div className="w-60 border-r border-[var(--border)]">{renderSidebar(true)}</div>
          <button
            type="button"
            aria-label="Close navigation"
            className="flex-1 bg-[var(--overlay)]"
            onClick={() => setMobileOpen(false)}
          />
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Minimal sticky top utility bar */}
        <header className="sticky top-0 z-30 flex h-[52px] shrink-0 items-center justify-between gap-3 border-b border-[var(--border-subtle)] bg-[var(--bg)]/95 px-4 backdrop-blur-sm sm:px-6">
          <div className="flex min-w-0 items-center gap-2">
            <Button
              variant="ghost"
              size="icon"
              className="lg:hidden"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation menu"
            >
              <Menu className="h-4 w-4" strokeWidth={1.5} />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="hidden lg:inline-flex"
              onClick={toggleCollapsed}
              title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
              aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            >
              {collapsed ? (
                <PanelLeftOpen className="h-4 w-4" strokeWidth={1.5} />
              ) : (
                <PanelLeftClose className="h-4 w-4" strokeWidth={1.5} />
              )}
            </Button>

            <span className="hidden h-4 w-px bg-[var(--border)] sm:inline-block" />

            <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5 text-[14px]">
              <Link
                href="/overview"
                className="hidden text-[var(--text-secondary)] hover:text-[var(--text-primary)] sm:inline"
              >
                AgentMesh
              </Link>
              <span className="hidden text-[var(--text-muted)] sm:inline">/</span>
              <span className="truncate font-medium text-[var(--text-primary)]">{title}</span>
            </nav>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {sseLive && (
              <span className="hidden items-center gap-1.5 rounded-[4px] border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2 py-0.5 font-mono text-[11px] text-[var(--accent-text)] sm:inline-flex">
                <Activity className="h-3 w-3 animate-pulse" strokeWidth={1.5} />
                SSE Live
              </span>
            )}

            <button
              type="button"
              onClick={() => {
                setCmdQuery("");
                setCmdIndex(0);
                setCmdOpen(true);
              }}
              aria-label="Open quick jump menu"
              className="hidden h-8 items-center gap-2 rounded-[5px] bg-[var(--surface)] px-2.5 text-[12.5px] text-[var(--text-secondary)] transition-colors hover:bg-[var(--surface-elevated)] hover:text-[var(--text-primary)] md:inline-flex"
            >
              <Search className="h-3.5 w-3.5" strokeWidth={1.5} />
              <span>Jump to…</span>
              <kbd className="rounded bg-[var(--bg)] px-1.5 py-0.5 font-mono text-[10.5px] text-[var(--text-muted)]">
                ⌘K
              </kbd>
            </button>

            {emergencyStop === true ? (
              <Link
                href="/settings"
                className="inline-flex items-center gap-1.5 rounded-[4px] border border-[var(--danger-border)] bg-[var(--danger-soft)] px-2 py-0.5 text-[12px] font-medium text-[var(--danger-text)]"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-[var(--danger)]" />
                Halted
              </Link>
            ) : emergencyStop === false ? (
              <Link
                href="/settings"
                className="hidden items-center gap-1.5 rounded-[4px] bg-[var(--surface)] px-2 py-0.5 text-[12px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] sm:inline-flex"
                title="Emergency stop is inactive"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-[var(--success)]" />
                Operational
              </Link>
            ) : null}

            <ThemeToggle />

            {actions}

            {canMutate && emergencyStop !== true && (
              <Button
                variant="danger"
                size="sm"
                className="hidden sm:inline-flex"
                onClick={() => setStopDialogOpen(true)}
              >
                <OctagonX className="h-3.5 w-3.5" strokeWidth={1.5} />
                Emergency Stop
              </Button>
            )}
          </div>

          <TopProgressBar active={loading} />
        </header>

        {/* Persistent global Emergency Stop Banner across every route */}
        {emergencyStop === true && (
          <div
            role="alert"
            className="border-b border-[var(--danger-border)] bg-[var(--danger-soft)] px-4 py-2.5 sm:px-6"
          >
            <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-2.5 text-[13.5px] text-[var(--danger-text)]">
                <OctagonX className="h-4 w-4 shrink-0" strokeWidth={1.75} />
                <p className="truncate">
                  <strong className="font-semibold">Network halted:</strong>{" "}
                  {emergencyReason || "Global emergency stop is active. New tasks return HTTP 423."}
                </p>
              </div>
              {isAdmin ? (
                <Button
                  size="sm"
                  onClick={() => void handleResumeNetwork()}
                  disabled={resumeBusy}
                >
                  <PlayCircle className="h-3.5 w-3.5" strokeWidth={1.5} />
                  {resumeBusy ? "Resuming…" : "Resume Network"}
                </Button>
              ) : (
                <span className="text-[12px] text-[var(--danger-text)]">
                  Admin role required to resume
                </span>
              )}
            </div>
          </div>
        )}

        {/* Page Context Heading */}
        {subtitle && (
          <div className="border-b border-[var(--border-subtle)] bg-[var(--bg)] px-5 py-4 sm:px-6">
            <div className="mx-auto max-w-[1440px]">
              <h1 className="text-[22px] font-semibold tracking-[-0.025em] text-[var(--text-primary)]">
                {title}
              </h1>
              <p className="mt-1 text-[14px] text-[var(--text-secondary)]">{subtitle}</p>
            </div>
          </div>
        )}

        <main className="mx-auto w-full max-w-[1440px] flex-1 p-5 sm:p-6">{children}</main>
      </div>

      {/* Lightweight ⌘K Command Palette */}
      {cmdOpen && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center bg-[var(--overlay)] px-4 pt-[12vh]"
          role="dialog"
          aria-modal="true"
          aria-label="Quick navigation"
          onClick={() => setCmdOpen(false)}
        >
          <div
            className="w-full max-w-lg overflow-hidden rounded-[8px] border border-[var(--border-strong)] bg-[var(--surface)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2.5 border-b border-[var(--border-subtle)] px-3.5 py-2.5">
              <Search className="h-4 w-4 text-[var(--text-muted)]" strokeWidth={1.5} />
              <input
                autoFocus
                value={cmdQuery}
                onChange={(e) => {
                  setCmdQuery(e.target.value);
                  setCmdIndex(0);
                }}
                onKeyDown={(e) => {
                  if (e.key === "ArrowDown") {
                    e.preventDefault();
                    setCmdIndex((i) => Math.min(i + 1, Math.max(0, cmdMatches.length - 1)));
                  } else if (e.key === "ArrowUp") {
                    e.preventDefault();
                    setCmdIndex((i) => Math.max(i - 1, 0));
                  } else if (e.key === "Enter" && cmdMatches[cmdIndex]) {
                    e.preventDefault();
                    navigateCmd(cmdMatches[cmdIndex].href);
                  }
                }}
                placeholder="Jump to page (Overview, Ask Data, Security, Audit…)"
                className="flex-1 bg-transparent text-[14px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setCmdOpen(false)}
                className="rounded px-1.5 py-0.5 font-mono text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                ESC
              </button>
            </div>
            <div className="max-h-72 overflow-y-auto p-1.5">
              {cmdMatches.length === 0 ? (
                <p className="px-3 py-6 text-center text-[13px] text-[var(--text-muted)]">
                  No matching views.
                </p>
              ) : (
                cmdMatches.map((item, idx) => {
                  const Icon = item.icon;
                  const active = idx === cmdIndex;
                  return (
                    <button
                      key={item.href}
                      type="button"
                      onMouseEnter={() => setCmdIndex(idx)}
                      onClick={() => navigateCmd(item.href)}
                      className={cn(
                        "flex w-full items-center justify-between gap-3 rounded-[5px] px-3 py-2 text-left text-[13.5px] transition-colors",
                        active
                          ? "bg-[var(--surface-elevated)] text-[var(--text-primary)]"
                          : "text-[var(--text-secondary)] hover:bg-[var(--surface-hover)]"
                      )}
                    >
                      <span className="flex items-center gap-2.5">
                        <Icon className="h-4 w-4 text-[var(--text-muted)]" strokeWidth={1.5} />
                        <span>{item.label}</span>
                      </span>
                      <span className="flex items-center gap-2 text-[11.5px] text-[var(--text-muted)]">
                        <span>{item.group}</span>
                        {active && <CornerDownLeft className="h-3.5 w-3.5" strokeWidth={1.5} />}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={stopDialogOpen}
        title="Activate Global Emergency Stop?"
        description="Immediately halts all active orchestration runs across AgentMesh."
        consequence="All pending and running tasks will be cancelled and new task creation will return HTTP 423 Locked until an administrator clicks Resume Network."
        confirmLabel="Halt Network"
        danger
        loading={stopBusy}
        onCancel={() => setStopDialogOpen(false)}
        onConfirm={() => void handleEmergencyStop()}
      />
    </div>
  );
}
