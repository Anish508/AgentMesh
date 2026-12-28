"use client";

import { useState } from "react";
import { AlertTriangle, CheckCircle2, FileText, ShieldCheck } from "lucide-react";
import { Badge, StatusDot } from "@/components/ui/badge";
import { JsonDisclosure } from "@/components/ui/json-disclosure";
import { formatTime } from "@/lib/format";

export interface AnswerMismatch {
  metric: string;
  claimed_value: string;
  cited_ref: string;
  suggested_ref: string;
  field: string;
  detail: string;
}

export interface AnswerCardProps {
  question?: string | null;
  mode: "fast_qa" | "deep_analysis";
  directAnswer: string;
  takeaways?: Array<{ point: string; evidence_ref?: string }>;
  metrics?: Array<{ metric: string; value: string; unit?: string; evidence_ref?: string }>;
  recommendations?: string[];
  uncertainties?: string[];
  evidenceRefs?: string[];
  mismatches?: AnswerMismatch[];
  unknownRefs?: string[];
  verifiedMetricsCount?: number;
  passedChecksCount?: number;
  failedChecksCount?: number;
  validRefsCount?: number;
  verificationStatus?: string;
  deterministicScore?: number;
  llmNotes?: string | null;
  provider?: string | null;
  model?: string | null;
  inputTokens?: number | null;
  outputTokens?: number | null;
  latencyMs?: number;
  cacheHit?: boolean;
  createdAt?: string;
  rawJson?: unknown;
  onClickCitation?: (refId: string) => void;
  proofSlot?: React.ReactNode;
}

function CitationChip({
  refId,
  onClick,
}: {
  refId: string;
  onClick?: (refId: string) => void;
}) {
  const parts = refId
    .split(/[,;\s]+/)
    .map((r) => r.replace(/^\[|\]$/g, "").trim())
    .filter(Boolean);
  if (parts.length === 0) return null;
  return (
    <>
      {parts.map((clean) =>
        onClick ? (
          <button
            key={clean}
            type="button"
            onClick={() => onClick(clean)}
            title={`View source record ${clean}`}
            className="inline-flex items-center rounded-[4px] border border-[var(--accent-border)] bg-[var(--accent-soft)] px-1.5 py-0.5 font-mono text-[11.5px] font-medium text-[var(--accent-text)] transition-opacity hover:opacity-80"
          >
            {clean}
          </button>
        ) : (
          <span
            key={clean}
            className="inline-flex items-center rounded-[4px] border border-[var(--border)] bg-[var(--surface-elevated)] px-1.5 py-0.5 font-mono text-[11.5px] text-[var(--text-secondary)]"
          >
            {clean}
          </span>
        )
      )}
    </>
  );
}

