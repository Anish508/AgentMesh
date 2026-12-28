"""Agent registration, identity lookup, key revocation, and suspension logic."""

from uuid import UUID, uuid4

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.crypto import generate_ed25519_keypair
from app.db.base import utc_now
from app.models.agent import Agent, AgentCapability, AgentKey, AgentPermission
from app.models.enums import ActorType, AvailabilityStatus, KeyStatus, SecuritySeverity
from app.schemas.agent import AgentRegisterRequest, AgentResponse
from app.services.audit_service import record_audit_log, record_security_event
from app.services.redis_service import get_redis_service


def serialize_agent(agent: Agent) -> AgentResponse:
    active_key = next((k for k in agent.keys if k.status == KeyStatus.ACTIVE.value), None)
    return AgentResponse(
        id=agent.id,
        handle=agent.handle,
        name=agent.name,
        owner=agent.owner,
        description=agent.description,
        domain=agent.domain,
        input_formats=list(agent.input_formats or []),
        output_formats=list(agent.output_formats or []),
        reputation_score=float(agent.reputation_score),
        availability_status=agent.availability_status,
        is_system=agent.is_system,
        is_test_account=agent.is_test_account,
        public_key=active_key.public_key_b64 if active_key else None,
        active_key_id=active_key.key_id if active_key else None,
        capabilities=agent.capabilities,
        permissions=agent.permissions,
        keys=agent.keys,
        created_at=agent.created_at,
        updated_at=agent.updated_at,
    )


async def invalidate_agent_cache() -> None:
    redis = get_redis_service()
    await redis.delete(
        redis.cache_key("stats", "overview"),
        redis.cache_key("control", "network_state"),
    )
    # Version-bump discovery keys using plain SET (ACL-safe without KEYS/SCAN)
    await redis.set_json(redis.cache_key("discovery", "ver"), uuid4().hex[:8], ttl_seconds=86400)


async def register_agent(
    db: AsyncSession,
    payload: AgentRegisterRequest,
    *,
    actor_id: str | None = None,
) -> tuple[Agent, str]:
    """Register a new agent with a fresh Ed25519 keypair.

    Returns ``(agent, private_key_b64)``. Only the public key is persisted.
    """
    existing = await db.execute(select(Agent.id).where(Agent.handle == payload.handle))
    if existing.scalar_one_or_none() is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Agent handle '{payload.handle}' is already registered.",
        )

    bundle = generate_ed25519_keypair()
    agent = Agent(
        handle=payload.handle,
        name=payload.name,
        owner=payload.owner,
        description=payload.description,
        domain=payload.domain.strip().lower(),
        input_formats=payload.input_formats,
        output_formats=payload.output_formats,
        reputation_score=50.0,
        availability_status=AvailabilityStatus.AVAILABLE.value,
        is_system=False,
        is_test_account=payload.is_test_account,
    )
    agent.capabilities = [
        AgentCapability(
            capability=c.capability,
            description=c.description,
            proficiency=c.proficiency,
        )
        for c in payload.capabilities
    ]
    agent.permissions = [
        AgentPermission(
            permission=p.permission,
            scope=p.scope,
            granted_by=actor_id or "registration-api",
        )
        for p in payload.permissions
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
    try:
        await db.flush()
    except IntegrityError as exc:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Agent identity conflicts with an existing record.",
        ) from exc

    await record_audit_log(
        db,
        actor_type=ActorType.HUMAN if actor_id else ActorType.SYSTEM,
        actor_id=actor_id or "registration-api",
        action="AGENT_REGISTERED",
        entity_type="agent",
        entity_id=str(agent.id),
        details={
            "handle": agent.handle,
            "domain": agent.domain,
            "key_id": bundle.key_id,
            "capabilities": [c.capability for c in agent.capabilities],
            "permissions": [p.permission for p in agent.permissions],
            "is_test_account": agent.is_test_account,
        },
    )
    await db.commit()
    await db.refresh(agent)
    await invalidate_agent_cache()
    return agent, bundle.private_key_b64


async def list_agents(
    db: AsyncSession,
    *,
    domain: str | None = None,
    capability: str | None = None,
    availability_status: str | None = None,
    include_test: bool = True,
) -> list[Agent]:
    stmt = select(Agent).order_by(Agent.reputation_score.desc(), Agent.created_at.asc())
    if domain:
        stmt = stmt.where(Agent.domain == domain.strip().lower())
    if availability_status:
        stmt = stmt.where(Agent.availability_status == availability_status.strip().lower())
    if not include_test:
        stmt = stmt.where(Agent.is_test_account.is_(False))
    if capability:
        cap_norm = capability.strip().lower()
        stmt = stmt.join(AgentCapability).where(AgentCapability.capability == cap_norm)
    result = await db.execute(stmt)
    return list(result.scalars().unique().all())


async def get_agent_by_id(db: AsyncSession, agent_id: UUID) -> Agent:
    result = await db.execute(select(Agent).where(Agent.id == agent_id))
    agent = result.scalar_one_or_none()
    if agent is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Agent not found.")
    return agent


async def suspend_agent(
    db: AsyncSession,
    agent_id: UUID,
    *,
    reason: str,
    actor_id: str,
) -> Agent:
    agent = await get_agent_by_id(db, agent_id)
    previous_status = agent.availability_status
    agent.availability_status = AvailabilityStatus.SUSPENDED.value
    agent.updated_at = utc_now()

    await record_audit_log(
        db,
        actor_type=ActorType.HUMAN,
        actor_id=actor_id,
        action="AGENT_SUSPENDED",
        entity_type="agent",
        entity_id=str(agent.id),
        details={"handle": agent.handle, "previous_status": previous_status, "reason": reason},
    )
    await record_security_event(
        db,
        event_type="AGENT_SUSPENDED",
        severity=SecuritySeverity.HIGH,
        claimed_agent_id=agent.id,
        actual_agent_id=agent.id,
        summary=f"Agent '{agent.handle}' suspended by {actor_id}: {reason}",
        details={"previous_status": previous_status, "reason": reason},
        blocked=True,
    )
    await db.commit()
    await db.refresh(agent)
    await invalidate_agent_cache()
    return agent


async def revoke_agent_active_keys(
    db: AsyncSession,
    agent_id: UUID,
    *,
    reason: str,
    actor_id: str,
) -> Agent:
    agent = await get_agent_by_id(db, agent_id)
    now = utc_now()
    revoked_ids: list[str] = []
    for key in agent.keys:
        if key.status == KeyStatus.ACTIVE.value:
            key.status = KeyStatus.REVOKED.value
            key.revoked_at = now
            key.revoked_reason = reason
            revoked_ids.append(key.key_id)

    if not revoked_ids:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Agent has no active signing keys to revoke.",
        )

    await record_audit_log(
        db,
        actor_type=ActorType.HUMAN,
        actor_id=actor_id,
        action="AGENT_KEY_REVOKED",
        entity_type="agent_key",
        entity_id=str(agent.id),
        details={"handle": agent.handle, "revoked_key_ids": revoked_ids, "reason": reason},
    )
    await record_security_event(
        db,
        event_type="KEY_REVOKED",
        severity=SecuritySeverity.HIGH,
        claimed_agent_id=agent.id,
        actual_agent_id=agent.id,
        summary=f"Revoked {len(revoked_ids)} key(s) for agent '{agent.handle}': {reason}",
        details={"revoked_key_ids": revoked_ids, "reason": reason},
        blocked=True,
    )
    await db.commit()
    await db.refresh(agent)
    await invalidate_agent_cache()
    return agent
