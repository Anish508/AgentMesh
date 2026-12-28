import type { HTMLAttributes } from "react";
import { cn } from "@/lib/utils";

export type BadgeVariant = "neutral" | "success" | "warning" | "danger" | "accent" | "teal";

const variantStyles: Record<BadgeVariant, string> = {
  neutral: "border-[var(--border)] bg-[var(--surface-elevated)] text-[var(--text-secondary)]",
  success: "border-[var(--success-border)] bg-[var(--success-soft)] text-[var(--success-text)]",
  warning: "border-[var(--warning-border)] bg-[var(--warning-soft)] text-[var(--warning-text)]",
  danger: "border-[var(--danger-border)] bg-[var(--danger-soft)] text-[var(--danger-text)]",
  accent: "border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent-text)]",
  teal: "border-[var(--border-strong)] bg-[var(--surface-elevated)] text-[var(--text-primary)]",
};

const dotStyles: Record<BadgeVariant, string> = {
  neutral: "bg-[var(--text-muted)]",
  success: "bg-[var(--success)]",
  warning: "bg-[var(--warning)]",
  danger: "bg-[var(--danger)]",
  accent: "bg-[var(--accent)]",
  teal: "bg-[var(--text-primary)]",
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
        "inline-flex items-center gap-1.5 rounded-[4px] border px-2 py-0.5 font-mono text-[12px] font-medium leading-4 whitespace-nowrap",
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

export function StatusDot({
  tone,
  label,
}: {
  tone: "success" | "warning" | "danger" | "accent" | "neutral";
  label: string;
}) {
  const color = {
    success: "bg-[var(--success)]",
    warning: "bg-[var(--warning)]",
    danger: "bg-[var(--danger)]",
    accent: "bg-[var(--accent)]",
    neutral: "bg-[var(--text-muted)]",
  }[tone];

  return (
    <span className="inline-flex items-center gap-2 text-[13px] text-[var(--text-secondary)]">
      <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", color)} />
      <span>{label}</span>
    </span>
  );
}
