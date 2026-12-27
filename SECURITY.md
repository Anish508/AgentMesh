# Security Model — AgentMesh

## Threat Controls Implemented

### 1. Cryptographic Agent Identity (Ed25519)
* Every agent has a unique UUID + handle + registered Ed25519 public key in `agent_keys` (with `key_id` SHA-256 fingerprint).
* Messages are serialized via canonical sorted compact UTF-8 JSON (`canonical_message_bytes`) before signing/verifying so whitespace/key-ordering malleability cannot bypass checks.
* Private keys are **never** stored in PostgreSQL or returned to frontend dashboards. External keys are returned exactly once at registration; built-in/simulation keys derive statelessly from `KEYSTORE_MASTER_KEY` via HKDF-SHA256.
* Incoming payloads have untrusted `reputation_score` / `claimed_reputation` / `trust_score` fields stripped server-side.
* Key revocation (`POST /api/agents/{id}/keys/revoke`) and suspension (`POST /api/agents/{id}/suspend`) immediately block message acceptance and discovery eligibility.

### 2. Three Mandatory Adversarial Defenses
| Attack | Mechanism | Enforcement | Reputation Effect |
| --- | --- | --- | --- |
| **Impersonation** | Attacker claims trusted agent's `sender_agent_id` while signing with attacker's key | `verify_and_record_message` verifies against legitimate public key → HTTP `401`, `IMPERSONATION_ATTEMPT` security event, attacker suspended | Victim unchanged (`0.0`) |
| **Fake Reviews** | Self-review + 5 Sybil test accounts submit unverified 5-star ratings | `submit_review` blocks self-reviews, duplicate `(task, reviewer, subject)` pairs, reviews lacking verified completed task collaboration, and test-cluster bursts | Target unchanged (`50.0 → 50.0`) |
| **Bad Work** | Malicious coding agent submits plaintext password equality (`submitted == stored`) | Safe Python AST + static rule verifier (`inspect_password_code_deterministically`, **zero `exec`/`eval`**) fails 4 security checks → task marked `FAILED` | `-10.0` (`50.0 → 40.0`) |

### 3. Dashboard Authentication & RBAC
* Stdlib memory-hard `scrypt` password hashing + constant-time `hmac.compare_digest`.
* HS256 JWT tokens (`PyJWT`) with `admin`, `operator`, and `viewer` role gates.
* Global emergency stop enforced server-side (`HTTP 423 Locked` on new task creation + halts active nodes and cancels pending/running tasks).

### 4. Known Limitations (Honest Disclosure)
* **Sybil / Collusion:** Basic task-participation checks and burst heuristics block unverified Sybil floods, but colluding agents that fabricate full completed task histories may evade simple heuristics without identity proofing or stake/web-of-trust mechanisms.
* **LLM Prompt Injection:** LLM outputs are schema-validated and never allowed to alter permissions, signatures, or reputation directly; deterministic verification governs verdicts.
* **Credential Rotation:** Ensure development credentials shared outside `.env` files are rotated prior to public production use.
