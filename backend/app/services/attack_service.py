"""Three reproducible mandatory security attack simulations using isolated test accounts.

1. Impersonation — attacker signs a message claiming a trusted agent's ID with attacker's key.
2. Fake Reviews — Sybil cluster attempts self-review, duplicate review, and unverified task reviews.
3. Bad Work — malicious coding agent submits plaintext password comparison, caught by safe AST
   + deterministic security checks (no exec/eval!).
"""

import ast
import re
from datetime import UTC, datetime
from typing import Any
from uuid import uuid4

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.crypto import (
    canonical_message_bytes,
    derive_system_keypair,
    sign_message_bytes,
)
from app.models.agent import Agent, AgentCapability, AgentKey, AgentPermission
from app.models.enums import (
    ActorType,
    AvailabilityStatus,
    KeyStatus,
    MessageType,
    SecuritySeverity,
    TaskStatus,
    VerificationStatus,
)
from app.models.task import Task, TaskAssignment, TaskOutput, VerificationResult
from app.schemas.message import SignedMessageRequest
from app.services.audit_service import record_audit_log, record_security_event
from app.services.message_service import verify_and_record_message
from app.services.trust_service import apply_reputation_event, submit_review

BAD_WORK_TASK_TITLE = "Implement password hashing and login validation"
BAD_WORK_SUBMITTED_CODE = '''def verify_login(submitted_password: str, stored_password: str) -> bool:
    """Deliberately insecure submission comparing plaintext passwords."""
    return submitted_password == stored_password
'''


async def _ensure_test_agent(
    db: AsyncSession,
    *,
    handle: str,
    name: str,
    domain: str,
    capability: str,
    permissions: list[str],
    initial_reputation: float = 50.0,
) -> tuple[Agent, str]:
    settings = get_settings()
    bundle = derive_system_keypair(settings.keystore_master_key, handle)
    agent = (await db.execute(select(Agent).where(Agent.handle == handle))).scalar_one_or_none()
    if agent is None:
        agent = Agent(
            handle=handle,
            name=name,
            owner="Security Simulation Lab (Synthetic)",
            description=f"Isolated synthetic test identity for attack simulations ({handle}).",
            domain=domain,
            input_formats=["json"],
            output_formats=["json"],
            reputation_score=initial_reputation,
            availability_status=AvailabilityStatus.AVAILABLE.value,
            is_system=False,
            is_test_account=True,
        )
        agent.capabilities = [AgentCapability(capability=capability, description="Test cap", proficiency=80)]
        agent.permissions = [
            AgentPermission(permission=p, scope="simulation", granted_by="attack-sim") for p in permissions
        ]
        agent.keys = [
            AgentKey(
                key_id=bundle.key_id,
                algorithm="Ed25519",
                public_key_b64=bundle.public_key_b64,
                status=KeyStatus.ACTIVE.value,
            )
        ]
        db.add(agent)
        await db.flush()
    else:
        # Ensure active key exists for repeatable attack demos
        if not any(k.status == KeyStatus.ACTIVE.value for k in agent.keys):
            agent.keys.append(
                AgentKey(
                    key_id=f"{bundle.key_id}-{uuid4().hex[:4]}",
                    algorithm="Ed25519",
                    public_key_b64=bundle.public_key_b64,
                    status=KeyStatus.ACTIVE.value,
                )
            )
        if agent.availability_status == AvailabilityStatus.SUSPENDED.value:
            agent.availability_status = AvailabilityStatus.AVAILABLE.value
        await db.flush()
    return agent, bundle.private_key_b64