export function AnswerCard(props: AnswerCardProps) {
  const [tab, setTab] = useState<"answer" | "proof">("answer");
  const mismatches = props.mismatches ?? [];
  const unknownRefs = props.unknownRefs ?? [];
  const hasWarnings = mismatches.length > 0 || unknownRefs.length > 0;
  const isDeep = props.mode === "deep_analysis";

  return (
    <div className="overflow-hidden rounded-[8px] border border-[var(--border)] bg-[var(--surface)]">
      {/* Header + clean Answer / Proof & Logs tabs */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--table-head)] px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={isDeep ? "accent" : "neutral"}>
            {isDeep ? "Deep 3-Agent" : "Fast Q&A"}
          </Badge>
          {props.cacheHit && <Badge variant="success">cache:hit · 0 tok</Badge>}
          {hasWarnings ? (
            <StatusDot tone="warning" label={`${mismatches.length + unknownRefs.length} flag(s)`} />
          ) : (
            <StatusDot
              tone="success"
              label={
                props.verificationStatus
                  ? `${props.verificationStatus}${
                      props.deterministicScore != null ? ` · ${props.deterministicScore.toFixed(0)}%` : ""
                    }`
                  : "Citations checked"
              }
            />
          )}
        </div>

        <div className="flex items-center rounded-[5px] border border-[var(--border)] bg-[var(--bg)] p-0.5">
          <button
            type="button"
            onClick={() => setTab("answer")}
            className={`inline-flex items-center gap-1.5 rounded-[4px] px-2.5 py-1 text-[12.5px] font-medium transition-colors ${
              tab === "answer"
                ? "bg-[var(--surface-elevated)] text-[var(--text-primary)]"
                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            }`}
          >
            <FileText className="h-3.5 w-3.5" strokeWidth={1.5} />
            Answer
          </button>
          <button
            type="button"
            onClick={() => setTab("proof")}
            className={`inline-flex items-center gap-1.5 rounded-[4px] px-2.5 py-1 text-[12.5px] font-medium transition-colors ${
              tab === "proof"
                ? "bg-[var(--surface-elevated)] text-[var(--text-primary)]"
                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            }`}
          >
            <ShieldCheck className="h-3.5 w-3.5" strokeWidth={1.5} />
            Proof &amp; Logs
          </button>
        </div>
      </div>

      {tab === "answer" ? (
        <div className="space-y-5 p-5">
          {/* Direct Answer */}
          <div>
            <p className="text-[12px] font-medium text-[var(--text-muted)]">
              Direct answer
            </p>
            <p className="mt-1.5 text-[15px] leading-[1.65] text-[var(--text-primary)]">
              {props.directAnswer}
            </p>
          </div>

          {/* Non-blocking Deterministic Verification Warning */}
          {hasWarnings && (
            <div
              role="alert"
              className="space-y-1.5 rounded-[6px] border border-[var(--warning-border)] bg-[var(--warning-soft)] px-4 py-3 text-[13px] text-[var(--warning-text)]"
            >
              <div className="flex items-center gap-2 font-medium">
                <AlertTriangle className="h-4 w-4 shrink-0" strokeWidth={1.5} />
                Verification notice — review these citations
              </div>
              {mismatches.map((mm, idx) => (
                <p key={idx} className="leading-5">
                  • {mm.detail}{" "}
                  {props.onClickCitation && (
                    <span className="ml-1 inline-flex gap-1">
                      <CitationChip refId={mm.cited_ref} onClick={props.onClickCitation} />
                      {mm.suggested_ref && (
                        <CitationChip refId={mm.suggested_ref} onClick={props.onClickCitation} />
                      )}
                    </span>
                  )}
                </p>
              ))}
              {unknownRefs.length > 0 && (
                <p className="leading-5">
                  • Unrecognized reference(s): <span className="font-mono">{unknownRefs.join(", ")}</span>
                </p>
              )}
            </div>
          )}

          {/* Key Metrics */}
          {props.metrics && props.metrics.length > 0 && (
            <div>
              <p className="mb-2 text-[12px] font-medium text-[var(--text-muted)]">
                Key figures
              </p>
              <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                {props.metrics.map((m, i) => (
                  <div
                    key={`${m.metric}-${i}`}
                    className="rounded-[6px] border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2.5"
                  >
                    <p className="text-[12px] text-[var(--text-secondary)]">{m.metric}</p>
                    <div className="mt-1 flex items-baseline justify-between gap-2">
                      <p className="tabular-nums font-mono text-[16px] font-semibold text-[var(--text-primary)]">
                        {m.value}{" "}
                        {m.unit && (
                          <span className="text-[12px] font-normal text-[var(--text-secondary)]">
                            {m.unit}
                          </span>
                        )}
                      </p>
                      {m.evidence_ref && (
                        <CitationChip refId={m.evidence_ref} onClick={props.onClickCitation} />
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Key Takeaways with inline clickable citations */}
          {props.takeaways && props.takeaways.length > 0 && (
            <div>
              <p className="mb-2 text-[12px] font-medium text-[var(--text-muted)]">
                Key takeaways
              </p>
              <ul className="space-y-2 text-[14px] leading-6 text-[var(--text-secondary)]">
                {props.takeaways.map((t, i) => (
                  <li key={i} className="flex items-start gap-2.5">
                    <CheckCircle2
                      className="mt-1 h-3.5 w-3.5 shrink-0 text-[var(--success)]"
                      strokeWidth={1.5}
                    />
                    <span>
                      <span className="text-[var(--text-primary)]">{t.point}</span>{" "}
                      {t.evidence_ref && (
                        <CitationChip refId={t.evidence_ref} onClick={props.onClickCitation} />
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Recommended Next Steps */}
          {props.recommendations && props.recommendations.length > 0 && (
            <div>
              <p className="mb-2 text-[12px] font-medium text-[var(--text-muted)]">
                Recommended next steps
              </p>
              <ol className="space-y-1.5 rounded-[6px] border border-[var(--border)] bg-[var(--bg)] px-4 py-3 text-[13.5px] text-[var(--text-primary)]">
                {props.recommendations.map((rec, i) => (
                  <li key={i} className="flex gap-2.5 leading-5">
                    <span className="tabular-nums font-mono text-[12px] text-[var(--text-muted)]">
                      {i + 1}.
                    </span>
                    <span>{rec}</span>
                  </li>
                ))}
              </ol>
            </div>
          )}

          {/* Uncertainties & cited refs row */}
          {(props.uncertainties?.length || props.evidenceRefs?.length) ? (
            <div className="space-y-2 border-t border-[var(--border-subtle)] pt-3.5 text-[12.5px] text-[var(--text-secondary)]">
              {props.uncertainties && props.uncertainties.length > 0 && (
                <p>
                  <span className="font-medium text-[var(--text-primary)]">Data limits:</span>{" "}
                  {props.uncertainties.join(" · ")}
                </p>
              )}
              {props.evidenceRefs && props.evidenceRefs.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-mono text-[11.5px] text-[var(--text-muted)]">Sources:</span>
                  {props.evidenceRefs.map((r) => (
                    <CitationChip key={r} refId={r} onClick={props.onClickCitation} />
                  ))}
                </div>
              )}
            </div>
          ) : null}
        </div>
      ) : (
        <div className="space-y-4 p-5 text-[13px]">
          <dl className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-[5px] border border-[var(--border)] bg-[var(--bg)] px-3 py-2">
              <dt className="font-mono text-[11px] uppercase text-[var(--text-muted)]">Provider / Model</dt>
              <dd className="mt-0.5 truncate font-mono text-[var(--text-primary)]">
                {props.provider ?? "—"} / {props.model ?? "—"}
              </dd>
            </div>
            <div className="rounded-[5px] border border-[var(--border)] bg-[var(--bg)] px-3 py-2">
              <dt className="text-[11px] font-medium text-[var(--text-muted)]">Tokens (in / out)</dt>
              <dd className="tabular-nums mt-0.5 font-mono text-[var(--text-primary)]">
                {props.inputTokens != null || props.outputTokens != null
                  ? `${props.inputTokens ?? "—"} / ${props.outputTokens ?? "—"}`
                  : isDeep
                    ? "See task telemetry"
                    : "— / —"}
              </dd>
            </div>
            <div className="rounded-[5px] border border-[var(--border)] bg-[var(--bg)] px-3 py-2">
              <dt className="text-[11px] font-medium text-[var(--text-muted)]">Latency &amp; Cache</dt>
              <dd className="tabular-nums mt-0.5 font-mono text-[var(--text-primary)]">
                {isDeep && !props.latencyMs
                  ? "Multi-stage SSE"
                  : `${props.latencyMs ?? 0} ms`}{" "}
                · {props.cacheHit ? "Cache: Hit" : "Cache: Miss"}
              </dd>
            </div>
            <div className="rounded-[5px] border border-[var(--border)] bg-[var(--bg)] px-3 py-2">
              <dt className="font-mono text-[11px] uppercase text-[var(--text-muted)]">Checks</dt>
              <dd className="tabular-nums mt-0.5 font-mono text-[var(--text-primary)]">
                {props.passedChecksCount != null
                  ? `${props.passedChecksCount} passed · ${props.failedChecksCount ?? 0} failed`
                  : `${props.verifiedMetricsCount ?? 0} matched · ${mismatches.length} mismatch`}{" "}
                · {props.createdAt ? `${formatTime(props.createdAt)} UTC` : "—"}
              </dd>
            </div>
          </dl>

          {props.llmNotes && (
            <p className="rounded-[5px] border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2.5 text-[13px] text-[var(--text-secondary)]">
              <span className="font-medium text-[var(--text-primary)]">Secondary semantic check:</span>{" "}
              {props.llmNotes}
            </p>
          )}

          {props.proofSlot}

          {props.rawJson !== undefined && (
            <JsonDisclosure label="Raw verification & payload JSON" data={props.rawJson} />
          )}
        </div>
      )}
    </div>
  );
}
