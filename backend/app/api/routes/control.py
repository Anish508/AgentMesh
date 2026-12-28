"""Human controls, security incidents, audit logs, stats, and Object Storage export routes."""

from datetime import UTC, datetime

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import get_current_user, require_roles
from app.db.session import get_db
from app.models.agent import Agent
from app.models.enums import AvailabilityStatus, TaskStatus, UserRole
from app.models.system import User
from app.models.task import Task
from app.models.trust import AuditLog, SecurityEvent
from app.services.control_service import get_network_state, resume_network, trigger_emergency_stop
from app.services.redis_service import get_redis_service
from app.services.storage_service import get_storage_service

router = APIRouter(prefix="/api", tags=["Control & Audit"])


class EmergencyStopRequest(BaseModel):
    reason: str = Field(
        default="Manual global emergency stop initiated by operator",
        min_length=3,
        max_length=500,
    )


@router.get("/network/state")
async def network_state_endpoint(
    db: AsyncSession = Depends(get_db),
    _current_user: User = Depends(get_current_user),
) -> dict:
    redis = get_redis_service()
    ckey = redis.cache_key("control", "network_state")
    cached = await redis.get_json(ckey)
    if isinstance(cached, dict) and "emergency_stop" in cached:
        return cached
    state = await get_network_state(db)
    payload = {
        "emergency_stop": state.emergency_stop,
        "emergency_reason": state.emergency_reason,
        "updated_by": state.updated_by,
        "updated_at": state.updated_at.isoformat() if state.updated_at else None,
    }
    await redis.set_json(ckey, payload, ttl_seconds=30)
    return payload


@router.post("/network/emergency-stop")
async def emergency_stop_endpoint(
    payload: EmergencyStopRequest = EmergencyStopRequest(),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(UserRole.ADMIN, UserRole.OPERATOR)),
) -> dict:
    return await trigger_emergency_stop(db, reason=payload.reason, actor_id=current_user.email)


@router.post("/network/resume")
async def resume_network_endpoint(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(UserRole.ADMIN)),
) -> dict:
    return await resume_network(db, actor_id=current_user.email)


@router.get("/network/stats")
async def network_stats_endpoint(
    db: AsyncSession = Depends(get_db),
    _current_user: User = Depends(get_current_user),
) -> dict:
    redis = get_redis_service()
    ckey = redis.cache_key("stats", "overview")
    cached = await redis.get_json(ckey)
    if isinstance(cached, dict):
        return {**cached, "cache_hit": True}

    # Scalar-only projection skips selectin eager-loads on capabilities/permissions/keys
    agent_rows = (
        await db.execute(
            select(
                Agent.handle,
                Agent.name,
                Agent.reputation_score,
                Agent.availability_status,
                Agent.is_test_account,
            )
        )
    ).all()
    total_agents = len(agent_rows)
    non_test = [a for a in agent_rows if not a.is_test_account]
    active_agents = sum(1 for a in agent_rows if a.availability_status == AvailabilityStatus.AVAILABLE.value)
    avg_rep = (
        round(
            sum(float(a.reputation_score) for a in (non_test or agent_rows))
            / max(1, len(non_test or agent_rows)),
            2,
        )
        if agent_rows
        else 0.0
    )

    # SQL GROUP BY avoids fetching full Task JSON payloads just to count statuses
    status_counts = dict(
        (
            await db.execute(select(Task.status, func.count(Task.id)).group_by(Task.status))
        ).all()
    )
    running_statuses = (
        TaskStatus.PENDING.value,
        TaskStatus.DISCOVERING.value,
        TaskStatus.ASSIGNED.value,
        TaskStatus.IN_PROGRESS.value,
        TaskStatus.VERIFYING.value,
    )
    running_tasks = sum(int(status_counts.get(s, 0)) for s in running_statuses)
    completed_tasks = int(status_counts.get(TaskStatus.COMPLETED.value, 0))
    failed_tasks = int(status_counts.get(TaskStatus.FAILED.value, 0))
    cancelled_tasks = int(status_counts.get(TaskStatus.CANCELLED.value, 0))

    incident_count = int((await db.execute(select(func.count(SecurityEvent.id)))).scalar_one() or 0)
    state = await get_network_state(db)

    payload = {
        "total_agents": total_agents,
        "active_agents": active_agents,
        "suspended_agents": sum(
            1 for a in agent_rows if a.availability_status == AvailabilityStatus.SUSPENDED.value
        ),
        "running_tasks": running_tasks,
        "completed_tasks": completed_tasks,
        "failed_tasks": failed_tasks,
        "cancelled_tasks": cancelled_tasks,
        "average_reputation": avg_rep,
        "security_incidents": incident_count,
        "emergency_stop": state.emergency_stop,
        "agent_reputation_breakdown": [
            {
                "handle": a.handle,
                "name": a.name,
                "reputation_score": float(a.reputation_score),
                "status": a.availability_status,
                "is_test_account": a.is_test_account,
            }
            for a in sorted(agent_rows, key=lambda x: float(x.reputation_score), reverse=True)
        ],
        "cache_hit": False,
    }
    await redis.set_json(ckey, payload, ttl_seconds=30)
    return payload


