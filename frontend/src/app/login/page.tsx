"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Eye, EyeOff, Zap } from "lucide-react";
import { useAuth } from "@/components/auth/auth-provider";
import { ThemeToggle } from "@/components/theme/theme-toggle";
import { BrandMark } from "@/components/ui/brand-mark";
import { Button } from "@/components/ui/button";
import { DataLoader } from "@/components/ui/data-loader";

export default function LoginPage() {
  const router = useRouter();
  const { user, loading, login, demoLogin } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [quickLoading, setQuickLoading] = useState(false);

  useEffect(() => {
    if (!loading && user) {
      router.replace("/overview");
    }
  }, [loading, user, router]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setAuthError(null);
    try {
      await login(email, password);
      setPassword("");
      router.replace("/overview");
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Authentication failed.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleQuickLogin = async () => {
    setQuickLoading(true);
    setAuthError(null);
    try {
      await demoLogin();
      router.replace("/overview");
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Quick demo login is unavailable.");
    } finally {
      setQuickLoading(false);
    }
  };

  if (loading || user) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[var(--bg)]">
        <DataLoader label={loading ? "Checking session…" : "Opening control plane…"} />
      </main>
    );
  }

  return (
    <div className="flex min-h-screen flex-col justify-between bg-[var(--bg)] text-[var(--text-primary)]">
      {/* Container-aligned Top Bar */}
      <header className="border-b border-[var(--border-subtle)]">
        <div className="mx-auto flex h-14 w-full max-w-5xl items-center justify-between px-5 sm:px-6">
          <Link
            href="/"
            className="flex items-center gap-2.5 text-[var(--text-primary)]"
          >
            <BrandMark className="h-[18px] w-[18px]" />
            <span className="text-[16px] font-semibold tracking-[-0.02em]">AgentMesh</span>
          </Link>
          <div className="flex items-center gap-3">
            <ThemeToggle />
            <span className="font-mono text-[12px] uppercase tracking-wider text-[var(--text-secondary)]">
              Control Plane
            </span>
          </div>
        </div>
      </header>

      {/* Centered Card */}
      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col items-center justify-center px-5 py-12 sm:px-6">
        <div className="w-full max-w-[420px]">
          <Link
            href="/"
            className="mb-4 inline-flex items-center gap-1.5 text-[13px] text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)]"
          >
            <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.5} />
            Back to overview
          </Link>

          <div className="rounded-[6px] border border-[var(--border)] bg-[var(--surface)] p-7">
            <div className="mb-6">
              <h1 className="text-[24px] font-semibold tracking-[-0.025em] text-[var(--text-primary)]">
                Sign in
              </h1>
              <p className="mt-1.5 text-[14px] text-[var(--text-secondary)]">
                Authenticate to inspect agents, run tasks, and verify security controls.
              </p>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="login-email"
                  className="block font-mono text-[12px] uppercase tracking-wider text-[var(--text-secondary)]"
                >
                  Email
                </label>
                <input
                  id="login-email"
                  type="email"
                  autoComplete="username"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="admin@agentmesh.local"
                  className="h-10 w-full rounded-[5px] border border-[var(--border)] bg-[var(--bg)] px-3.5 font-mono text-[14px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus-visible:border-[var(--accent)] focus-visible:outline focus-visible:outline-[1.5px] focus-visible:outline-offset-0 focus-visible:outline-[var(--accent-text)]"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="login-password"
                  className="block font-mono text-[12px] uppercase tracking-wider text-[var(--text-secondary)]"
                >
                  Password
                </label>
                <div className="relative">
                  <input
                    id="login-password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="current-password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter password"
                    className="h-10 w-full rounded-[5px] border border-[var(--border)] bg-[var(--bg)] pr-10 pl-3.5 font-mono text-[14px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus-visible:border-[var(--accent)] focus-visible:outline focus-visible:outline-[1.5px] focus-visible:outline-offset-0 focus-visible:outline-[var(--accent-text)]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    className="absolute top-1/2 right-2 -translate-y-1/2 rounded-[3px] p-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)] focus-visible:outline focus-visible:outline-[1.5px] focus-visible:outline-[var(--accent-text)]"
                  >
                    {showPassword ? (
                      <EyeOff className="h-3.5 w-3.5" strokeWidth={1.5} />
                    ) : (
                      <Eye className="h-3.5 w-3.5" strokeWidth={1.5} />
                    )}
                  </button>
                </div>
              </div>

              {/* Reserved subtle inline feedback region avoids jarring card jumps */}
              <div className="min-h-[20px]" aria-live="polite">
                {authError && (
                  <p
                    role="alert"
                    className="rounded-[4px] border border-[var(--danger-border)] bg-[var(--danger-soft)] px-3 py-2 text-xs text-[var(--danger-text)]"
                  >
                    {authError}
                  </p>
                )}
              </div>

              <div className="space-y-2.5">
                <Button
                  type="submit"
                  className="h-10 w-full text-[14px]"
                  disabled={submitting || quickLoading}
                >
                  {submitting ? "Authenticating…" : "Continue"}
                </Button>

                <div className="relative flex items-center py-0.5">
                  <div className="flex-1 border-t border-[var(--border-subtle)]" />
                  <span className="px-2.5 font-mono text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                    or
                  </span>
                  <div className="flex-1 border-t border-[var(--border-subtle)]" />
                </div>

                <Button
                  type="button"
                  variant="secondary"
                  className="h-10 w-full text-[14px]"
                  disabled={submitting || quickLoading}
                  onClick={() => void handleQuickLogin()}
                >
                  <Zap className="h-4 w-4" strokeWidth={1.5} />
                  {quickLoading ? "Signing in…" : "Quick demo login"}
                </Button>
                <p className="text-center text-[12px] text-[var(--text-muted)]">
                  Signs in via the server-side demo account—no credentials exposed in the browser.
                </p>
              </div>
            </form>
          </div>
        </div>
      </main>

      {/* Container-aligned Footer */}
      <footer className="border-t border-[var(--border-subtle)]">
        <div className="mx-auto flex w-full max-w-5xl flex-wrap items-center justify-between gap-2 px-5 py-6 font-mono text-[12.5px] text-[var(--text-secondary)] sm:px-6">
          <span>Discover. Collaborate. Trust.</span>
          <span>Dumroo.ai Hackathon 2026</span>
        </div>
      </footer>
    </div>
  );
}
