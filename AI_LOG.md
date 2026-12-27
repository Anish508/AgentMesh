# AI Development Log — AgentMesh

Truthful record of AI tools used, real issues discovered during verification, and fixes applied.

## Tools Used
* **Google Antigravity** (coding agent): architecture interview (`/grill-me`), Neon & Redis setup, FastAPI/LangGraph backend implementation, Next.js 15 dark dashboard implementation, automated test authoring, and documentation.
* **Runtime LLMs integrated into AgentMesh:**
  * **Gemini API** (`gemini-3.5-flash-lite`) — research synthesis & risk analysis.
  * **Groq API** (`openai/gpt-oss-20b`) — task classification, capability extraction, verification assistance.

## Real Mistakes & Issues Caught and Fixed
1. **PowerShell 5.1 `>>` encoding:** Using `echo "..." >> README.md` in Windows PowerShell 5.1 writes UTF-16 LE with BOM; wrote `README.md` directly as clean UTF-8 instead.
2. **Redis `appuser` ACL lacked Pub/Sub:** Live `ACL GETUSER appuser` inspection on Redis `8.10.1` showed `-@all +@read +@write -@admin -@dangerous -@connection +select +ping` on `~cache:* ~app:*` (no Pub/Sub) and `KEYS` disabled. Switched to `SCAN` for inspection and avoided `PUBLISH`/`SUBSCRIBE` entirely in `redis_service.py`.
3. **Vercel Python serverless backend constraint:** Initial plan used `backend/.keys/` on disk and `BackgroundTasks`. Adapted to stateless HKDF-SHA256 Ed25519 key derivation from `KEYSTORE_MASTER_KEY`, `NullPool` + `prepare_threshold=None` for Neon PgBouncer, and SSE-driven LangGraph execution (`POST /api/tasks/{id}/run`).
4. **Neon Object Storage path-style requirement:** Reading the `neon-object-storage` skill revealed Neon requires `addressing_style: "path"` with SigV4 (`s3={"addressing_style": "path"}` in `boto3` `Config`).
5. **Local Wi-Fi hotspot DNS refusal:** Active Wi-Fi DNS (`10.150.235.230`) returned `DNS operation refused` for `*.c-6.ap-southeast-1.aws.neon.tech` while `8.8.8.8` resolved both Postgres and Object Storage cleanly. Documented clearly without altering OS network settings; used offline SQLite Alembic + pytest verification locally and left live Neon migration command ready for after DNS switch.
6. **`alembic.ini` missing `qualname`:** First migration round-trip threw `KeyError: 'qualname'` in Python `logging.config.fileConfig`; fixed `alembic.ini` and verified `upgrade head -> downgrade base -> upgrade head`.
7. **Duplicate review `IntegrityError`:** Caught by `test_three_agent_langgraph_collaboration_and_reputation_idempotency` — rejecting a duplicate review previously attempted to `INSERT` a second row colliding with `uq_review_once_per_task`. Fixed `trust_service.py` to record the `FAKE_REVIEW_REJECTED` security event and return the rejected review response without colliding with the accepted row.
8. **Groq `openai/gpt-oss-20b` reasoning token budget:** Live smoke test failed with HTTP `400 json_validate_failed` at `max_tokens=150` because reasoning tokens exhausted the budget; increased budget to `1024`, after which live Groq (`1129 ms`) and Redis cache hit (`0 ms`) both succeeded.
9. **Gemini model deprecation (`gemini-2.5-flash`):** Live smoke test returned HTTP `404` ("no longer available to new users"). Tested live available models and switched to `gemini-3.5-flash-lite` (HTTP `200`, `1272 ms`, clean JSON).
