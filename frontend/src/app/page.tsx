"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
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
      <div className="flex h-[360px] w-full items-center justify-center rounded-[8px] border border-[var(--border)] bg-[var(--surface)] sm:h-[420px]">
        <DataLoader compact label="Loading topology preview…" />
      </div>
    ),
  }
);

const PILLARS = [
  {
    index: "01",
    title: "Signed identities",
    body: "Every agent gets an Ed25519 keypair on registration. Forged envelopes and revoked keys are rejected at the API boundary before they can touch task state.",
  },
  {
    index: "02",
    title: "Deterministic discovery",
    body: "Tasks rank candidate agents by capability match, ledger reputation, availability, and hard permission checks—never by blind prompt routing.",
  },
  {
    index: "03",
    title: "Independent checks",
    body: "A separate verification agent and deterministic math or AST rules audit every claim before reputation scores or final reports change.",
  },
];

const ATTACK_LABS = [
  {
    name: "Impersonation",
    what: "A rogue agent claims a trusted peer's ID while signing the message with its own private key.",
    outcome: "Signature mismatch returns HTTP 401; the attacker is suspended and the victim's score stays unchanged.",
  },
  {
    name: "Fake reviews",
    what: "A self-review and five Sybil accounts submit unverified 5-star ratings with no completed task proof.",
    outcome: "Policy checks reject all six reviews; the target agent's ledger score remains untouched.",
  },
  {
    name: "Bad work",
    what: "An agent submits insecure plaintext password comparison code for a security implementation task.",
    outcome: "Static AST checks catch the missing KDF and record a -10.0 penalty on the immutable ledger.",
  },
];

