# Demo Guide — AgentMesh (Synthetic Manufacturing Scenario)

All entities and numbers are **100% synthetic** (`Vanguard Dynamics Manufacturing`, `Kuroda Precision Micro`, `Solis Actuator Systems`, `Meridian Photonics`).

## Fresh Demo Flow

1. **Apply migrations & seed the 3 built-in agents:**
   ```powershell
   cd d:\dumroo.ai\backend
   .venv\Scripts\python.exe -m alembic upgrade head
   .venv\Scripts\python.exe -m scripts.seed_dev
   ```
2. **Start backend (`http://127.0.0.1:8000`) & frontend (`http://localhost:3000`).**
3. **Sign in** using `DEMO_ADMIN_EMAIL` / `DEMO_ADMIN_PASSWORD` from `backend/.env`.
4. **Overview (`/`):** Show live KPI cards, Neon/Redis/LLM status, and initial reputation scores (`50/100` each).
5. **Agent Registry (`/registry`):** Inspect `research-agent`, `risk-analysis-agent`, and `verification-agent` — show Ed25519 key fingerprints, capabilities, and permissions (no private keys stored).
6. **Task Orchestration (`/tasks`):**
   * Click **Preview Discovery** to show deterministic weighted scoring + Redis cache hit on second click.
   * Click **Launch 3-Agent Run** to stream the live SSE LangGraph collaboration:
     1. Research Agent (`gemini-3.5-flash-lite`) extracts grounded `REC-*` evidence.
     2. Risk Analysis Agent computes `buffer_gap_days`, `units_at_risk`, `revenue_at_risk_usd`, and `sla_penalty_usd`.
     3. Verification Agent recalculates every number independently + runs Groq semantic review.
     4. All 3 inter-agent messages pass Ed25519 signature verification; each agent earns `+5` (`50 → 55`).
7. **Security Center (`/security`):**
   * **Attack 1 (Impersonation):** Forged signature claiming `sim-trusted-target` is rejected (`401`); attacker suspended; victim reputation unchanged.
   * **Attack 2 (Fake Reviews):** Self-review + 5 Sybil reviews all rejected; target remains `50.0`.
   * **Attack 3 (Bad Work):** Plaintext password comparison fails 4 deterministic AST checks; agent penalized `-10` (`50 → 40`).
8. **Audit Logs (`/audit`) & Settings (`/settings`):**
   * Show complete chronological traceability & export snapshot.
   * Trigger **Global Emergency Stop**, verify new task creation returns `423`, then **Resume Network**.
   * Show **LLM Usage Telemetry** with real token counts and Redis cache hits.
