# Architecture — AgentMesh

AgentMesh is a **modular monolith** engineered for dual **Vercel** serverless deployment (Next.js frontend + FastAPI Python backend), backed by **Neon PostgreSQL**, **Neon Object Storage**, and **Redis** (`appuser` ACL).

## System Overview

```text
Next.js 15 Dashboard (Vercel)
        │  REST (JWT Bearer) + SSE (POST /api/tasks/{id}/run)
        ▼
FastAPI Modular Monolith (Vercel @vercel/python — backend/api/index.py)
  ├── Core Layer       (config, JSON logging, Ed25519/HKDF crypto, scrypt/JWT RBAC)
  ├── Registry & Auth  (agent profiles, capabilities, permissions, public keys)
  ├── Discovery Engine (deterministic scoring + hard eligibility filter + Redis cache)
  ├── LangGraph Engine (PENDING → DISCOVERING → ASSIGNED → IN_PROGRESS → VERIFYING → COMPLETED/FAILED)
  │     ├── Research Agent      ──► LLMRouter ──► Gemini (gemini-3.5-flash-lite)
  │     ├── Risk Analysis Agent ──► Deterministic SKU math + Gemini
  │     └── Verification Agent  ──► Deterministic checks + Groq (openai/gpt-oss-20b)
  ├── Message Layer    (canonical Ed25519 signing/verification + idempotency + claim stripping)
  ├── Trust Engine     (idempotent reputation ledger + peer review validation)
  ├── Attack Lab       (Impersonation, Fake Reviews, Bad Work AST analyzer)
  └── Control & Audit  (emergency stop, cancel, suspend, key/perm revoke, audit logs)
        │                        │                        │
        ▼                        ▼                        ▼
Neon PostgreSQL          Neon Object Storage        Redis 8 (appuser)
(16 normalized tables,   (uploads private bucket,   (cache:agentmesh:*,
 NullPool + psycopg3,     path-style S3v4,           app:agentmesh:*,
 PgBouncer safe)          datasets/reports/exports)  no Pub/Sub)
```

## Key Serverless Design Choices

1. **Stateless Ed25519 Keystore:** Because Vercel serverless containers are ephemeral and read-only, built-in and simulation agents derive deterministic Ed25519 seeds via **HKDF-SHA256** from `KEYSTORE_MASTER_KEY`. External agents receive a random private key once on registration; only public keys are stored in `agent_keys`.
2. **SSE-Driven LangGraph Execution:** Instead of relying on fire-and-forget `BackgroundTasks` (which can freeze after response close on serverless), `POST /api/tasks/{id}/run` executes the compiled LangGraph `StateGraph` inside an active `text/event-stream` response, persisting every transition, signed message, output, verification record, and ledger delta as each node completes.
3. **Database Pooling:** SQLAlchemy async uses `poolclass=NullPool` and `prepare_threshold=None` with Neon's pooled PgBouncer endpoint (`DATABASE_URL`). Alembic uses `DATABASE_URL_UNPOOLED`.
4. **Redis ACL Compatibility:** Verified server ACL on `appuser` allows `+@read +@write -@admin -@dangerous -@connection +select +ping` on `~cache:* ~app:*` (no Pub/Sub). Redis is used exclusively for TTL caching (LLM classification/discovery/stats), `SET NX` idempotency, fixed-window rate limits, and emergency-stop mirroring — with PostgreSQL always authoritative and graceful degradation if Redis is unreachable.
