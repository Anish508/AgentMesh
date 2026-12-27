"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  AlertOctagon,
  Award,
  Bot,
  FileSearch,
  LayoutDashboard,
  LogOut,
  Menu,
  Network,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Workflow,
  X,
} from "lucide-react";
import { useAuth } from "@/components/auth/auth-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";

interface NavGroup {
  label: string;
  items: Array<{
    label: string;
    href: string;
    icon: typeof LayoutDashboard;
  }>;
}

const NAV_GROUPS: NavGroup[] = [
  {
    label: "Operations",
    items: [
      { label: "Overview", href: "/", icon: LayoutDashboard },
      { label: "Task Orchestration", href: "/tasks", icon: Workflow },
      { label: "Agent Network", href: "/network", icon: Network },
    ],
  },
  {
    label: "Trust & Identity",
    items: [
      { label: "Agent Registry", href: "/registry", icon: Bot },
      { label: "Trust & Reputation", href: "/reputation", icon: Award },
      { label: "Security Center", href: "/security", icon: ShieldAlert },
    ],
  },
  {
    label: "Governance",
    items: [
      { label: "Audit Logs", href: "/audit", icon: FileSearch },
      { label: "Settings & Control", href: "/settings", icon: Settings },
    ],
  },
];

export function AppShell({
  title,
  subtitle,
  actions,
  children,
}: {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const { user, logout } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [emergencyStop, setEmergencyStop] = useState<boolean | null>(null);

  useEffect(() => {
    let active = true;
    api
      .networkState()
      .then((s) => {
        if (active) setEmergencyStop(s.emergency_stop);
      })
      .catch(() => {
        if (active) setEmergencyStop(null);
      });
    return () => {
      active = false;
    };
  }, [pathname]);

  const sidebarContent = (
    <div className="flex h-full flex-col bg-[var(--surface)]">
      <div className="flex h-14 items-center justify-between border-b border-[var(--border)] px-4">
        <Link href="/" className="flex items-center gap-2.5" onClick={() => setMobileOpen(false)}>
          <div className="flex h-7 w-7 items-center justify-center rounded-[5px] border border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent)]">
            <ShieldCheck className="h-3.5 w-3.5" />
          </div>
          <div className="leading-none">
            <p className="text-[13px] font-semibold tracking-tight text-[var(--text-primary)]">
              AgentMesh
            </p>
            <p className="mt-1 font-mono text-[9px] uppercase tracking-[0.12em] text-[var(--text-muted)]">
              Trust Network
            </p>
          </div>
        </Link>
        <button
          type="button"
          className="rounded p-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)] lg:hidden"
          onClick={() => setMobileOpen(false)}
          aria-label="Close navigation menu"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <nav className="flex-1 space-y-5 overflow-y-auto px-2.5 py-4" aria-label="Main navigation">
        {NAV_GROUPS.map((group) => (
          <div key={group.label}>
            <p className="mb-1.5 px-2.5 font-mono text-[10px] font-medium uppercase tracking-[0.1em] text-[var(--text-muted)]">
              {group.label}
            </p>
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const Icon = item.icon;
                const active =
                  item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMobileOpen(false)}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "relative flex items-center gap-2.5 rounded-[4px] px-2.5 py-1.5 text-[12px] transition-colors",
                      active
                        ? "bg-[var(--surface-elevated)] font-medium text-[var(--text-primary)] before:absolute before:top-1 before:bottom-1 before:left-0 before:w-[2px] before:rounded-r before:bg-[var(--accent)]"
                        : "text-[var(--text-secondary)] hover:bg-[var(--surface-elevated)]/60 hover:text-[var(--text-primary)]"
                    )}
                  >
                    <Icon
                      className={cn(
                        "h-3.5 w-3.5 shrink-0",
                        active ? "text-[var(--accent)]" : "text-[var(--text-muted)]"
                      )}
                    />
                    <span className="truncate">{item.label}</span>
                  </Link>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      <div className="border-t border-[var(--border)] p-3">
        {user && (
          <div className="flex items-center justify-between gap-2 rounded-[5px] border border-[var(--border-subtle)] bg-[var(--bg)] px-2.5 py-2">
            <div className="min-w-0">
              <p className="truncate text-[11px] font-medium text-[var(--text-primary)]">
                {user.email}
              </p>
              <p className="mt-0.5 font-mono text-[10px] uppercase tracking-wider text-[var(--teal)]">
                {user.role}
              </p>
            </div>
            <Button
              variant="ghost"
              size="icon"
              onClick={logout}
              title="Sign out"
              aria-label="Sign out"
            >
              <LogOut className="h-3.5 w-3.5" />
            </Button>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-[var(--bg)] text-[var(--text-primary)]">
      {/* Desktop persistent sidebar */}
      <aside className="hidden w-60 shrink-0 border-r border-[var(--border)] lg:block">
        <div className="sticky top-0 h-screen">{sidebarContent}</div>
      </aside>

      {/* Mobile slide-over navigation drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden" role="dialog" aria-modal="true" aria-label="Navigation">
          <div className="w-64 border-r border-[var(--border)]">{sidebarContent}</div>
          <button
            type="button"
            aria-label="Close navigation"
            className="flex-1 bg-black/60"
            onClick={() => setMobileOpen(false)}
          />
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex min-h-14 flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] bg-[var(--surface)]/95 px-4 py-2.5 backdrop-blur-sm sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <Button
              variant="ghost"
              size="icon"
              className="lg:hidden"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation menu"
            >
              <Menu className="h-4 w-4" />
            </Button>
            <div className="min-w-0">
              <h1 className="truncate text-[14px] font-semibold tracking-[-0.01em] text-[var(--text-primary)]">
                {title}
              </h1>
              {subtitle && (
                <p className="truncate text-[11px] text-[var(--text-secondary)]">{subtitle}</p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            {emergencyStop === true ? (
              <Link href="/settings">
                <Badge variant="danger" dot>
                  <AlertOctagon className="h-3 w-3" />
                  Emergency Stop
                </Badge>
              </Link>
            ) : emergencyStop === false ? (
              <Link href="/settings" className="hidden sm:inline-flex">
                <Badge variant="teal" dot>
                  Operational
                </Badge>
              </Link>
            ) : null}
            {actions}
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1400px] flex-1 p-4 sm:p-6">
          {children}
        </main>
      </div>
    </div>
  );
}
