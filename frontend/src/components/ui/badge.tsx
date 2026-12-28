import type { HTMLAttributes } from "react";
import { cn } from "@/lib/utils";

export type BadgeVariant = "neutral" | "success" | "warning" | "danger" | "accent" | "teal";

const variantStyles: Record<BadgeVariant, string> = {
  neutral: "border-[var(--border)] bg-[var(--surface-elevated)] text-[var(--text-secondary)]",
  success: "border-[var(--success-border)] bg-[var(--success-soft)] text-[#34d399]",
  warning: "border-[var(--warning-border)] bg-[var(--warning-soft)] text-[#fbbf24]",
  danger: "border-[var(--danger-border)] bg-[var(--danger-soft)] text-[#f87171]",
  accent: "border-[var(--accent-border)] bg-[var(--accent-soft)] text-[#60a5fa]",
  teal: "border-[var(--border-strong)] bg-[var(--surface-elevated)] text-[var(--text-primary)]",
};

const dotStyles: Record<BadgeVariant, string> = {
  neutral: "bg-[#71717a]",
  success: "bg-[#10b981]",
  warning: "bg-[#f59e0b]",
  danger: "bg-[#ef4444]",
  accent: "bg-[#3b82f6]",
  teal: "bg-[#ededef]",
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
        "inline-flex items-center gap-1.5 rounded-[4px] border px-1.5 py-0.5 font-mono text-[11px] font-medium leading-4 whitespace-nowrap",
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
    success: "bg-[#10b981]",
    warning: "bg-[#f59e0b]",
    danger: "bg-[#ef4444]",
    accent: "bg-[#3b82f6]",
    neutral: "bg-[#52525b]",
  }[tone];

  return (
    <span className="inline-flex items-center gap-2 text-xs text-[var(--text-secondary)]">
      <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", color)} />
      <span>{label}</span>
    </span>
  );
}
