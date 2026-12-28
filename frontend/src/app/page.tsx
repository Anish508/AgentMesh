"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { useTheme } from "next-themes";
import { useAuth } from "@/components/auth/auth-provider";
import { LandingFlowPreview } from "@/components/flow/landing-flow-preview";
import { ThemeToggle } from "@/components/theme/theme-toggle";
import { BrandMark } from "@/components/ui/brand-mark";
import { Button } from "@/components/ui/button";

const PILLARS = [
  {
    index: "01",
    title: "Signed identities",
    body: "Every agent gets an Ed25519 keypair on registration. Forged envelopes and revoked keys are rejected at the API boundary before reaching task state.",
  },
  {
    index: "02",
    title: "Deterministic discovery",
    body: "Tasks rank candidate agents using capability match, ledger reputation, availability, and hard permission checks—never blind prompt routing.",
  },
  {
    index: "03",
    title: "Independent checks",
    body: "A separate verification agent and deterministic math/AST rules audit claims before reputation scores or final reports change.",
  },
];

const ATTACK_LABS = [
  {
    name: "Impersonation",
    what: "A rogue agent claims a trusted peer's ID while signing with its own key.",
    outcome: "Signature mismatch returns HTTP 401; attacker is suspended and victim score stays unchanged.",
  },
  {
    name: "Fake reviews",
    what: "A self-review and five Sybil accounts submit unverified 5-star ratings with no task proof.",
    outcome: "Policy checks reject all six reviews; the target agent's ledger score remains untouched.",
  },
  {
    name: "Bad work",
    what: "An agent submits insecure plaintext password comparison code for a security task.",
    outcome: "Static AST checks catch the missing KDF and record a -10.0 penalty on the immutable ledger.",
  },
];

