import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";

export function EmptyState({
  icon: Icon,
  title,
  description,
  actionLabel,
  onAction,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-[6px] border border-dashed border-[var(--border)] bg-[var(--surface)]/40 px-6 py-10 text-center">
      <div className="flex h-9 w-9 items-center justify-center rounded-[5px] border border-[var(--border)] bg-[var(--surface-elevated)] text-[var(--text-secondary)]">
        <Icon className="h-4 w-4" />
      </div>
      <p className="mt-3 text-[13px] font-medium text-[var(--text-primary)]">{title}</p>
      <p className="mt-1 max-w-sm text-xs leading-5 text-[var(--text-secondary)]">
        {description}
      </p>
      {actionLabel && onAction && (
        <Button variant="secondary" size="sm" className="mt-4" onClick={onAction}>
          {actionLabel}
        </Button>
      )}
    </div>
  );
}

export function ErrorBanner({
  message,
  onRetry,
  children,
}: {
  message: string;
  onRetry?: () => void;
  children?: ReactNode;
}) {
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-between gap-3 rounded-[6px] border border-[var(--danger-border)] bg-[var(--danger-soft)] px-4 py-2.5 text-xs text-[#fca5a5]"
    >
      <span className="flex items-center gap-2">
        <AlertCircle className="h-3.5 w-3.5 shrink-0 text-[var(--danger)]" />
        <span>{message}</span>
      </span>
      <div className="flex items-center gap-2">
        {children}
        {onRetry && (
          <Button variant="secondary" size="sm" onClick={onRetry}>
            Retry
          </Button>
        )}
      </div>
    </div>
  );
}
