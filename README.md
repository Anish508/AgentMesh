# AgentMesh

> **Discover. Collaborate. Trust.**  
> A Trust-Aware Discovery and Collaboration Network for Autonomous AI Agents — built for **Dumroo.ai Hackathon 2026 (Problem 2: AI Agents Social Network)**.

AgentMesh enforces cryptographic agent identity (Ed25519), deterministic capability-based discovery with hard permission gating, LangGraph three-agent collaboration, independent deterministic verification, an idempotent reputation ledger, three reproducible adversarial attack simulations, and backend-enforced human controls.

---

## Features

* **Ed25519 Identity & Signed Messaging:** Canonical sorted UTF-8 JSON message signing and verification. External agents receive their private key once at registration (never stored in Postgres or exposed in UI). Built-in/simulation agents use deterministic HKDF-SHA256 derivation from `KEYSTORE_MASTER_KEY` for stateless Vercel cold starts.
* **Autonomous Capability Discovery:** Ranks registered agents deterministically (`0.40 Capability + 0.30 Reputation + 0.15 Availability + 0.15 Permission`). Missing permissions, suspension, or revoked keys are hard eligibility exclusions.
* **Three-Agent Collaboration (LangGraph + SSE):**
  * **Research Agent** (`gemini-3.5-flash-lite`) — extracts grounded evidence from synthetic manufacturing supplier records.
  * **Risk Analysis Agent** (`gemini-3.5-flash-lite`) — combines deterministic SKU revenue/buffer/SLA math with mitigation planning.
  * **Verification Agent** (deterministic rules + `openai/gpt-oss-20b` semantic check) — independently recalculates formulas and checks citation integrity.
* **Dual LLM Provider Abstraction:** Pooled async REST clients for **Gemini** and **Groq** with configurable routing, bounded retries with jitter, transient-only fallback, Redis caching for deterministic operations, and real token logging (`llm_usage_logs`).
* **Trust & Reputation Ledger:** Backend-only transactional score adjustments (`+5` verified success, `-5` failed verification, `-10` confirmed bad work) with unique idempotency keys and peer review Sybil/burst validation.
* **Three Mandatory Attack Simulations:** Impersonation, Fake Reviews (Sybil cluster), and Bad Work (safe AST/static plaintext-password detection — zero `exec`/`eval`).
* **Human Control & Auditability:** JWT RBAC (`admin` / `operator` / `viewer`), global emergency stop & resume, task cancellation, agent suspension, key & permission revocation, full audit logs, and JSON snapshot export to Neon Object Storage.

---

## Technology Stack

* **Frontend (`frontend/`):** Next.js 15 (App Router), TypeScript, Tailwind CSS v4, Lucide icons, Recharts, SSE streaming.
* **Backend (`backend/`):** Python 3.12, FastAPI, Pydantic v2, SQLAlchemy 2.x async (`NullPool` + `psycopg[binary]` v3), Alembic, LangGraph, `cryptography` (Ed25519 + HKDF), `PyJWT`, stdlib `scrypt`, `boto3` (Neon Object Storage).
* **Data & Caching:** Neon Lakebase PostgreSQL (pooled + unpooled), Neon Object Storage (`uploads` bucket, path-style S3v4), Redis 8 (`appuser` ACL scoped to `cache:*` and `app:*`).
* **Deployment:** Dual **Vercel** projects (`frontend/` Next.js + `backend/` `@vercel/python` serverless).

---

## Repository Structure