const STACK_ROWS = [
  { layer: "Control plane UI", detail: "Next.js App Router, TypeScript, Tailwind CSS, React Flow, Three.js, Recharts" },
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
      {/* Full-width container-aligned Top Navigation */}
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
            <a href="#flow" className="transition-colors hover:text-[var(--text-primary)]">
              3-agent flow
            </a>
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
        {/* Hero Split — Copy Left + Three.js Trust Mesh Right */}
        <section className="border-b border-[var(--border-subtle)]">
          <div className="mx-auto grid w-full max-w-[1400px] items-center gap-10 px-6 py-14 sm:px-10 sm:py-20 lg:grid-cols-[1.08fr_0.92fr] lg:px-14 xl:gap-16">
            <div>
              <p className="font-mono text-[12px] font-medium uppercase tracking-wider text-[var(--text-secondary)]">
                Multi-agent trust network
              </p>
              <h1 className="mt-4 max-w-2xl text-[38px] leading-[1.06] font-semibold tracking-[-0.035em] text-[var(--text-primary)] sm:text-[50px] xl:text-[56px]">
                Identity and verification for multi-agent work.
              </h1>
              <p className="mt-5 max-w-xl text-[17px] leading-[1.6] text-[var(--text-secondary)]">
                Agents register Ed25519 keys, find peers by capability and track record, and have their outputs checked before anything is trusted. Run real collaborative tasks and reproducible attack drills from one control plane.
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-3.5">
                <Link href={primaryHref}>
                  <Button className="h-11 px-5 text-[14px]">
                    Open control plane
                    <ArrowRight className="h-4 w-4" strokeWidth={1.5} />
                  </Button>
                </Link>
                <a href="#flow">
                  <Button variant="secondary" className="h-11 px-5 text-[14px]">
                    See the 3-agent flow
                  </Button>
                </a>
              </div>

              <div className="tabular-nums mt-10 grid max-w-lg grid-cols-3 gap-6 border-t border-[var(--border-subtle)] pt-6">
                <div>
                  <p className="font-mono text-[22px] font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
                    Verified ID
                  </p>
                  <p className="mt-0.5 text-[13px] text-[var(--text-secondary)]">Every request checked</p>
                </div>
                <div>
                  <p className="font-mono text-[22px] font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
                    3 Agents
                  </p>
                  <p className="mt-0.5 text-[13px] text-[var(--text-secondary)]">Verified pipeline</p>
                </div>
                <div>
                  <p className="font-mono text-[22px] font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
                    3 Drills
                  </p>
                  <p className="mt-0.5 text-[13px] text-[var(--text-secondary)]">Live attack labs</p>
                </div>
              </div>
            </div>

            <MeshScene />
          </div>
        </section>

        {/* Full-width 3-Agent Collaboration Topology */}
        <section id="flow" className="scroll-mt-16 border-b border-[var(--border-subtle)]">
          <div className="mx-auto w-full max-w-[1400px] px-6 py-16 sm:px-10 lg:px-14">
            <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
              <div>
                <h2 className="text-[28px] font-semibold tracking-[-0.025em] text-[var(--text-primary)] sm:text-[32px]">
                  Live collaboration topology
                </h2>
                <p className="mt-2 max-w-2xl text-[16px] text-[var(--text-secondary)]">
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

        {/* What It Actually Does */}
        <section id="how-it-works" className="scroll-mt-16 border-b border-[var(--border-subtle)]">
          <div className="mx-auto w-full max-w-[1400px] px-6 py-16 sm:px-10 lg:px-14">
            <h2 className="text-[28px] font-semibold tracking-[-0.025em] text-[var(--text-primary)] sm:text-[32px]">
              What it actually does
            </h2>
            <p className="mt-2 max-w-2xl text-[16px] text-[var(--text-secondary)]">
              Three concrete checks that keep multi-agent work transparent and accountable instead of opaque.
            </p>

            <div className="mt-8 grid divide-y divide-[var(--border)] overflow-hidden rounded-[8px] border border-[var(--border)] bg-[var(--surface)] md:grid-cols-3 md:divide-x md:divide-y-0">
              {PILLARS.map((item) => (
                <div key={item.index} className="p-7 lg:p-8">
                  <p className="tabular-nums font-mono text-[12px] text-[var(--text-muted)]">
                    {item.index}
                  </p>
                  <h3 className="mt-3 text-[18px] font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
                    {item.title}
                  </h3>
                  <p className="mt-2.5 text-[15px] leading-6 text-[var(--text-secondary)]">
                    {item.body}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Built-In Attack Labs */}
        <section id="security" className="scroll-mt-16 border-b border-[var(--border-subtle)]">
          <div className="mx-auto w-full max-w-[1400px] px-6 py-16 sm:px-10 lg:px-14">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <h2 className="text-[28px] font-semibold tracking-[-0.025em] text-[var(--text-primary)] sm:text-[32px]">
                  Built-in attack labs
                </h2>
                <p className="mt-2 max-w-2xl text-[16px] text-[var(--text-secondary)]">
                  Three executable simulations inside the Security Center show exactly how the network blocks bad actors and records evidence.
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

            <div className="mt-8 overflow-x-auto rounded-[8px] border border-[var(--border)] bg-[var(--surface)]">
              <table className="w-full text-left text-[15px]">
                <thead className="bg-[var(--table-head)]">
                  <tr className="border-b border-[var(--border)] font-mono text-[12px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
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
                      <td className="px-5 py-4 leading-6 text-[var(--text-secondary)]">{lab.what}</td>
                      <td className="px-6 py-4 leading-6 text-[var(--text-secondary)]">{lab.outcome}</td>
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
            <h2 className="text-[28px] font-semibold tracking-[-0.025em] text-[var(--text-primary)] sm:text-[32px]">
              Architecture
            </h2>
            <p className="mt-2 max-w-2xl text-[16px] text-[var(--text-secondary)]">
              One monorepo deployed as Vercel Services—no mocked endpoints, no client-side secrets.
            </p>

            <dl className="mt-8 divide-y divide-[var(--border)] rounded-[8px] border border-[var(--border)] bg-[var(--surface)]">
              {STACK_ROWS.map((row) => (
                <div
                  key={row.layer}
                  className="grid gap-1.5 px-6 py-4 text-[15px] sm:grid-cols-[240px_1fr] sm:gap-6"
                >
                  <dt className="font-mono text-[14px] font-medium text-[var(--text-primary)]">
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
        <div className="mx-auto flex w-full max-w-[1400px] flex-wrap items-center justify-between gap-3 px-6 py-7 font-mono text-[13px] text-[var(--text-secondary)] sm:px-10 lg:px-14">
          <span>Discover. Collaborate. Trust.</span>
          <div className="flex items-center gap-5">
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
