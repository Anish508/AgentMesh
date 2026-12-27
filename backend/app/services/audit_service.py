"""Audit and security event persistence helpers."""

from typing import Any
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from app.models.enums import ActorType, SecuritySeverity
from app.models.trust import AuditLog, SecurityEvent


async def record_audit_log(
    db: AsyncSession,
    *,
    actor_type: ActorType,
    action: str,
    entity_type: str,
    actor_id: str | None = None,
    entity_id: str | None = None,
    task_id: UUID | None = None,
    details: dict[str, Any] | None = None,
) -> AuditLog:
    entry = AuditLog(
        actor_type=actor_type.value,
        actor_id=actor_id,
        action=action,
        entity_type=entity_type,
        entity_id=entity_id,
        task_id=task_id,
        details=details or {},
    )
    db.add(entry)
    await db.flush()
    return entry


async def record_security_event(
    db: AsyncSession,
    *,
    event_type: str,
    severity: SecuritySeverity,
    summary: str,
    claimed_agent_id: UUID | None = None,
    actual_agent_id: UUID | None = None,
    task_id: UUID | None = None,
    details: dict[str, Any] | None = None,
    blocked: bool = True,
) -> SecurityEvent:
    event = SecurityEvent(
        event_type=event_type,
        severity=severity.value,
        claimed_agent_id=claimed_agent_id,
        actual_agent_id=actual_agent_id,
        task_id=task_id,
        summary=summary,
        details=details or {},
        blocked=blocked,
    )
    db.add(event)
    await db.flush()
    return event
