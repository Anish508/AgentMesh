"""Human control operations: emergency stop, resume, task cancellation, permission revoke."""

from uuid import UUID

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.base import utc_now
from app.models.agent import Agent, AgentPermission
from app.models.enums import ActorType, SecuritySeverity, TaskStatus
from app.models.system import NetworkState
from app.models.task import Task
from app.services.agent_service import invalidate_agent_cache
from app.services.audit_service import record_audit_log, record_security_event
from app.services.redis_service import get_redis_service

ACTIVE_TASK_STATUSES = (
    TaskStatus.PENDING.value,
    TaskStatus.DISCOVERING.value,
    TaskStatus.ASSIGNED.value,
    TaskStatus.IN_PROGRESS.value,
    TaskStatus.VERIFYING.value,
)


async def get_network_state(db: AsyncSession) -> NetworkState:
    state = (
        await db.execute(select(NetworkState).where(NetworkState.id == "singleton"))
    ).scalar_one_or_none()
    if state is None:
        state = NetworkState(id="singleton", emergency_stop=False, updated_by="system")
        db.add(state)
        await db.commit()
        await db.refresh(state)
    return state


async def is_emergency_stop_active(db: AsyncSession) -> bool:
    cached = await get_redis_service().get_emergency_stop()
    if cached is not None:
        return cached
    state = await get_network_state(db)
    await get_redis_service().set_emergency_stop(state.emergency_stop)
    return state.emergency_stop


async def trigger_emergency_stop(db: AsyncSession, *, reason: str, actor_id: str) -> dict:
    state = await get_network_state(db)
    state.emergency_stop = True
    state.emergency_reason = reason
    state.updated_by = actor_id
    state.updated_at = utc_now()

    active_tasks = list(
        (await db.execute(select(Task).where(Task.status.in_(ACTIVE_TASK_STATUSES)))).scalars().all()
    )
    cancelled_ids: list[str] = []
    for task in active_tasks:
        task.status = TaskStatus.CANCELLED.value
        task.failure_reason = f"Halted by global emergency stop: {reason}"
        task.updated_at = utc_now()
        task.completed_at = utc_now()
        cancelled_ids.append(str(task.id))

    await record_security_event(
        db,
        event_type="EMERGENCY_STOP_TRIGGERED",
        severity=SecuritySeverity.CRITICAL,
        summary=f"Global emergency stop activated by {actor_id}: {reason}",
        details={"cancelled_task_ids": cancelled_ids},
        blocked=True,
    )
    await record_audit_log(
        db,
        actor_type=ActorType.HUMAN,
        actor_id=actor_id,
        action="EMERGENCY_STOP_ACTIVATED",
        entity_type="network",
        entity_id="singleton",
        details={"reason": reason, "cancelled_tasks": len(cancelled_ids)},
    )
    await db.commit()
    await get_redis_service().set_emergency_stop(True)
    await invalidate_agent_cache()
    return {
        "emergency_stop": True,
        "reason": reason,
        "updated_by": actor_id,
        "cancelled_task_ids": cancelled_ids,
    }


async def resume_network(db: AsyncSession, *, actor_id: str) -> dict:
    state = await get_network_state(db)
    state.emergency_stop = False
    state.emergency_reason = None
    state.updated_by = actor_id
    state.updated_at = utc_now()

    await record_audit_log(
        db,
        actor_type=ActorType.HUMAN,
        actor_id=actor_id,
        action="EMERGENCY_STOP_CLEARED",
        entity_type="network",
        entity_id="singleton",
        details={"resumed_by": actor_id},
    )
    await db.commit()
    await get_redis_service().set_emergency_stop(False)
    await invalidate_agent_cache()
    return {"emergency_stop": False, "updated_by": actor_id}


async def cancel_task(db: AsyncSession, task_id: UUID, *, reason: str, actor_id: str) -> Task:
    task = (await db.execute(select(Task).where(Task.id == task_id))).scalar_one_or_none()
    if task is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Task not found.")
    if task.status in (TaskStatus.COMPLETED.value, TaskStatus.FAILED.value, TaskStatus.CANCELLED.value):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Cannot cancel task in terminal status '{task.status}'.",
        )
    task.status = TaskStatus.CANCELLED.value
    task.failure_reason = f"Cancelled by {actor_id}: {reason}"
    task.updated_at = utc_now()
    task.completed_at = utc_now()
    await record_audit_log(
        db,
        actor_type=ActorType.HUMAN,
        actor_id=actor_id,
        action="TASK_CANCELLED",
        entity_type="task",
        entity_id=str(task.id),
        task_id=task.id,
        details={"reason": reason},
    )
    await db.commit()
    await db.refresh(task)
    await invalidate_agent_cache()
    return task


async def revoke_permission(
    db: AsyncSession,
    agent_id: UUID,
    permission: str,
    *,
    actor_id: str,
) -> Agent:
    agent = (await db.execute(select(Agent).where(Agent.id == agent_id))).scalar_one_or_none()
    if agent is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Agent not found.")
    perm_norm = permission.strip().lower()
    perm_row = (
        await db.execute(
            select(AgentPermission).where(
                AgentPermission.agent_id == agent_id,
                AgentPermission.permission == perm_norm,
            )
        )
    ).scalar_one_or_none()
    if perm_row is None or perm_row.revoked_at is not None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Active permission '{perm_norm}' not found on agent.",
        )
    perm_row.revoked_at = utc_now()
    await record_audit_log(
        db,
        actor_type=ActorType.HUMAN,
        actor_id=actor_id,
        action="PERMISSION_REVOKED",
        entity_type="agent_permission",
        entity_id=str(agent_id),
        details={"handle": agent.handle, "permission": perm_norm},
    )
    await db.commit()
    await db.refresh(agent)
    await invalidate_agent_cache()
    return agent
