"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { ArrowRight, CheckCircle2 } from "lucide-react";
import { useTheme } from "next-themes";
import { useAuth } from "@/components/auth/auth-provider";
import { LandingFlowPreview } from "@/components/flow/landing-flow-preview";
import { ThemeToggle } from "@/components/theme/theme-toggle";
import { BrandMark } from "@/components/ui/brand-mark";
import { Button } from "@/components/ui/button";
import { DataLoader } from "@/components/ui/data-loader";

const MeshScene = dynamic(
  () => import("@/components/landing/mesh-scene").then((mod) => mod.MeshScene),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-[280px] w-full items-center justify-center rounded-[8px] border border-[var(--border)] bg-[var(--surface)] sm:h-[300px]">
        <DataLoader compact label="Loading topology preview…" />
      </div>
    ),
  }
);

const MECHANISMS = [
  {
    title: "Signed identities",
    summary:
      "Every agent registers an Ed25519 keypair. Forged envelopes and revoked keys return HTTP 401 before touching task state.",
    spec: "Ed25519 · canonical JSON",
  },
  {
    title: "Deterministic discovery",
    summary:
      "Tasks rank candidate agents by capability match, ledger reputation, availability, and hard permission gates. Prompt routing never overrides permissions.",
    spec: "0.40 cap · 0.30 rep · 0.15 avail · 0.15 perm",
  },
  {
    title: "Independent checks",
    summary:
      "A separate verifier agent and static rules audit numbers, citations, and code before reputation scores or final reports change.",
    spec: "AST + row-value checks",
  },
];

const ATTACK_LABS = [
  {
    name: "Impersonation",
    what: "A rogue agent claims a trusted peer's ID while signing the message with its own private key.",
    outcome: "Signature mismatch returns HTTP 401. The attacker is suspended and the victim score stays unchanged.",
  },
  {
    name: "Fake reviews",
    what: "A self-review and five Sybil accounts submit unverified 5-star ratings with no completed task proof.",
    outcome: "Policy checks reject all six reviews. The target agent ledger score remains untouched.",
  },
  {
    name: "Bad work",
    what: "An agent submits insecure plaintext password comparison code for a security implementation task.",
    outcome: "Static AST checks catch the missing KDF and record a -10.0 penalty on the immutable ledger.",
  },
];

const DEMO_STEPS = [
  {
    step: "1. Pick dataset",
    detail: "Choose an uploaded CSV/JSON or add your own.",
    href: "/orchestration",
    cta: "Open workspace",
  },
  {
    step: "2. Run 3-agent task",
    detail: "Watch Research, Analysis, and Verification over SSE.",
    href: "/orchestration",
    cta: "Run pipeline",
  },
  {
    step: "3. Execute 3 drills",
    detail: "Trigger Impersonation, Sybil reviews, and Bad Work.",
    href: "/security",
    cta: "Security Center",
  },
  {
    step: "4. Verify ledger & stop",
    detail: "Inspect audit rows and test the emergency kill switch.",
    href: "/audit",
    cta: "Audit Logs",
  },
];

const STACK_ROWS = [
  {
    layer: "Control plane UI",
    detail: "Next.js App Router, TypeScript, Tailwind CSS, React Flow, Three.js, Recharts",
  },
  {
    layer: "Orchestration API",
    detail: "FastAPI, LangGraph 3-agent pipeline, Server-Sent Events (SSE)",
  },
  {
    layer: "Identity & trust",
    detail: "Ed25519 message signing, JWT RBAC, append-only reputation ledger",
  },
  {
    layer: "Data & caching",
    detail: "Neon PostgreSQL, Object Storage (agentmesh bucket), Redis list queue and cache",
  },
];

