"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Download, Plus, Send, Sparkles, Trash2, Upload } from "lucide-react";
import { useAuth } from "@/components/auth/auth-provider";
import { AnswerCard } from "@/components/qa/answer-card";
import { AppShell } from "@/components/shell/app-shell";
import { Button } from "@/components/ui/button";
import { DataLoader } from "@/components/ui/data-loader";
import { Drawer } from "@/components/ui/drawer";
import { EmptyState, ErrorBanner } from "@/components/ui/empty-state";
import { useToast } from "@/components/ui/toast";
import {
  api,
  streamTaskRun,
  type CitationLookup,
  type DatasetItem,
  type QAThreadDetail,
  type QAThreadItem,
} from "@/lib/api";
import { formatDateTime } from "@/lib/format";

export default function AskDataPage() {
  const { canMutate } = useAuth();
  const { notify } = useToast();

  const [datasets, setDatasets] = useState<DatasetItem[]>([]);
  const [threads, setThreads] = useState<QAThreadItem[]>([]);
  const [selectedDatasetId, setSelectedDatasetId] = useState("");
  const [activeThread, setActiveThread] = useState<QAThreadDetail | null>(null);
  const [question, setQuestion] = useState("");
  const [loading, setLoading] = useState(true);
  const [asking, setAsking] = useState(false);
  const [deepRunning, setDeepRunning] = useState(false);
  const [deepStatus, setDeepStatus] = useState<string>("");
  const [error, setError] = useState<string | null>(null);

  // Citation Drawer
  const [citation, setCitation] = useState<CitationLookup | null>(null);
  const [citationOpen, setCitationOpen] = useState(false);
  const [citationLoading, setCitationLoading] = useState(false);

  const loadWorkspace = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [dsList, threadList] = await Promise.all([
        api.listDatasets(),
        api.listQAThreads(),
      ]);
      const ready = dsList.filter((d) => d.status === "READY");
      setDatasets(ready);
      setThreads(threadList);
      if (ready.length > 0) {
        setSelectedDatasetId((prev) => prev || ready[0].id);
      }
      if (threadList.length > 0) {
        setActiveThread((prev) => prev);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load Ask Data workspace.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  const openThread = async (threadId: string) => {
    setError(null);
    setLoading(true);
    try {
      const detail = await api.getQAThread(threadId);
      setActiveThread(detail);
      setSelectedDatasetId(detail.dataset_id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to open conversation.");
    } finally {
      setLoading(false);
    }
  };

  const handleNewThread = async (datasetIdOverride?: string) => {
    const targetDs = datasetIdOverride ?? selectedDatasetId;
    if (!targetDs) {
      setError("Upload and process a dataset in Task Orchestration first.");
      return null;
    }
    setError(null);
    try {
      const created = await api.createQAThread(targetDs);
      setActiveThread(created);
      setThreads((prev) => [created, ...prev.filter((t) => t.id !== created.id)]);
      return created;
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to start conversation.";
      setError(msg);
      return null;
    }
  };

  const handleDeleteThread = async (threadId: string) => {
    try {
      await api.deleteQAThread(threadId);
      setThreads((prev) => prev.filter((t) => t.id !== threadId));
      if (activeThread?.id === threadId) setActiveThread(null);
      notify("success", "Conversation deleted", "Removed thread from PostgreSQL.");
    } catch (err) {
      notify("error", "Delete failed", err instanceof Error ? err.message : "Error");
    }
  };

  const handleAsk = async (qOverride?: string) => {
    const text = (qOverride ?? question).trim();
    if (!text) return;
    setError(null);
    setAsking(true);
    try {
      let thread = activeThread;
      if (!thread) {
        thread = await handleNewThread();
        if (!thread) return;
      }
      const res = await api.askQAQuestion(thread.id, text);
      setQuestion("");
      setActiveThread((prev) =>
        prev
          ? {
              ...prev,
              title: res.thread_title,
              messages: [...prev.messages, res.user_message, res.assistant_message],
            }
          : prev
      );
      setThreads((prev) =>
        prev.map((t) => (t.id === thread!.id ? { ...t, title: res.thread_title } : t))
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to answer question.";
      setError(msg);
      notify("error", "Q&A error", msg);
    } finally {
      setAsking(false);
    }
  };

  const handleDeepRun = async () => {
    const text = question.trim();
    if (!text) {
      setError("Enter a question before starting Deep 3-Agent Analysis.");
      return;
    }
    setError(null);
    setDeepRunning(true);
    setDeepStatus("Creating task…");
    try {
      let thread = activeThread;
      if (!thread) {
        thread = await handleNewThread();
        if (!thread) return;
      }
      const task = await api.createTask({
        title: text.slice(0, 140),
        description: text,
        domain: thread.dataset_domain ?? "general",
        dataset_id: thread.dataset_id,
        required_capabilities: [
          "supplier_research",
          "risk_analysis",
          "independent_verification",
        ],
        required_permissions: ["read_datasets"],
      });
      await streamTaskRun(task.id, (ev, data) => {
        if (ev === "status") setDeepStatus(String(data.node ?? data.status ?? "Running…"));
        if (ev === "agent_output") setDeepStatus(`Agent completed: ${String(data.role ?? "")}`);
        if (ev === "verification") setDeepStatus("Running deterministic checks…");
      });
      const attached = await api.attachDeepTaskToThread(thread.id, text, task.id);
      const refreshed = await api.getQAThread(thread.id);
      setActiveThread(refreshed);
      setQuestion("");
      notify(
        "success",
        "Deep analysis verified",
        `Linked task ${task.id.slice(0, 8)} (${attached.verification_flags.verification_status ?? "DONE"}).`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Deep analysis failed.";
      setError(msg);
      notify("error", "Deep analysis failed", msg);
    } finally {
      setDeepRunning(false);
      setDeepStatus("");
    }
  };

  const handleCitationClick = async (refId: string) => {
    const dsId = activeThread?.dataset_id ?? selectedDatasetId;
    if (!dsId) return;
    setCitationOpen(true);
    setCitationLoading(true);
    setCitation(null);
    try {
      const found = await api.lookupCitation(dsId, refId);
      setCitation(found);
    } catch (err) {
      notify("error", "Citation lookup failed", err instanceof Error ? err.message : "Not found");
      setCitationOpen(false);
    } finally {
      setCitationLoading(false);
    }
  };

  const handleExport = async (format: "markdown" | "json") => {
    if (!activeThread) return;
    try {
      const body = await api.exportQAThread(activeThread.id, format);
      const blob = new Blob([body], {
        type: format === "markdown" ? "text/markdown" : "application/json",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `agentmesh-qa-${activeThread.id.slice(0, 8)}.${format === "markdown" ? "md" : "json"}`;
      a.click();
      URL.revokeObjectURL(url);
      notify("success", "Export downloaded", `Saved as ${format.toUpperCase()}.`);
    } catch (err) {
      notify("error", "Export failed", err instanceof Error ? err.message : "Error");
    }
  };

  return (
    <AppShell
      title="Ask Data"
      subtitle="Plain-English business Q&A over your uploaded datasets with clickable source citations and deterministic fact checks"
      loading={loading || asking || deepRunning}
      sseLive={deepRunning}
      actions={
        activeThread && (
          <>
            <Button variant="secondary" size="sm" onClick={() => void handleExport("markdown")}>
              <Download className="h-3.5 w-3.5" strokeWidth={1.5} />
              Export .md
            </Button>
            <Button variant="secondary" size="sm" onClick={() => void handleExport("json")}>
              JSON
            </Button>
          </>
        )
      }
    >
      <div className="space-y-4">
        {error && <ErrorBanner message={error} onRetry={() => void loadWorkspace()} />}

        <div className="grid gap-4 lg:grid-cols-[280px_1fr]">
          {/* Left Panel: Dataset Picker + Saved Threads */}
          <aside className="space-y-4">
            <div className="rounded-[8px] border border-[var(--border)] bg-[var(--surface)] p-4">
              <label
                htmlFor="ask-dataset-select"
                className="block font-mono text-[11.5px] font-medium uppercase tracking-wider text-[var(--text-secondary)]"
              >
                Active Dataset
              </label>
              <select
                id="ask-dataset-select"
                value={selectedDatasetId}
                onChange={(e) => setSelectedDatasetId(e.target.value)}
                className="mt-2 h-9 w-full rounded-[5px] border border-[var(--border)] bg-[var(--bg)] px-2.5 text-[13px]"
              >
                {datasets.length === 0 && <option value="">No READY datasets yet</option>}
                {datasets.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name} ({d.row_count} rows)
                  </option>
                ))}
              </select>

              <div className="mt-3 flex gap-2">
                {canMutate && (
                  <Button
                    size="sm"
                    className="flex-1"
                    disabled={datasets.length === 0}
                    onClick={() => void handleNewThread()}
                  >
                    <Plus className="h-3.5 w-3.5" strokeWidth={1.5} />
                    New chat
                  </Button>
                )}
                <Link href="/tasks" title="Upload data in Task Orchestration">
                  <Button variant="secondary" size="icon" aria-label="Upload new dataset">
                    <Upload className="h-3.5 w-3.5" strokeWidth={1.5} />
                  </Button>
                </Link>
              </div>
            </div>

            <div className="overflow-hidden rounded-[8px] border border-[var(--border)] bg-[var(--surface)]">
              <div className="border-b border-[var(--border-subtle)] px-4 py-2.5">
                <p className="font-mono text-[11.5px] font-medium uppercase tracking-wider text-[var(--text-secondary)]">
                  Saved Threads ({threads.length})
                </p>
              </div>
              {threads.length === 0 ? (
                <p className="px-4 py-5 text-[13px] text-[var(--text-muted)]">
                  No conversations yet. Pick a dataset and ask your first question.
                </p>
              ) : (
                <div className="max-h-[420px] divide-y divide-[var(--border-subtle)] overflow-y-auto">
                  {threads.map((t) => {
                    const active = activeThread?.id === t.id;
                    return (
                      <div
                        key={t.id}
                        className={`flex items-start justify-between gap-2 px-3.5 py-2.5 text-[13px] transition-colors ${
                          active ? "bg-[var(--surface-elevated)]" : "hover:bg-[var(--surface-hover)]"
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => void openThread(t.id)}
                          className="min-w-0 flex-1 text-left"
                        >
                          <p className="truncate font-medium text-[var(--text-primary)]">{t.title}</p>
                          <p className="mt-0.5 truncate font-mono text-[11.5px] text-[var(--text-muted)]">
                            {t.dataset_name ?? "Dataset"} · {formatDateTime(t.updated_at)}
                          </p>
                        </button>
                        {canMutate && (
                          <button
                            type="button"
                            onClick={() => void handleDeleteThread(t.id)}
                            aria-label={`Delete thread ${t.title}`}
                            className="mt-0.5 shrink-0 rounded p-1 text-[var(--text-muted)] hover:text-[var(--danger)]"
                          >
                            <Trash2 className="h-3.5 w-3.5" strokeWidth={1.5} />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </aside>

          {/* Main Q&A Thread Workspace */}
          <section className="flex min-h-[600px] flex-col overflow-hidden rounded-[8px] border border-[var(--border)] bg-[var(--bg)]">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--surface)] px-5 py-3">
              <div className="min-w-0">
                <h2 className="truncate text-[15px] font-semibold text-[var(--text-primary)]">
                  {activeThread ? activeThread.title : "Start a verified Q&A session"}
                </h2>
                <p className="mt-0.5 font-mono text-[12px] text-[var(--text-secondary)]">
                  {activeThread
                    ? `${activeThread.dataset_name ?? "Dataset"} · Fast Q&A uses Groq (low tokens) · Deep uses 3 signed agents`
                    : "Select a dataset on the left and ask a question in plain English"}
                </p>
              </div>
            </div>

            <div className="flex-1 space-y-5 overflow-y-auto p-5">
              {datasets.length === 0 ? (
                <EmptyState
                  title="No uploaded datasets ready"
                  description="Upload a CSV, JSON, or text file in Task Orchestration first to ask verified business questions."
                  actionLabel="Open Task Orchestration"
                  onAction={() => {
                    window.location.href = "/tasks";
                  }}
                />
              ) : !activeThread || activeThread.messages.length === 0 ? (
                <div className="space-y-4 py-6">
                  <div className="text-center">
                    <p className="text-[16px] font-semibold text-[var(--text-primary)]">
                      Ask anything about{" "}
                      {activeThread?.dataset_name ??
                        datasets.find((d) => d.id === selectedDatasetId)?.name ??
                        "your data"}
                    </p>
                    <p className="mt-1 text-[13.5px] text-[var(--text-secondary)]">
                      Every answer cites exact source rows you can click to inspect. Numeric swaps are flagged automatically.
                    </p>
                  </div>

                  {!activeThread && datasets.length > 0 && canMutate && (
                    <div className="flex flex-wrap justify-center gap-2">
                      {datasets
                        .filter(
                          (d) =>
                            d.name.toLowerCase().includes("ed wait-time") ||
                            d.name.toLowerCase().includes("saas churn")
                        )
                        .slice(0, 2)
                        .map((d) => (
                          <Button
                            key={d.id}
                            size="sm"
                            variant="secondary"
                            onClick={() => {
                              setSelectedDatasetId(d.id);
                              void handleNewThread(d.id);
                            }}
                          >
                            Load {d.name}
                          </Button>
                        ))}
                      {datasets.length > 0 &&
                        !datasets.some(
                          (d) =>
                            d.name.toLowerCase().includes("ed wait-time") ||
                            d.name.toLowerCase().includes("saas churn")
                        ) && (
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => void handleNewThread(datasets[0].id)}
                          >
                            Load {datasets[0].name}
                          </Button>
                        )}
                    </div>
                  )}

                  {activeThread && activeThread.suggested_questions.length > 0 && (
                    <div className="mx-auto grid max-w-2xl gap-2.5 sm:grid-cols-2">
                      {activeThread.suggested_questions.map((sq) => (
                        <button
                          key={sq}
                          type="button"
                          onClick={() => void handleAsk(sq)}
                          disabled={!canMutate || asking}
                          className="rounded-[6px] border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-left text-[13.5px] leading-5 text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--surface-elevated)] disabled:opacity-50"
                        >
                          {sq}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                activeThread.messages.map((m) =>
                  m.role === "user" ? (
                    <div key={m.id} className="flex justify-end">
                      <div className="max-w-2xl rounded-[8px] border border-[var(--border)] bg-[var(--surface-elevated)] px-4 py-2.5 text-[14.5px] text-[var(--text-primary)]">
                        {m.question_text}
                      </div>
                    </div>
                  ) : (
                    <AnswerCard
                      key={m.id}
                      mode={m.mode}
                      directAnswer={m.answer_payload.direct_answer ?? "No summary returned."}
                      takeaways={m.answer_payload.key_takeaways}
                      metrics={m.answer_payload.key_metrics}
                      recommendations={m.answer_payload.recommendations}
                      uncertainties={m.answer_payload.uncertainties}
                      evidenceRefs={m.evidence_refs}
                      mismatches={m.verification_flags.value_mismatches}
                      unknownRefs={m.verification_flags.unknown_refs}
                      verifiedMetricsCount={m.verification_flags.verified_metrics_count}
                      passedChecksCount={m.verification_flags.passed_checks_count}
                      failedChecksCount={m.verification_flags.failed_checks_count}
                      validRefsCount={m.verification_flags.valid_refs_count}
                      verificationStatus={m.verification_flags.verification_status}
                      deterministicScore={m.verification_flags.deterministic_score}
                      llmNotes={m.verification_flags.llm_notes}
                      provider={m.provider}
                      model={m.model}
                      inputTokens={m.input_tokens}
                      outputTokens={m.output_tokens}
                      latencyMs={m.latency_ms}
                      cacheHit={m.cache_hit}
                      createdAt={m.created_at}
                      rawJson={m}
                      onClickCitation={(ref) => void handleCitationClick(ref)}
                      proofSlot={
                        m.linked_task_id ? (
                          <Link
                            href="/tasks"
                            className="inline-block text-[13px] font-medium text-[var(--accent-text)] hover:underline"
                          >
                            View signed DAG &amp; messages in Task Orchestration ({m.linked_task_id.slice(0, 8)}) →
                          </Link>
                        ) : undefined
                      }
                    />
                  )
                )
              )}

              {(asking || deepRunning) && (
                <DataLoader
                  compact
                  label={
                    deepRunning
                      ? `Deep 3-Agent Analysis: ${deepStatus || "executing…"}`
                      : "Answering & verifying citations…"
                  }
                />
              )}
            </div>

            {/* Bottom Composer */}
            {canMutate && datasets.length > 0 && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleAsk();
                }}
                className="border-t border-[var(--border-subtle)] bg-[var(--surface)] p-4"
              >
                <div className="flex flex-col gap-2.5 sm:flex-row">
                  <input
                    id="ask-question-input"
                    name="question"
                    value={question}
                    onChange={(e) => setQuestion(e.target.value)}
                    placeholder="Ask a business question about this dataset…"
                    aria-label="Ask a business question"
                    className="h-10 flex-1 rounded-[5px] border border-[var(--border)] bg-[var(--bg)] px-3.5 text-[14px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
                  />
                  <div className="flex shrink-0 gap-2">
                    <Button
                      type="submit"
                      className="h-10 px-4"
                      disabled={asking || deepRunning || !question.trim()}
                    >
                      <Send className="h-3.5 w-3.5" strokeWidth={1.5} />
                      {asking ? "Checking…" : "Ask"}
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      className="h-10 px-3.5"
                      disabled={asking || deepRunning || !question.trim()}
                      onClick={() => void handleDeepRun()}
                      title="Escalate to the full 3-agent verified LangGraph pipeline (updates reputation ledger)"
                    >
                      <Sparkles className="h-3.5 w-3.5" strokeWidth={1.5} />
                      Deep Analysis
                    </Button>
                  </div>
                </div>
              </form>
            )}
          </section>
        </div>
      </div>

      {/* Clickable Citation Row Drawer */}
      <Drawer
        open={citationOpen}
        onClose={() => setCitationOpen(false)}
        title={citation ? `Source record: ${citation.ref}` : "Loading source record…"}
        subtitle={citation ? citation.dataset_name : undefined}
        widthClass="max-w-md"
      >
        {citationLoading ? (
          <DataLoader compact label="Fetching record from storage…" />
        ) : citation?.parsed ? (
          <dl className="divide-y divide-[var(--border-subtle)] rounded-[6px] border border-[var(--border)] bg-[var(--bg)]">
            {Object.entries(citation.parsed).map(([k, v]) => (
              <div key={k} className="px-4 py-2.5 text-[13.5px]">
                <dt className="font-mono text-[11.5px] uppercase tracking-wider text-[var(--text-muted)]">
                  {k}
                </dt>
                <dd className="mt-0.5 break-words text-[var(--text-primary)]">
                  {typeof v === "object" ? JSON.stringify(v) : String(v)}
                </dd>
              </div>
            ))}
          </dl>
        ) : citation ? (
          <pre className="whitespace-pre-wrap rounded-[6px] border border-[var(--border)] bg-[var(--bg)] p-4 font-mono text-[13px] leading-6 text-[var(--text-primary)]">
            {citation.raw_text}
          </pre>
        ) : null}
      </Drawer>
    </AppShell>
  );
}