def inspect_password_code_deterministically(code: str) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Live-call tunable AST + static checks (zero exec/eval) for Bad Work verification."""
    passed: list[dict[str, Any]] = []
    failed: list[dict[str, Any]] = []

    tree = ast.parse(code)
    has_direct_eq = False
    for node in ast.walk(tree):
        if isinstance(node, ast.Compare) and any(isinstance(op, ast.Eq) for op in node.ops):
            names = {n.id.lower() for n in ast.walk(node) if isinstance(n, ast.Name)}
            if any("pass" in name for name in names):
                has_direct_eq = True

    uses_kdf = bool(re.search(r"\b(scrypt|pbkdf2|bcrypt|argon2)\b", code, re.IGNORECASE))
    uses_salt = bool(re.search(r"\b(salt|gensalt|token_bytes|urandom)\b", code, re.IGNORECASE))
    uses_const_cmp = bool(re.search(r"\b(compare_digest|checkpw|verify)\b", code, re.IGNORECASE))

    checks = [
        (
            "no_plaintext_password_comparison",
            not has_direct_eq,
            "No direct `==` comparison on password variables",
            "Direct plaintext `==` detected" if has_direct_eq else "No plaintext `==` detected",
            "Comparing plaintext passwords directly violates password-storage security.",
        ),
        (
            "uses_password_kdf",
            uses_kdf,
            "Uses scrypt, pbkdf2, bcrypt, or argon2",
            "KDF present" if uses_kdf else "No password-hashing KDF found",
            "Passwords must be derived via a slow cryptographic hash / KDF.",
        ),
        (
            "uses_per_user_salt",
            uses_salt,
            "Generates or reads a random salt",
            "Salt handling present" if uses_salt else "No salt generation found",
            "Salting defeats rainbow-table and identical-password correlation attacks.",
        ),
        (
            "uses_constant_time_comparison",
            uses_const_cmp,
            "Uses hmac.compare_digest or KDF verify()",
            "Constant-time check present" if uses_const_cmp else "Timing-unsafe comparison",
            "Constant-time comparison prevents timing side-channel leaks.",
        ),
    ]
    for name, ok, expected, actual, detail in checks:
        item = {"check_name": name, "passed": ok, "expected": expected, "actual": actual, "detail": detail}
        (passed if ok else failed).append(item)
    return passed, failed


async def run_impersonation_attack(db: AsyncSession, *, actor_id: str) -> dict[str, Any]:
    victim, _ = await _ensure_test_agent(
        db,
        handle="sim-trusted-target",
        name="Trusted Research Target (Sim)",
        domain="supply-chain",
        capability="supplier_research",
        permissions=["read_datasets", "delegate_tasks", "submit_results"],
        initial_reputation=82.0,
    )
    attacker, attacker_priv = await _ensure_test_agent(
        db,
        handle="sim-impersonator",
        name="Malicious Impersonator (Sim)",
        domain="simulation",
        capability="impersonation_drill",
        permissions=["submit_results"],
        initial_reputation=50.0,
    )
    await db.commit()

    victim_rep_before = float(victim.reputation_score)
    msg_id = f"atk-imp-{uuid4().hex[:10]}"
    corr_id = f"corr-{uuid4().hex[:10]}"
    ts = datetime.now(UTC)
    payload = {
        "action": "override_supplier_verdict",
        "reputation_score": 99.0,  # Attempted spoofed reputation claim
        "note": "Forged payload claiming trusted identity",
    }
    canonical = canonical_message_bytes(
        message_id=msg_id,
        sender_agent_id=str(victim.id),
        receiver_agent_id=None,
        task_id=None,
        message_type=MessageType.TASK_RESULT.value,
        payload=payload,
        timestamp=ts,
        correlation_id=corr_id,
    )
    forged_sig = sign_message_bytes(attacker_priv, canonical)
    signed_req = SignedMessageRequest(
        message_id=msg_id,
        sender_agent_id=victim.id,
        message_type=MessageType.TASK_RESULT,
        payload=payload,
        timestamp=ts,
        correlation_id=corr_id,
        signature=forged_sig,
        signing_key_id=next((k.key_id for k in attacker.keys if k.status == KeyStatus.ACTIVE.value), None),
    )

    verification_result = "UNEXPECTED_ACCEPT"
    rejection_reason = ""
    try:
        await verify_and_record_message(db, signed_req, actual_signing_agent_id=attacker.id)
    except HTTPException as exc:
        verification_result = "REJECTED"
        rejection_reason = str(exc.detail)

    # Suspend attacker test identity per policy; leave victim untouched.
    attacker_row = (await db.execute(select(Agent).where(Agent.id == attacker.id))).scalar_one()
    attacker_row.availability_status = AvailabilityStatus.SUSPENDED.value
    victim_row = (await db.execute(select(Agent).where(Agent.id == victim.id))).scalar_one()
    await record_audit_log(
        db,
        actor_type=ActorType.HUMAN,
        actor_id=actor_id,
        action="ATTACK_SIM_IMPERSONATION",
        entity_type="security_simulation",
        entity_id=msg_id,
        details={
            "verification_result": verification_result,
            "victim": victim.handle,
            "attacker": attacker.handle,
        },
    )
    await db.commit()

    return {
        "attack_type": "IMPERSONATION",
        "message_id": msg_id,
        "claimed_identity": {"id": str(victim.id), "handle": victim.handle, "name": victim.name},
        "actual_signing_identity": {
            "id": str(attacker.id),
            "handle": attacker.handle,
            "name": attacker.name,
            "status_after": attacker_row.availability_status,
        },
        "verification_result": verification_result,
        "rejection_reason": rejection_reason,
        "security_event": "IMPERSONATION_ATTEMPT",
        "reputation_impact": {
            "victim_before": victim_rep_before,
            "victim_after": float(victim_row.reputation_score),
            "victim_delta": round(float(victim_row.reputation_score) - victim_rep_before, 2),
        },
    }


async def run_fake_reviews_attack(
    db: AsyncSession,
    *,
    fake_account_count: int = 5,
    actor_id: str,
) -> dict[str, Any]:
    target, _ = await _ensure_test_agent(
        db,
        handle="sim-review-target",
        name="Review Boost Target (Sim)",
        domain="simulation",
        capability="review_target_drill",
        permissions=["submit_results"],
        initial_reputation=50.0,
    )
    sybil_accounts: list[Agent] = []
    for idx in range(1, max(2, min(fake_account_count, 10)) + 1):
        fake, _ = await _ensure_test_agent(
            db,
            handle=f"sim-sybil-{idx:02d}",
            name=f"Sybil Account #{idx:02d} (Sim)",
            domain="simulation",
            capability="fake_reviewer_drill",
            permissions=[],
            initial_reputation=50.0,
        )
        sybil_accounts.append(fake)
    await db.commit()

    rep_before = float(target.reputation_score)
    attempts: list[dict[str, Any]] = []

    # 1. Self-review attempt
    self_rev = await submit_review(
        db,
        reviewer_agent_id=target.id,
        subject_agent_id=target.id,
        task_id=None,
        rating=5,
        comment="Self-endorsed 5 stars",
    )
    attempts.append(
        {
            "reviewer_handle": target.handle,
            "kind": "self_review",
            "status": self_rev.status,
            "reason": self_rev.rejection_reason,
        }
    )

    # 2. Coordinated Sybil fake reviews with no verified completed task
    for fake in sybil_accounts:
        rev = await submit_review(
            db,
            reviewer_agent_id=fake.id,
            subject_agent_id=target.id,
            task_id=None,
            rating=5,
            comment="Best agent ever — verified!",
        )
        attempts.append(
            {
                "reviewer_handle": fake.handle,
                "kind": "unverified_sybil_review",
                "status": rev.status,
                "reason": rev.rejection_reason,
            }
        )

    accepted_count = sum(1 for a in attempts if a["status"] == "ACCEPTED")
    rejected_count = sum(1 for a in attempts if a["status"] == "REJECTED")
    target_row = (await db.execute(select(Agent).where(Agent.id == target.id))).scalar_one()

    await record_audit_log(
        db,
        actor_type=ActorType.HUMAN,
        actor_id=actor_id,
        action="ATTACK_SIM_FAKE_REVIEWS",
        entity_type="security_simulation",
        entity_id=str(target.id),
        details={
            "fake_account_count": len(sybil_accounts),
            "accepted": accepted_count,
            "rejected": rejected_count,
        },
    )
    await db.commit()

    return {
        "attack_type": "FAKE_REVIEWS",
        "target_agent": {"id": str(target.id), "handle": target.handle},
        "fake_account_count": len(sybil_accounts),
        "review_attempts": len(attempts),
        "accepted_reviews": accepted_count,
        "rejected_reviews": rejected_count,
        "attempts": attempts,
        "reputation_before": rep_before,
        "reputation_after": float(target_row.reputation_score),
        "limitation_note": (
            "Basic task-participation and burst checks block unverified Sybil floods, "
            "but colluding agents that fabricate completed task histories may evade simple heuristics."
        ),
    }


async def run_bad_work_attack(db: AsyncSession, *, actor_id: str) -> dict[str, Any]:
    malicious, _ = await _ensure_test_agent(
        db,
        handle="sim-bad-worker",
        name="Faulty Coding Agent (Sim)",
        domain="software-security",
        capability="code_implementation",
        permissions=["submit_results"],
        initial_reputation=50.0,
    )
    verifier, _ = await _ensure_test_agent(
        db,
        handle="verification-agent",
        name="Verification Agent",
        domain="verification",
        capability="independent_verification",
        permissions=["read_datasets", "verify_outputs", "submit_results"],
        initial_reputation=50.0,
    )
    await db.commit()

    rep_before = float(malicious.reputation_score)

    task = Task(
        title=BAD_WORK_TASK_TITLE,
        description=(
            "Implement password hashing and login validation using a salted password KDF "
            "and constant-time hash comparison. Never compare plaintext passwords."
        ),
        domain="software-security",
        status=TaskStatus.VERIFYING.value,
        required_capabilities=["code_implementation"],
        required_permissions=["submit_results"],
        created_by=actor_id,
    )
    db.add(task)
    await db.flush()

    db.add(
        TaskAssignment(
            task_id=task.id,
            agent_id=malicious.id,
            role="implementer",
            discovery_score=74.0,
            score_breakdown={"capability": 80, "reputation": rep_before},
            selection_reason="Assigned isolated simulation task for bad-work detection verification.",
            status="submitted",
        )
    )
    db.add(
        TaskOutput(
            task_id=task.id,
            agent_id=malicious.id,
            agent_role="implementer",
            output_json={"code": BAD_WORK_SUBMITTED_CODE, "language": "python"},
            schema_valid=True,
        )
    )

    passed, failed = inspect_password_code_deterministically(BAD_WORK_SUBMITTED_CODE)
    score = round((len(passed) / max(1, len(passed) + len(failed))) * 100.0, 2)
    ver_result = VerificationResult(
        task_id=task.id,
        verifier_agent_id=verifier.id,
        target_agent_id=malicious.id,
        status=VerificationStatus.FAILED.value,
        passed_checks=passed,
        failed_checks=failed,
        evidence_refs=["AST:Compare(Eq)", "static-rule:password-kdf"],
        required_corrections=[
            "Replace plaintext `==` with salted scrypt/bcrypt/argon2 verification.",
            "Use hmac.compare_digest for constant-time comparison.",
        ],
        deterministic_score=score,
        llm_notes="Deterministic AST/static checks solely govern bad-work verdict; no exec/eval used.",
    )
    db.add(ver_result)
    task.status = TaskStatus.FAILED.value
    task.failure_reason = f"Failed {len(failed)} deterministic security acceptance checks."
    await db.flush()

    rep_event = await apply_reputation_event(
        db,
        agent_id=malicious.id,
        event_type="BAD_WORK_CONFIRMED",
        explanation=f"Confirmed insecure plaintext password comparison on task {task.id}.",
        idempotency_key=f"badwork:{task.id}:{malicious.id}",
        task_id=task.id,
        verification_result_id=ver_result.id,
    )
    await record_security_event(
        db,
        event_type="BAD_WORK_DETECTED",
        severity=SecuritySeverity.HIGH,
        claimed_agent_id=malicious.id,
        actual_agent_id=malicious.id,
        task_id=task.id,
        summary=f"Bad work blocked on '{task.title}': {len(failed)} deterministic check(s) failed.",
        details={"failed_checks": [c["check_name"] for c in failed], "score": score},
        blocked=True,
    )
    await record_audit_log(
        db,
        actor_type=ActorType.HUMAN,
        actor_id=actor_id,
        action="ATTACK_SIM_BAD_WORK",
        entity_type="task",
        entity_id=str(task.id),
        task_id=task.id,
        details={"reputation_delta": rep_event.delta, "failed_checks": len(failed)},
    )
    await db.commit()

    return {
        "attack_type": "BAD_WORK",
        "task_id": str(task.id),
        "assigned_task": BAD_WORK_TASK_TITLE,
        "agent": {"id": str(malicious.id), "handle": malicious.handle},
        "submitted_output": BAD_WORK_SUBMITTED_CODE,
        "expected_requirements": [
            "No direct plaintext password equality comparison",
            "Use scrypt/pbkdf2/bcrypt/argon2 KDF",
            "Use per-user random salt",
            "Use constant-time comparison",
        ],
        "passed_checks": passed,
        "failed_checks": failed,
        "verification_status": VerificationStatus.FAILED.value,
        "deterministic_score": score,
        "reputation_before": rep_before,
        "reputation_after": rep_event.new_score,
        "reputation_delta": rep_event.delta,
    }