```text
.
├── neon.ts                         # Neon IaC (Postgres + Object Storage bucket `uploads`)
├── backend/
│   ├── api/index.py                # Vercel Python ASGI entrypoint
│   ├── vercel.json                 # Vercel Python routing & maxDuration=60
│   ├── alembic/                    # Migrations (0001_initial_schema — 16 tables)
│   ├── app/
│   │   ├── agents/                 # research_agent, risk_analysis_agent, verification_agent
│   │   ├── api/routes/             # auth, health, agents, messages, discovery, tasks, attacks, control, reputation, llm
│   │   ├── core/                   # config, logging, crypto (Ed25519/HKDF), security (JWT/scrypt)
│   │   ├── data/                   # synthetic_supplier_dataset.json
│   │   ├── db/                     # DeclarativeBase + async NullPool session
│   │   ├── models/                 # 16 normalized SQLAlchemy ORM models
│   │   ├── schemas/                # Pydantic request/response contracts
│   │   └── services/               # discovery, orchestrator (LangGraph), trust, attack, control, redis, storage, llm/
│   ├── scripts/seed_dev.py         # Idempotent seed for admin user + 3 built-in agents
│   └── tests/                      # 15 pytest async integration & security tests
└── frontend/
    └── src/app/                    # 8 dark-mode routes: /, /network, /registry, /tasks, /reputation, /security, /audit, /settings
```

---

## Prerequisites

* Node.js 22+ and npm
* Python 3.12+ and `uv` (or `pip`)
* Neon PostgreSQL + Object Storage project (configured via `neon.ts`)
* Redis 7+/8+ instance with `appuser` ACL (`~cache:* ~app:*`)
* Gemini API key and Groq API key

---

## Local Setup

### 1. Neon Provisioning
```bash
npm i -g neon@latest
neon init -y --org-id <ORG_ID> --project-id <PROJECT_ID> --branch production --services postgres,object-storage
neon deploy
```

### 2. Backend Environment & Dependencies
```bash
cd backend
cp .env.example .env
# Populate DATABASE_URL, DATABASE_URL_UNPOOLED, OBJECT_STORAGE_*, REDIS_URL,
# JWT_SECRET_KEY, KEYSTORE_MASTER_KEY, DEMO_ADMIN_EMAIL, DEMO_ADMIN_PASSWORD,
# GEMINI_API_KEY, GEMINI_MODEL, GROQ_API_KEY, GROQ_MODEL.

uv venv --python 3.12 .venv
uv pip install --python .venv\Scripts\python.exe -r requirements-dev.txt
```

### 3. Database Migration & Seed
*(On Windows Wi-Fi hotspots that refuse `*.aws.neon.tech` DNS, switch DNS to `8.8.8.8` / `1.1.1.1` first.)*
```bash
cd backend
.venv\Scripts\python.exe -m alembic upgrade head
.venv\Scripts\python.exe -m scripts.seed_dev
```

### 4. Run Backend
```bash
cd backend
.venv\Scripts\python.exe run_dev.py
# API: http://127.0.0.1:8000 | OpenAPI: http://127.0.0.1:8000/docs
```

### 5. Run Frontend
```bash
cd frontend
cp .env.example .env.local
npm install
npm run dev
# Console: http://localhost:3000
```

---

## Testing & Linting

```bash
cd backend
.venv\Scripts\python.exe -m ruff check app tests scripts alembic
.venv\Scripts\python.exe -m pytest -v

cd ../frontend
npx tsc --noEmit
npm run build
```

---

## Attack Simulation Commands

Obtain a JWT token via `POST /api/auth/login`, then run:

```bash
curl -X POST http://127.0.0.1:8000/api/attacks/impersonation -H "Authorization: Bearer $TOKEN"
curl -X POST http://127.0.0.1:8000/api/attacks/fake-reviews -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" -d '{"fake_account_count":5}'
curl -X POST http://127.0.0.1:8000/api/attacks/bad-work -H "Authorization: Bearer $TOKEN"
```

---

## Vercel Deployment (Two Projects from One Monorepo)

1. **Backend Vercel Project:** Root Directory = `backend/`. Uses [backend/vercel.json](backend/vercel.json) + [backend/api/index.py](backend/api/index.py). Configure all variables from `backend/.env.example` in Vercel Project Environment Variables (set `CORS_ORIGINS` to your deployed frontend URL).
2. **Frontend Vercel Project:** Root Directory = `frontend/`. Set `NEXT_PUBLIC_API_URL` to your deployed backend Vercel URL.
3. Run `alembic upgrade head` and `python -m scripts.seed_dev` once against your production Neon database.

---

## Security Notice

Never commit `.env`, `.env.local`, `backend/.env`, `frontend/.env.local`, `.neon`, or files containing raw credentials. All secrets remain server-side.
