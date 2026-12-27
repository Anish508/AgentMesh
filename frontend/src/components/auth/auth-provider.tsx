"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { KeyRound, Lock, ShieldCheck, Workflow } from "lucide-react";
import { api, type AuthUser, getStoredToken, setStoredToken } from "@/lib/api";
import { Button } from "@/components/ui/button";

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  logout: () => void;
  canMutate: boolean;
  isAdmin: boolean;
}

const AuthContext = createContext<AuthContextValue>({
  user: null,
  loading: true,
  logout: () => {},
  canMutate: false,
  isAdmin: false,
});

export function useAuth() {
  return useContext(AuthContext);
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [authError, setAuthError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const verify = useCallback(async () => {
    const token = getStoredToken();
    if (!token) {
      setUser(null);
      setLoading(false);
      return;
    }
    try {
      const me = await api.me();
      setUser(me);
    } catch {
      setStoredToken(null);
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void verify();
  }, [verify]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setAuthError(null);
    try {
      const res = await api.login(email, password);
      setStoredToken(res.access_token);
      setUser(res.user);
      setPassword("");
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Authentication failed.");
    } finally {
      setSubmitting(false);
    }
  };

  const logout = useCallback(() => {
    setStoredToken(null);
    setUser(null);
  }, []);

  if (loading) {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center gap-3 bg-[var(--bg)]">
        <div className="h-5 w-5 animate-spin rounded-full border-2 border-[var(--border)] border-t-[var(--accent-text)]" />
        <p className="font-mono text-xs uppercase tracking-wider text-[var(--text-muted)]">
          Verifying Session
        </p>
      </main>
    );
  }

  if (!user) {
    return (
      <div className="grid min-h-screen bg-[var(--bg)] lg:grid-cols-[1.1fr_1fr]">
        <aside className="hidden flex-col justify-between border-r border-[var(--border)] bg-[var(--surface)] p-12 lg:flex">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-[5px] border border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent-text)]">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <p className="text-base font-semibold tracking-tight text-[var(--text-primary)]">
                AgentMesh
              </p>
              <p className="font-mono text-xs uppercase tracking-[0.12em] text-[var(--text-muted)]">
                Control Plane
              </p>
            </div>
          </div>

          <div className="max-w-lg space-y-7">
            <div>
              <h1 className="text-3xl font-semibold leading-[1.2] tracking-[-0.025em] text-[var(--text-primary)]">
                Trust-aware coordination for autonomous agent networks.
              </h1>
              <p className="mt-4 text-[15px] leading-6 text-[var(--text-secondary)]">
                An agent should never be trusted solely because it exists on a network.
                Authenticate every identity, constrain permissions deterministically, and
                audit every collaboration step before updating reputation.
              </p>
            </div>

            <div className="space-y-4 border-t border-[var(--border)] pt-6 text-sm">
              <div className="flex items-start gap-3">
                <KeyRound className="mt-1 h-4 w-4 shrink-0 text-[var(--teal)]" />
                <div>
                  <p className="font-medium text-[var(--text-primary)]">Ed25519 Identity Verification</p>
                  <p className="text-[13px] leading-5 text-[var(--text-secondary)]">
                    Canonical signed envelopes reject forged identities and untrusted claims.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <Workflow className="mt-1 h-4 w-4 shrink-0 text-[var(--accent-text)]" />
                <div>
                  <p className="font-medium text-[var(--text-primary)]">Deterministic Verification</p>
                  <p className="text-[13px] leading-5 text-[var(--text-secondary)]">
                    Independent calculations and AST checks govern task verdicts and ledger updates.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <Lock className="mt-1 h-4 w-4 shrink-0 text-[var(--text-secondary)]" />
                <div>
                  <p className="font-medium text-[var(--text-primary)]">Backend-Enforced Human Controls</p>
                  <p className="text-[13px] leading-5 text-[var(--text-secondary)]">
                    Role-gated suspension, key revocation, cancellation, and global emergency stop.
                  </p>
                </div>
              </div>
            </div>
          </div>

          <p className="font-mono text-xs text-[var(--text-muted)]">
            Dumroo.ai Hackathon 2026 · Discover. Collaborate. Trust.
          </p>
        </aside>

        <main className="flex items-center justify-center p-6">
          <div className="w-full max-w-md rounded-[6px] border border-[var(--border)] bg-[var(--surface)] p-8">
            <div className="mb-6">
              <div className="mb-4 flex items-center gap-2.5 lg:hidden">
                <div className="flex h-8 w-8 items-center justify-center rounded-[5px] border border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent-text)]">
                  <ShieldCheck className="h-4 w-4" />
                </div>
                <span className="text-base font-semibold">AgentMesh</span>
              </div>
              <h2 className="text-xl font-semibold tracking-tight text-[var(--text-primary)]">
                Sign in to Operator Console
              </h2>
              <p className="mt-1.5 text-sm text-[var(--text-secondary)]">
                JWT session with role-based access control.
              </p>
            </div>

            <form onSubmit={handleLogin} className="space-y-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="login-email"
                  className="block text-[13px] font-medium text-[var(--text-secondary)]"
                >
                  Operator Email
                </label>
                <input
                  id="login-email"
                  type="email"
                  autoComplete="username"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="admin@agentmesh.local"
                  className="h-10 w-full rounded-[5px] border border-[var(--border)] bg-[var(--bg)] px-3 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-text)] focus:outline-none"
                />
              </div>
              <div className="space-y-1.5">
                <label
                  htmlFor="login-password"
                  className="block text-[13px] font-medium text-[var(--text-secondary)]"
                >
                  Password
                </label>
                <input
                  id="login-password"
                  type="password"
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter operator password"
                  className="h-10 w-full rounded-[5px] border border-[var(--border)] bg-[var(--bg)] px-3 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-text)] focus:outline-none"
                />
              </div>

              {authError && (
                <div
                  role="alert"
                  className="rounded-[5px] border border-[var(--danger-border)] bg-[var(--danger-soft)] px-3.5 py-2.5 text-[13px] text-[#fca5a5]"
                >
                  {authError}
                </div>
              )}

              <Button type="submit" className="h-10 w-full text-sm" disabled={submitting}>
                {submitting ? "Authenticating…" : "Sign in"}
              </Button>
            </form>

            <p className="mt-6 border-t border-[var(--border-subtle)] pt-4 text-xs leading-5 text-[var(--text-muted)]">
              Use the seeded administrator credentials configured via server environment variables
              (DEMO_ADMIN_EMAIL / DEMO_ADMIN_PASSWORD).
            </p>
          </div>
        </main>
      </div>
    );
  }

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        logout,
        canMutate: user.role === "admin" || user.role === "operator",
        isAdmin: user.role === "admin",
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}
