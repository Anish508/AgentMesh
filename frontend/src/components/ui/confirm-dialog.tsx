"use client";

import { useEffect } from "react";
import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  consequence?: string;
  confirmLabel?: string;
  danger?: boolean;
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  open,
  title,
  description,
  consequence,
  confirmLabel = "Confirm",
  danger = false,
  loading = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !loading) onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, loading, onCancel]);

  if (!open) return null;
  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
    >
      <div className="w-full max-w-md rounded-[6px] border border-[var(--border)] bg-[var(--surface)]">
        <div className="flex items-start gap-3 border-b border-[var(--border-subtle)] px-5 py-4">
          {danger && (
            <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-[4px] border border-[var(--danger-border)] bg-[var(--danger-soft)] text-[var(--danger)]">
              <AlertTriangle className="h-3.5 w-3.5" />
            </div>
          )}
          <div>
            <h3
              id="confirm-dialog-title"
              className="text-sm font-semibold text-[var(--text-primary)]"
            >
              {title}
            </h3>
            <p className="mt-1 text-xs leading-5 text-[var(--text-secondary)]">
              {description}
            </p>
          </div>
        </div>
        {consequence && (
          <div className="mx-5 mt-4 rounded-[4px] border border-[var(--warning-border)] bg-[var(--warning-soft)] px-3 py-2.5 text-[13px] leading-5 text-[#fde68a]">
            {consequence}
          </div>
        )}
        <div className="flex justify-end gap-2 px-5 py-4">
          <Button variant="secondary" onClick={onCancel} disabled={loading}>
            Cancel
          </Button>
          <Button
            variant={danger ? "danger" : "default"}
            onClick={onConfirm}
            disabled={loading}
          >
            {loading ? "Processing…" : confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}
