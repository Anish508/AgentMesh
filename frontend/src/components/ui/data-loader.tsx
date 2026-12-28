"use client";

import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

export function TopProgressBar({ active }: { active: boolean }) {
  if (!active) return null;
  return (
    <div
      role="progressbar"
      aria-label="Loading data"
      className="pointer-events-none absolute right-0 bottom-0 left-0 h-[1.5px] overflow-hidden bg-[var(--border-subtle)]"
    >
      <div className="animate-mesh-progress h-full w-1/3 bg-[var(--accent)]" />
    </div>
  );
}

export function DataLoader({
  label = "Loading data…",
  compact = false,
  className,
}: {
  label?: string;
  compact?: boolean;
  className?: string;
}) {
  const [elapsedMs, setElapsedMs] = useState(0);

  useEffect(() => {
    const start = Date.now();
    const timer = window.setInterval(() => {
      setElapsedMs(Date.now() - start);
    }, 250);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        "flex items-center justify-center gap-3 text-[var(--text-secondary)]",
        compact ? "py-4 text-xs" : "flex-col py-12 text-[13px]",
        className
      )}
    >
      <div className="relative h-4 w-4 shrink-0">
        <div className="absolute inset-0 rounded-full border-[1.5px] border-[var(--spinner-track)]" />
        <div className="absolute inset-0 animate-spin rounded-full border-[1.5px] border-transparent border-t-[var(--text-primary)]" />
      </div>
      <div className={cn("flex items-center gap-2", !compact && "flex-col gap-1")}>
        <span className="font-medium text-[var(--text-primary)]">{label}</span>
        {elapsedMs >= 500 && (
          <span className="tabular-nums font-mono text-[11px] text-[var(--text-secondary)]">
            {(elapsedMs / 1000).toFixed(1)}s elapsed
          </span>
        )}
      </div>
    </div>
  );
}

export function MetricStripSkeleton({ count = 7 }: { count?: number }) {
  return (
    <div className="grid grid-cols-2 divide-x divide-y divide-[var(--border)] overflow-hidden rounded-[6px] border border-[var(--border)] bg-[var(--surface)] sm:grid-cols-4 lg:grid-cols-7 lg:divide-y-0">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="space-y-2 px-4 py-3.5">
          <div className="skeleton-shimmer h-3 w-20 rounded-[3px]" />
          <div className="skeleton-shimmer h-6 w-12 rounded-[3px]" />
          <div className="skeleton-shimmer h-2.5 w-24 rounded-[3px]" />
        </div>
      ))}
    </div>
  );
}

export function TableSkeleton({ rows = 5, cols = 5 }: { rows?: number; cols?: number }) {
  return (
    <div className="space-y-2.5 p-4" aria-label="Loading table rows" role="status">
      {Array.from({ length: rows }).map((_, r) => (
        <div
          key={r}
          className="grid gap-3"
          style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
        >
          {Array.from({ length: cols }).map((__, c) => (
            <div key={c} className="skeleton-shimmer h-4 w-full rounded-[3px]" />
          ))}
        </div>
      ))}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden="true" className={cn("skeleton-shimmer rounded-[4px]", className)} />;
}
