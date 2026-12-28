"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { api, type AuthUser, getStoredToken, setStoredToken } from "@/lib/api";
import { BrandMark } from "@/components/ui/brand-mark";
import { Button } from "@/components/ui/button";
import { DataLoader } from "@/components/ui/data-loader";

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
      <main className="flex min-h-screen items-center justify-center bg-[var(--bg)]">
        <DataLoader label="Verifying operator session…" />
      </main>
    );
  }

  if (!user) {
    return (
      <main className="flex min-h-screen flex-col justify-between bg-[var(--bg)] px-6 py-8">
        <div className="mx-auto flex w-full max-w-5xl items-center justify-between">
          <div className="flex items-center gap-2.5 text-[var(--text-primary)]">
            <BrandMark className="h-4 w-4" />
            <span className="text-[14px] font-semibold tracking-[-0.02em]">AgentMesh</span>
          </div>
          <span className="font-mono text-[11px] uppercase tracking-wider text-[var(--text-secondary)]">
            Control Plane
          </span>
        </div>

        <div className="mx-auto w-full max-w-[380px]">
          <div className="rounded-[6px] border border-[var(--border)] bg-[var(--surface)] p-7">
            <div className="mb-6">
              <h1 className="text-[20px] font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
                Sign in
              </h1>
              <p className="mt-1 text-[13px] text-[var(--text-secondary)]">
                Authenticate with your operator credentials to access the AgentMesh network.
              </p>
            </div>

            <form onSubmit={handleLogin} className="space-y-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="login-email"
                  className="block font-mono text-[11px] uppercase tracking-wider text-[var(--text-secondary)]"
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
                  className="h-9 w-full rounded-[4px] border border-[var(--border)] bg-[var(--bg)] px-3 font-mono text-[13px] text-[var(--text-primary)] placeholder:text-[#5c5c66] focus:border-[var(--border-strong)] focus:outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="login-password"
                  className="block font-mono text-[11px] uppercase tracking-wider text-[var(--text-secondary)]"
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
                  placeholder="Enter password"
                  className="h-9 w-full rounded-[4px] border border-[var(--border)] bg-[var(--bg)] px-3 font-mono text-[13px] text-[var(--text-primary)] placeholder:text-[#5c5c66] focus:border-[var(--border-strong)] focus:outline-none"
                />
              </div>

              {authError && (
                <div
                  role="alert"
                  className="rounded-[4px] border border-[var(--danger-border)] bg-[var(--danger-soft)] px-3 py-2 text-xs text-[#f87171]"
                >
                  {authError}
                </div>
              )}

              <Button type="submit" className="h-9 w-full" disabled={submitting}>
                {submitting ? "Authenticating…" : "Continue"}
              </Button>
            </form>

            <div className="mt-6 border-t border-[var(--border-subtle)] pt-4">
              <div className="grid grid-cols-3 gap-2 font-mono text-[11px] text-[var(--text-secondary)]">
                <div>
                  <p className="text-[var(--text-primary)]">Ed25519</p>
                  <p className="text-[var(--text-muted)]">Identity</p>
                </div>
                <div>
                  <p className="text-[var(--text-primary)]">RBAC</p>
                  <p className="text-[var(--text-muted)]">JWT Auth</p>
                </div>
                <div>
                  <p className="text-[var(--text-primary)]">SSE</p>
                  <p className="text-[var(--text-muted)]">Live DAG</p>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="mx-auto flex w-full max-w-5xl flex-wrap items-center justify-between gap-2 font-mono text-[11px] text-[var(--text-secondary)]">
          <span>Discover. Collaborate. Trust.</span>
          <span>Dumroo.ai Hackathon 2026</span>
        </div>
      </main>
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
