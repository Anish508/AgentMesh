import type { ReactNode } from "react";
import { AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";

export function EmptyState({
  title,
  description,
  actionLabel,
  onAction,
}: {
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-[6px] border border-dashed border-[var(--border)] bg-[var(--bg)]/60 px-6 py-8 text-center">
      <p className="text-[14px] font-medium text-[var(--text-primary)]">{title}</p>
      <p className="mt-1 max-w-md text-[13px] text-[var(--text-secondary)]">{description}</p>
      {actionLabel && onAction && (
        <Button variant="secondary" size="sm" className="mt-3.5" onClick={onAction}>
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
      className="flex flex-wrap items-center justify-between gap-3 rounded-[6px] border border-[var(--danger-border)] bg-[var(--danger-soft)] px-4 py-3 text-[13px] text-[var(--danger-text)]"
    >
      <span className="flex items-center gap-2">
        <AlertCircle className="h-3.5 w-3.5 shrink-0 text-[var(--danger)]" strokeWidth={1.5} />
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
