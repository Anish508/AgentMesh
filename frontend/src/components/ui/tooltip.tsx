"use client";

import type { ReactNode } from "react";

export function Tooltip({
  label,
  disabled = false,
  children,
}: {
  label: string;
  disabled?: boolean;
  children: ReactNode;
}) {
  if (disabled) return <>{children}</>;
  return (
    <div className="group/tip relative flex items-center">
      {children}
      <span
        role="tooltip"
        className="pointer-events-none absolute left-full z-50 ml-2.5 hidden whitespace-nowrap rounded-[4px] border border-[var(--border-strong)] bg-[var(--surface-elevated)] px-2 py-1 text-xs font-medium text-[var(--text-primary)] group-hover/tip:block group-focus-within/tip:block"
      >
        {label}
      </span>
    </div>
  );
}