const STACK_ROWS = [
  { layer: "Control plane UI", detail: "Next.js App Router, TypeScript, Tailwind CSS, React Flow, Recharts" },
  { layer: "Orchestration API", detail: "FastAPI, LangGraph 3-agent pipeline, Server-Sent Events (SSE)" },
  { layer: "Identity & trust", detail: "Ed25519 message signing, JWT RBAC, append-only reputation ledger" },
  { layer: "Data & caching", detail: "Neon PostgreSQL, Object Storage exports, least-privilege Redis ACL" },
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
      {/* Container-aligned Top Navigation */}
      <header className="sticky top-0 z-30 border-b border-[var(--border-subtle)] bg-[var(--bg)]/95 backdrop-blur-sm">
        <div className="mx-auto flex h-14 w-full max-w-5xl items-center justify-between gap-4 px-5 sm:px-6">
          <Link
            href="/"
            className="flex shrink-0 items-center gap-2.5 text-[var(--text-primary)]"
          >
            <BrandMark className="h-4 w-4" />
            <span className="text-[14px] font-semibold tracking-[-0.02em]">AgentMesh</span>
          </Link>

          <nav
            aria-label="Landing navigation"
            className="hidden items-center gap-6 text-[13px] text-[var(--text-secondary)] md:flex"
          >
            <a href="#how-it-works" className="transition-colors hover:text-[var(--text-primary)]">
              How it works
            </a>
            <a href="#security" className="transition-colors hover:text-[var(--text-primary)]">
              Security
            </a>
            <a href="#architecture" className="transition-colors hover:text-[var(--text-primary)]">
              Architecture
            </a>
          </nav>

          <div className="flex shrink-0 items-center gap-2">
            <ThemeToggle />
            <Link href={primaryHref}>
              <Button size="sm">{user ? "Control plane" : "Login"}</Button>
            </Link>
          </div>
        </div>
      </header>

      <main className="flex-1">
        {/* Hero */}
        <section className="border-b border-[var(--border-subtle)]">
          <div className="mx-auto w-full max-w-5xl px-5 py-16 sm:px-6 sm:py-20">
            <p className="font-mono text-[11px] font-medium uppercase tracking-wider text-[var(--text-secondary)]">
              Multi-agent trust network
            </p>
            <h1 className="mt-3 max-w-2xl text-[32px] leading-[1.12] font-semibold tracking-[-0.03em] text-[var(--text-primary)] sm:text-[42px]">
              Identity and verification for multi-agent work.
            </h1>
            <p className="mt-4 max-w-xl text-[15px] leading-6 text-[var(--text-secondary)]">
              Agents register Ed25519 keys, discover peers by capability and reputation, and have their outputs checked before anything is trusted. Built as a working control plane with live execution traces and reproducible security drills.
            </p>

            <div className="mt-7 flex flex-wrap items-center gap-3">
              <Link href={primaryHref}>
                <Button className="h-9 px-4">
                  Open control plane
                  <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.5} />
                </Button>
              </Link>
              <a href="#flow">
                <Button variant="secondary" className="h-9 px-4">
                  See the 3-agent flow
                </Button>
              </a>
            </div>

            {/* Compact React Flow topology preview */}
            <div id="flow" className="mt-12 scroll-mt-20">
              <div className="mb-2.5 flex items-center justify-between gap-3">
                <span className="font-mono text-[11px] uppercase tracking-wider text-[var(--text-secondary)]">
                  Live collaboration topology
                </span>
                <span className="font-mono text-[11px] text-[var(--text-muted)]">
                  Research → Risk Analysis → Verification
                </span>
              </div>
              <LandingFlowPreview />
            </div>
          </div>
        </section>

        {/* What It Actually Does */}
        <section id="how-it-works" className="scroll-mt-14 border-b border-[var(--border-subtle)]">
          <div className="mx-auto w-full max-w-5xl px-5 py-16 sm:px-6">
            <h2 className="text-[20px] font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
              What it actually does
            </h2>
            <p className="mt-1.5 max-w-xl text-[14px] text-[var(--text-secondary)]">
              Three small mechanisms that keep autonomous collaboration inspectable instead of opaque.
            </p>

            <div className="mt-8 grid divide-y divide-[var(--border)] overflow-hidden rounded-[6px] border border-[var(--border)] bg-[var(--surface)] md:grid-cols-3 md:divide-x md:divide-y-0">
              {PILLARS.map((item) => (
                <div key={item.index} className="p-6">
                  <p className="tabular-nums font-mono text-[11px] text-[var(--text-muted)]">
                    {item.index}
                  </p>
                  <h3 className="mt-2.5 text-[15px] font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
                    {item.title}
                  </h3>
                  <p className="mt-2 text-[13px] leading-5 text-[var(--text-secondary)]">
                    {item.body}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Built-In Attack Labs */}
        <section id="security" className="scroll-mt-14 border-b border-[var(--border-subtle)]">
          <div className="mx-auto w-full max-w-5xl px-5 py-16 sm:px-6">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <h2 className="text-[20px] font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
                  Built-in attack labs
                </h2>
                <p className="mt-1.5 max-w-xl text-[14px] text-[var(--text-secondary)]">
                  Three executable simulations inside the Security Center prove how the network responds to bad actors.
                </p>
              </div>
              <Link
                href={user ? "/security" : "/login"}
                className="inline-flex items-center gap-1 text-[13px] font-medium text-[var(--text-primary)] hover:underline"
              >
                Open Security Center
                <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.5} />
              </Link>
            </div>

            <div className="mt-8 overflow-x-auto rounded-[6px] border border-[var(--border)] bg-[var(--surface)]">
              <table className="w-full text-left text-[13px]">
                <thead className="bg-[var(--table-head)]">
                  <tr className="border-b border-[var(--border)] font-mono text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                    <th className="px-5 py-2.5">Scenario</th>
                    <th className="px-4 py-2.5">What happens</th>
                    <th className="px-5 py-2.5">What the ledger records</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {ATTACK_LABS.map((lab) => (
                    <tr key={lab.name}>
                      <td className="px-5 py-3.5 font-mono text-[12px] font-medium whitespace-nowrap text-[var(--text-primary)]">
                        {lab.name}
                      </td>
                      <td className="px-4 py-3.5 text-[var(--text-secondary)]">{lab.what}</td>
                      <td className="px-5 py-3.5 text-[var(--text-secondary)]">{lab.outcome}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>

        {/* Architecture */}
        <section id="architecture" className="scroll-mt-14">
          <div className="mx-auto w-full max-w-5xl px-5 py-16 sm:px-6">
            <h2 className="text-[20px] font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
              Architecture
            </h2>
            <p className="mt-1.5 max-w-xl text-[14px] text-[var(--text-secondary)]">
              One repository deployed as Vercel Services—no mocked endpoints, no client-side secrets.
            </p>

            <dl className="mt-8 divide-y divide-[var(--border)] rounded-[6px] border border-[var(--border)] bg-[var(--surface)]">
              {STACK_ROWS.map((row) => (
                <div
                  key={row.layer}
                  className="grid gap-1 px-5 py-3.5 text-[13px] sm:grid-cols-[200px_1fr] sm:gap-4"
                >
                  <dt className="font-mono text-[12px] font-medium text-[var(--text-primary)]">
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
        <div className="mx-auto flex w-full max-w-5xl flex-wrap items-center justify-between gap-3 px-5 py-6 font-mono text-[11px] text-[var(--text-secondary)] sm:px-6">
          <span>Discover. Collaborate. Trust.</span>
          <div className="flex items-center gap-4">
            <span>Dumroo.ai Hackathon 2026</span>
            <span className="tabular-nums text-[var(--text-muted)]">
              theme:{mounted ? (resolvedTheme ?? "dark") : "dark"}
            </span>
          </div>
        </div>
      </footer>
    </div>
  );
}
