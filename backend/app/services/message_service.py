"""Authenticated message verification, permission enforcement, and audit persistence."""

from uuid import UUID

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.crypto import canonical_message_bytes, verify_message_signature
from app.models.agent import Agent
from app.models.enums import (
    ActorType,
    AvailabilityStatus,
    KeyStatus,
    MessageType,
    SecuritySeverity,
)
from app.models.task import AgentMessage
from app.schemas.message import SignedMessageRequest
from app.services.audit_service import record_audit_log, record_security_event
from app.services.redis_service import get_redis_service

REQUIRED_MESSAGE_PERMISSIONS: dict[MessageType, str | None] = {
    MessageType.TASK_REQUEST: "delegate_tasks",
    MessageType.TASK_ACCEPTED: None,
    MessageType.TASK_REJECTED: None,
    MessageType.TASK_UPDATE: None,
    MessageType.TASK_RESULT: "submit_results",
    MessageType.VERIFICATION_REQUEST: "request_verification",
    MessageType.VERIFICATION_RESULT: "verify_outputs",
    MessageType.ERROR: None,
    MessageType.TASK_CANCELLED: None,
}


def _strip_untrusted_claims(payload: dict) -> tuple[dict, bool]:
    """Never accept a sender-claimed reputation score from an incoming message."""
    sanitized = dict(payload)
    stripped = False
    for untrusted_field in ("reputation_score", "claimed_reputation", "trust_score"):
        if untrusted_field in sanitized:
            sanitized.pop(untrusted_field, None)
            stripped = True
    return sanitized, stripped


