"use client";

import { useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { CopyButton } from "@/components/ui/copy-button";

export function JsonDisclosure({
  label = "Raw JSON payload",
  data,
  defaultOpen = false,
}: {
  label?: string;
  data: unknown;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const formatted = JSON.stringify(data, null, 2);

  return (
    <div className="rounded-[4px] border border-[var(--border)] bg-[var(--bg)]">
      <div className="flex items-center justify-between px-3 py-1.5">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="flex items-center gap-1.5 font-mono text-[12px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          aria-expanded={open}
        >
          {open ? (
            <ChevronDown className="h-3.5 w-3.5" strokeWidth={1.5} />
          ) : (
            <ChevronRight className="h-3.5 w-3.5" strokeWidth={1.5} />
          )}
          {label}
        </button>
        {open && <CopyButton value={formatted} label="Copy" />}
      </div>
      {open && (
        <pre className="max-h-72 overflow-auto border-t border-[var(--border-subtle)] px-3 py-2.5 font-mono text-[12.5px] leading-5 text-[var(--text-secondary)]">
          {formatted}
        </pre>
      )}
    </div>
  );
}