@router.get("/security/events")
async def security_events_endpoint(
    event_type: str | None = Query(default=None),
    limit: int = Query(default=100, ge=1, le=300),
    db: AsyncSession = Depends(get_db),
    _current_user: User = Depends(get_current_user),
) -> list[dict]:
    stmt = select(SecurityEvent).order_by(SecurityEvent.created_at.desc()).limit(limit)
    if event_type:
        stmt = stmt.where(SecurityEvent.event_type == event_type)
    rows = (await db.execute(stmt)).scalars().all()
    return [
        {
            "id": str(r.id),
            "event_type": r.event_type,
            "severity": r.severity,
            "claimed_agent_id": str(r.claimed_agent_id) if r.claimed_agent_id else None,
            "actual_agent_id": str(r.actual_agent_id) if r.actual_agent_id else None,
            "task_id": str(r.task_id) if r.task_id else None,
            "summary": r.summary,
            "details": r.details,
            "blocked": r.blocked,
            "created_at": r.created_at,
        }
        for r in rows
    ]


@router.get("/audit-logs")
async def audit_logs_endpoint(
    action: str | None = Query(default=None),
    actor_type: str | None = Query(default=None),
    limit: int = Query(default=100, ge=1, le=500),
    db: AsyncSession = Depends(get_db),
    _current_user: User = Depends(get_current_user),
) -> list[dict]:
    stmt = select(AuditLog).order_by(AuditLog.created_at.desc()).limit(limit)
    if action:
        stmt = stmt.where(AuditLog.action == action)
    if actor_type:
        stmt = stmt.where(AuditLog.actor_type == actor_type)
    rows = (await db.execute(stmt)).scalars().all()
    return [
        {
            "id": str(r.id),
            "actor_type": r.actor_type,
            "actor_id": r.actor_id,
            "action": r.action,
            "entity_type": r.entity_type,
            "entity_id": r.entity_id,
            "task_id": str(r.task_id) if r.task_id else None,
            "details": r.details,
            "created_at": r.created_at,
        }
        for r in rows
    ]


@router.post("/audit-logs/export")
async def export_audit_logs_endpoint(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(UserRole.ADMIN)),
) -> dict:
    rows = (
        (await db.execute(select(AuditLog).order_by(AuditLog.created_at.desc()).limit(500))).scalars().all()
    )
    snapshot = {
        "exported_at": datetime.now(UTC).isoformat(),
        "exported_by": current_user.email,
        "count": len(rows),
        "logs": [
            {
                "id": str(r.id),
                "actor_type": r.actor_type,
                "actor_id": r.actor_id,
                "action": r.action,
                "entity_type": r.entity_type,
                "entity_id": r.entity_id,
                "details": r.details,
                "created_at": r.created_at.isoformat(),
            }
            for r in rows
        ],
    }
    key = f"exports/audit-{datetime.now(UTC).strftime('%Y%m%dT%H%M%SZ')}.json"
    storage_result = None
    storage_error = None
    try:
        storage_result = await get_storage_service().put_json(key, snapshot)
    except Exception as exc:  # noqa: BLE001
        storage_error = f"{type(exc).__name__}: {exc}"
    return {
        "storage": storage_result,
        "storage_error": storage_error,
        "snapshot": snapshot,
    }