async def verify_and_record_message(
    db: AsyncSession,
    msg: SignedMessageRequest,
    *,
    actual_signing_agent_id: UUID | None = None,
) -> AgentMessage:
    """Verify Ed25519 signature, sender status, permissions, and idempotency.

    Raises HTTP 401/403/409 on rejection while persisting security & audit records.
    """
    # 1. Duplicate message / idempotency protection (Redis fast-path + DB authoritative)
    redis = get_redis_service()
    idem_token = msg.idempotency_key or msg.message_id
    claimed = await redis.claim_idempotency("msg", idem_token, ttl_seconds=3600)
    if claimed is False:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Duplicate message or idempotency key '{idem_token}'.",
        )

    dup_stmt = select(AgentMessage.id).where(AgentMessage.message_id == msg.message_id)
    if (await db.execute(dup_stmt)).scalar_one_or_none() is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Message ID '{msg.message_id}' was already processed.",
        )
    if msg.idempotency_key:
        idem_stmt = select(AgentMessage.id).where(AgentMessage.idempotency_key == msg.idempotency_key)
        if (await db.execute(idem_stmt)).scalar_one_or_none() is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Idempotency key '{msg.idempotency_key}' was already used.",
            )

    # 2. Look up claimed sender identity
    result = await db.execute(select(Agent).where(Agent.id == msg.sender_agent_id))
    sender = result.scalar_one_or_none()
    if sender is None:
        await record_security_event(
            db,
            event_type="UNKNOWN_SENDER_IDENTITY",
            severity=SecuritySeverity.HIGH,
            actual_agent_id=actual_signing_agent_id,
            task_id=msg.task_id,
            summary=(
                f"Rejected message {msg.message_id}: claimed sender {msg.sender_agent_id} does not exist."
            ),
            details={"message_id": msg.message_id, "claimed_sender_id": str(msg.sender_agent_id)},
            blocked=True,
        )
        await db.commit()
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Claimed sender agent identity is not registered.",
        )

    # 3. Verify canonical Ed25519 signature against stored ACTIVE public key(s)
    # Note: verify against the EXACT payload received (before stripping claims).
    canonical_bytes = canonical_message_bytes(
        message_id=msg.message_id,
        sender_agent_id=str(msg.sender_agent_id),
        receiver_agent_id=str(msg.receiver_agent_id) if msg.receiver_agent_id else None,
        task_id=str(msg.task_id) if msg.task_id else None,
        message_type=msg.message_type.value,
        payload=msg.payload,
        timestamp=msg.timestamp,
        correlation_id=msg.correlation_id,
    )
    active_keys = [k for k in sender.keys if k.status == KeyStatus.ACTIVE.value]
    matched_key = None
    for key in active_keys:
        if verify_message_signature(key.public_key_b64, canonical_bytes, msg.signature):
            matched_key = key
            break

    sanitized_payload, stripped_reputation_claim = _strip_untrusted_claims(msg.payload)

    def _build_record(verified: bool, reason: str | None, key_id: str | None) -> AgentMessage:
        return AgentMessage(
            message_id=msg.message_id,
            sender_agent_id=sender.id,
            receiver_agent_id=msg.receiver_agent_id,
            task_id=msg.task_id,
            message_type=msg.message_type.value,
            payload=sanitized_payload,
            timestamp=msg.timestamp,
            correlation_id=msg.correlation_id,
            idempotency_key=msg.idempotency_key,
            signature=msg.signature,
            signing_key_id=key_id,
            signature_verified=verified,
            rejected_reason=reason,
        )

    if not active_keys:
        reason = "Sender has no active signing key (identity key revoked)."
        db.add(_build_record(False, reason, msg.signing_key_id))
        await record_security_event(
            db,
            event_type="REVOKED_KEY_USED",
            severity=SecuritySeverity.CRITICAL,
            claimed_agent_id=sender.id,
            actual_agent_id=actual_signing_agent_id,
            task_id=msg.task_id,
            summary=f"Rejected message {msg.message_id} from '{sender.handle}': {reason}",
            details={"message_id": msg.message_id, "message_type": msg.message_type.value},
            blocked=True,
        )
        await record_audit_log(
            db,
            actor_type=ActorType.AGENT,
            actor_id=str(sender.id),
            action="MESSAGE_REJECTED",
            entity_type="agent_message",
            entity_id=msg.message_id,
            task_id=msg.task_id,
            details={"reason": reason},
        )
        await db.commit()
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail=reason)

    if matched_key is None:
        reason = "Ed25519 signature verification failed against registered public key."
        db.add(_build_record(False, reason, msg.signing_key_id))
        await record_security_event(
            db,
            event_type="IMPERSONATION_ATTEMPT",
            severity=SecuritySeverity.CRITICAL,
            claimed_agent_id=sender.id,
            actual_agent_id=actual_signing_agent_id,
            task_id=msg.task_id,
            summary=f"Forged signature claiming sender '{sender.handle}' ({sender.id}).",
            details={
                "message_id": msg.message_id,
                "claimed_sender_handle": sender.handle,
                "message_type": msg.message_type.value,
                "rejection_reason": reason,
                "reputation_claim_stripped": stripped_reputation_claim,
            },
            blocked=True,
        )
        await record_audit_log(
            db,
            actor_type=ActorType.AGENT,
            actor_id=str(sender.id),
            action="AUTH_FAILURE_SIGNATURE",
            entity_type="agent_message",
            entity_id=msg.message_id,
            task_id=msg.task_id,
            details={"reason": reason, "claimed_handle": sender.handle},
        )
        await db.commit()
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail=reason)

    # 4. Enforce sender suspension status
    if sender.availability_status == AvailabilityStatus.SUSPENDED.value:
        reason = "Sender agent is suspended."
        db.add(_build_record(True, reason, matched_key.key_id))
        await record_security_event(
            db,
            event_type="SUSPENDED_AGENT_MESSAGE",
            severity=SecuritySeverity.HIGH,
            claimed_agent_id=sender.id,
            actual_agent_id=sender.id,
            task_id=msg.task_id,
            summary=f"Blocked signed message from suspended agent '{sender.handle}'.",
            details={"message_id": msg.message_id, "message_type": msg.message_type.value},
            blocked=True,
        )
        await db.commit()
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=reason)

    # 5. Enforce message-type permission check
    required_perm = REQUIRED_MESSAGE_PERMISSIONS.get(msg.message_type)
    if required_perm:
        active_perms = {p.permission for p in sender.permissions if p.revoked_at is None}
        if required_perm not in active_perms:
            reason = f"Sender lacks required permission '{required_perm}' for {msg.message_type.value}."
            db.add(_build_record(True, reason, matched_key.key_id))
            await record_security_event(
                db,
                event_type="PERMISSION_DENIED",
                severity=SecuritySeverity.MEDIUM,
                claimed_agent_id=sender.id,
                actual_agent_id=sender.id,
                task_id=msg.task_id,
                summary=reason,
                details={"message_id": msg.message_id, "required_permission": required_perm},
                blocked=True,
            )
            await db.commit()
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=reason)

    # 6. Persist verified message + audit entry
    record = _build_record(True, None, matched_key.key_id)
    db.add(record)
    await db.flush()
    await record_audit_log(
        db,
        actor_type=ActorType.AGENT,
        actor_id=str(sender.id),
        action="MESSAGE_ACCEPTED",
        entity_type="agent_message",
        entity_id=msg.message_id,
        task_id=msg.task_id,
        details={
            "sender_handle": sender.handle,
            "message_type": msg.message_type.value,
            "key_id": matched_key.key_id,
            "reputation_claim_stripped": stripped_reputation_claim,
        },
    )
    await db.commit()
    await db.refresh(record)
    return record
