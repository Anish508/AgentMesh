import type { HTMLAttributes } from "react";
import { cn } from "@/lib/utils";

export type BadgeVariant = "neutral" | "success" | "warning" | "danger" | "accent" | "teal";

const variantStyles: Record<BadgeVariant, string> = {
  neutral: "border-[var(--border)] bg-[var(--surface-elevated)] text-[var(--text-secondary)]",
  success: "border-[var(--success-border)] bg-[var(--success-soft)] text-[#4ade80]",
  warning: "border-[var(--warning-border)] bg-[var(--warning-soft)] text-[#fbbf24]",
  danger: "border-[var(--danger-border)] bg-[var(--danger-soft)] text-[#fca5a5]",
  accent: "border-[var(--accent-border)] bg-[var(--accent-soft)] text-[#93c5fd]",
  teal: "border-[var(--teal-border)] bg-[var(--teal-soft)] text-[#5eead4]",
};

const dotStyles: Record<BadgeVariant, string> = {
  neutral: "bg-[var(--text-muted)]",
  success: "bg-[var(--success)]",
  warning: "bg-[var(--warning)]",
  danger: "bg-[var(--danger)]",
  accent: "bg-[var(--accent-text)]",
  teal: "bg-[var(--teal)]",
};

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  variant?: BadgeVariant;
  dot?: boolean;
}

export function Badge({
  className,
  variant = "neutral",
  dot = false,
  children,
  ...props
}: BadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-[4px] border px-2 py-0.5 text-xs font-medium leading-4 tracking-[0.01em] whitespace-nowrap",
        variantStyles[variant],
        className
      )}
      {...props}
    >
      {dot && <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", dotStyles[variant])} />}
      {children}
    </span>
  );
}