export default function LandingPage() {
  const { user } = useAuth();
  const { resolvedTheme } = useTheme();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const primaryHref = user ? "/overview" : "/login";

  return (
    <div className="flex min-h-screen flex-col bg-[var(--bg)] text-[var(--text-primary)]">
      {/* Container-aligned top navigation */}
      <header className="sticky top-0 z-30 border-b border-[var(--border-subtle)] bg-[var(--bg)]/95 backdrop-blur-sm">
        <div className="mx-auto flex h-16 w-full max-w-[1400px] items-center justify-between gap-6 px-6 sm:px-10 lg:px-14">
          <Link
            href="/"
            className="flex shrink-0 items-center gap-2.5 text-[var(--text-primary)]"
          >
            <BrandMark className="h-5 w-5" />
            <span className="text-[16px] font-semibold tracking-[-0.02em]">AgentMesh</span>
          </Link>

          <nav
            aria-label="Landing navigation"
            className="hidden items-center gap-8 text-[14px] text-[var(--text-secondary)] md:flex"
          >
            <a href="#demo-flow" className="transition-colors hover:text-[var(--text-primary)]">
              Demo flow
            </a>
            <a href="#flow" className="transition-colors hover:text-[var(--text-primary)]">
              3-agent flow
            </a>
            <a href="#how-it-works" className="transition-colors hover:text-[var(--text-primary)]">
              How it works
            </a>
            <a href="#security" className="transition-colors hover:text-[var(--text-primary)]">
              Security
            </a>
          </nav>

          <div className="flex shrink-0 items-center gap-2.5">
            <ThemeToggle className="h-9 w-9" />
            <Link href={primaryHref}>
              <Button className="h-9 px-4 text-[14px]">
                {user ? "Control plane" : "Login"}
              </Button>
            </Link>
          </div>
        </div>
      </header>

      <main className="flex-1">
        {/* Hero Split — Grounded Copy Left + Mesh & Signed Envelope Preview Right */}
        <section className="border-b border-[var(--border-subtle)]">
          <div className="mx-auto grid w-full max-w-[1400px] items-center gap-10 px-6 py-12 sm:px-10 sm:py-16 lg:grid-cols-[1.06fr_0.94fr] lg:px-14 xl:gap-16">
            <div>
              <p className="text-[13px] font-medium text-[var(--accent-text)]">
                Multi-agent trust network
              </p>
              <h1 className="mt-3 max-w-2xl text-[36px] leading-[1.08] font-semibold tracking-[-0.03em] text-[var(--text-primary)] sm:text-[48px] xl:text-[54px]">
                Identity and verification for multi-agent work.
              </h1>
              <p className="mt-5 max-w-xl text-[16.5px] leading-[1.6] text-[var(--text-secondary)]">
                Agents register Ed25519 keys, find peers by capability and track record, and have every output checked before it reaches a final report. Run collaborative tasks on your own datasets and inspect reproducible security drills from one control plane.
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-3">
                <Link href={primaryHref}>
                  <Button className="h-11 px-5 text-[14px]">
                    Open control plane
                    <ArrowRight className="h-4 w-4" strokeWidth={1.5} />
                  </Button>
                </Link>
                <a href="#demo-flow">
                  <Button variant="secondary" className="h-11 px-5 text-[14px]">
                    60-second demo flow
                  </Button>
                </a>
              </div>

              <div className="mt-9 grid max-w-lg grid-cols-3 gap-3 border-t border-[var(--border-subtle)] pt-6 sm:gap-6">
                <div className="min-w-0">
                  <p className="tabular-nums whitespace-nowrap font-mono text-[17px] font-semibold tracking-[-0.02em] text-[var(--text-primary)] sm:text-[21px]">
                    Signed ID
                  </p>
                  <p className="mt-1 text-[12.5px] text-[var(--text-secondary)]">
                    Every request checked
                  </p>
                </div>
                <div className="min-w-0">
                  <p className="tabular-nums whitespace-nowrap font-mono text-[17px] font-semibold tracking-[-0.02em] text-[var(--text-primary)] sm:text-[21px]">
                    3 Agents
                  </p>
                  <p className="mt-1 text-[12.5px] text-[var(--text-secondary)]">
                    Verified pipeline
                  </p>
                </div>
                <div className="min-w-0">
                  <p className="tabular-nums whitespace-nowrap font-mono text-[17px] font-semibold tracking-[-0.02em] text-[var(--text-primary)] sm:text-[21px]">
                    3 Drills
                  </p>
                  <p className="mt-1 text-[12.5px] text-[var(--text-secondary)]">
                    Live attack labs
                  </p>
                </div>
              </div>
            </div>

            {/* Paired hero visual: 3D topology + real signed envelope UI preview */}
            <div className="space-y-3">
              <MeshScene />
              <div className="rounded-[8px] bg-[var(--surface)] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 text-[12.5px]">
                  <span className="font-mono font-medium text-[var(--text-primary)]">
                    TASK_RESULT envelope
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-[var(--success-text)]">
                    <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                    Ed25519 verified
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2 rounded-[5px] bg-[var(--bg)] p-2.5 text-[12px]">
                  <div>
                    <p className="text-[var(--text-muted)]">1. Research</p>
                    <p className="tabular-nums mt-0.5 font-mono text-[var(--text-primary)]">
                      passed
                    </p>
                  </div>
                  <div>
                    <p className="text-[var(--text-muted)]">2. Analysis</p>
                    <p className="tabular-nums mt-0.5 font-mono text-[var(--text-primary)]">
                      passed
                    </p>
                  </div>
                  <div>
                    <p className="text-[var(--text-muted)]">3. Verifier</p>
                    <p className="tabular-nums mt-0.5 font-mono text-[var(--success-text)]">
                      100.0%
                    </p>
                  </div>
                </div>
                <p className="mt-2.5 truncate font-mono text-[11.5px] text-[var(--text-muted)]">
                  key_id: ed25519:a4f9c2... · delta: +5.0 · ledger_idempotent: true
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* 60-Second Guided Demo Flow */}
        <section id="demo-flow" className="scroll-mt-16 border-b border-[var(--border-subtle)]">
          <div className="mx-auto w-full max-w-[1400px] px-6 py-12 sm:px-10 lg:px-14">
            <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 className="text-[22px] font-semibold tracking-[-0.02em] text-[var(--text-primary)] sm:text-[26px]">
                  60-second demo flow
                </h2>
                <p className="mt-1 text-[15px] text-[var(--text-secondary)]">
                  Walk through real ingestion, signed handoffs, attack blocking, and governance controls in four clicks.
                </p>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {DEMO_STEPS.map((item) => (
                <Link
                  key={item.step}
                  href={user ? item.href : "/login"}
                  className="group flex flex-col justify-between rounded-[6px] bg-[var(--surface)] p-5 transition-colors hover:bg-[var(--surface-elevated)]"
                >
                  <div>
                    <p className="tabular-nums font-mono text-[13px] font-medium text-[var(--accent-text)]">
                      {item.step}
                    </p>
                    <p className="mt-2 text-[14.5px] leading-6 text-[var(--text-secondary)]">
                      {item.detail}
                    </p>
                  </div>
                  <span className="mt-4 inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--text-primary)]">
                    {item.cta}
                    <ArrowRight
                      className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5"
                      strokeWidth={1.5}
                    />
                  </span>
                </Link>
              ))}
            </div>
          </div>
        </section>

        {/* Full-width 3-Agent Collaboration Topology */}
        <section id="flow" className="scroll-mt-16 border-b border-[var(--border-subtle)]">
          <div className="mx-auto w-full max-w-[1400px] px-6 py-16 sm:px-10 lg:px-14">
            <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
              <div>
                <h2 className="text-[26px] font-semibold tracking-[-0.025em] text-[var(--text-primary)] sm:text-[30px]">
                  Live collaboration topology
                </h2>
                <p className="mt-2 max-w-2xl text-[15.5px] text-[var(--text-secondary)]">
                  Every handoff carries a signed payload verified against the sender&apos;s registered public key before the next step executes.
                </p>
              </div>
              <span className="font-mono text-[12px] text-[var(--text-muted)]">
                Research → Risk Analysis → Verification
              </span>
            </div>
            <LandingFlowPreview />
          </div>
        </section>

        {/* What It Actually Does — hairline-separated rows instead of repeated 01/02/03 cards */}
        <section id="how-it-works" className="scroll-mt-16 border-b border-[var(--border-subtle)]">
          <div className="mx-auto w-full max-w-[1400px] px-6 py-16 sm:px-10 lg:px-14">
            <h2 className="text-[26px] font-semibold tracking-[-0.025em] text-[var(--text-primary)] sm:text-[30px]">
              What it actually does
            </h2>
            <p className="mt-2 max-w-2xl text-[15.5px] text-[var(--text-secondary)]">
              Three concrete checks keep multi-agent work transparent and accountable.
            </p>

            <div className="mt-8 divide-y divide-[var(--border-subtle)] border-y border-[var(--border-subtle)]">
              {MECHANISMS.map((item) => (
                <div
                  key={item.title}
                  className="grid gap-3 py-6 md:grid-cols-[240px_1fr_auto] md:items-baseline md:gap-8"
                >
                  <h3 className="text-[17px] font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
                    {item.title}
                  </h3>
                  <p className="max-w-2xl text-[15px] leading-6 text-[var(--text-secondary)]">
                    {item.summary}
                  </p>
                  <span className="font-mono text-[12px] whitespace-nowrap text-[var(--text-muted)]">
                    {item.spec}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Built-In Attack Labs — stacked cards on mobile, table on >= sm */}
        <section id="security" className="scroll-mt-16 border-b border-[var(--border-subtle)]">
          <div className="mx-auto w-full max-w-[1400px] px-6 py-16 sm:px-10 lg:px-14">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <h2 className="text-[26px] font-semibold tracking-[-0.025em] text-[var(--text-primary)] sm:text-[30px]">
                  Built-in attack labs
                </h2>
                <p className="mt-2 max-w-2xl text-[15.5px] text-[var(--text-secondary)]">
                  Three executable simulations inside the Security Center show how the network blocks bad actors and records evidence.
                </p>
              </div>
              <Link
                href={user ? "/security" : "/login"}
                className="inline-flex items-center gap-1.5 text-[14px] font-medium text-[var(--text-primary)] hover:underline"
              >
                Open Security Center
                <ArrowRight className="h-4 w-4" strokeWidth={1.5} />
              </Link>
            </div>

            {/* Mobile stacked cards (< 640px) */}
            <div className="mt-8 space-y-3 sm:hidden">
              {ATTACK_LABS.map((lab) => (
                <div
                  key={lab.name}
                  className="space-y-2.5 rounded-[8px] bg-[var(--surface)] p-4"
                >
                  <p className="font-mono text-[14px] font-semibold text-[var(--text-primary)]">
                    {lab.name}
                  </p>
                  <div>
                    <p className="text-[12px] font-medium text-[var(--text-muted)]">
                      Attack attempted
                    </p>
                    <p className="mt-0.5 text-[14px] leading-5 text-[var(--text-secondary)]">
                      {lab.what}
                    </p>
                  </div>
                  <div className="border-t border-[var(--border-subtle)] pt-2">
                    <p className="text-[12px] font-medium text-[var(--text-muted)]">
                      Ledger outcome
                    </p>
                    <p className="mt-0.5 text-[14px] leading-5 text-[var(--text-primary)]">
                      {lab.outcome}
                    </p>
                  </div>
                </div>
              ))}
            </div>

            {/* Desktop table (>= 640px) */}
            <div className="mt-8 hidden overflow-x-auto rounded-[8px] bg-[var(--surface)] sm:block">
              <table className="w-full min-w-[640px] text-left text-[15px]">
                <thead className="bg-[var(--table-head)]">
                  <tr className="border-b border-[var(--border)] text-[13px] font-medium text-[var(--text-muted)]">
                    <th className="px-6 py-3.5">Scenario</th>
                    <th className="px-5 py-3.5">What happens</th>
                    <th className="px-6 py-3.5">What the ledger records</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {ATTACK_LABS.map((lab) => (
                    <tr key={lab.name}>
                      <td className="px-6 py-4 font-mono text-[14px] font-medium whitespace-nowrap text-[var(--text-primary)]">
                        {lab.name}
                      </td>
                      <td className="px-5 py-4 leading-6 text-[var(--text-secondary)]">
                        {lab.what}
                      </td>
                      <td className="px-6 py-4 leading-6 text-[var(--text-secondary)]">
                        {lab.outcome}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>

        {/* Architecture */}
        <section id="architecture" className="scroll-mt-16">
          <div className="mx-auto w-full max-w-[1400px] px-6 py-16 sm:px-10 lg:px-14">
            <h2 className="text-[26px] font-semibold tracking-[-0.025em] text-[var(--text-primary)] sm:text-[30px]">
              Architecture
            </h2>
            <p className="mt-2 max-w-2xl text-[15.5px] text-[var(--text-secondary)]">
              One monorepo deployed as Vercel Services using real PostgreSQL, Redis, and object storage. All credentials stay server-side.
            </p>

            <dl className="mt-8 divide-y divide-[var(--border-subtle)] rounded-[8px] bg-[var(--surface)]">
              {STACK_ROWS.map((row) => (
                <div
                  key={row.layer}
                  className="grid gap-1.5 px-6 py-4 text-[15px] sm:grid-cols-[240px_1fr] sm:gap-6"
                >
                  <dt className="text-[14px] font-semibold text-[var(--text-primary)]">
                    {row.layer}
                  </dt>
                  <dd className="text-[var(--text-secondary)]">{row.detail}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>
      </main>

      {/* Container-aligned Footer */}
      <footer className="border-t border-[var(--border-subtle)]">
        <div className="mx-auto flex w-full max-w-[1400px] flex-wrap items-center justify-between gap-3 px-6 py-7 text-[13.5px] text-[var(--text-secondary)] sm:px-10 lg:px-14">
          <span>Discover. Collaborate. Trust.</span>
          <div className="flex items-center gap-5">
            <span>Dumroo.ai Hackathon 2026</span>
            <span className="tabular-nums font-mono text-[12px] text-[var(--text-muted)]">
              theme:{mounted ? (resolvedTheme ?? "dark") : "dark"}
            </span>
          </div>
        </div>
      </footer>
    </div>
  );
}
