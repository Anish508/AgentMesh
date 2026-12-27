"""Agent registry and identity management REST routes."""

from uuid import UUID

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import get_current_user, require_roles
from app.db.session import get_db
from app.models.enums import UserRole
from app.models.system import User
from app.models.trust import ReputationEvent, Review
from app.schemas.agent import (
    AgentRegisterRequest,
    AgentRegisterResponse,
    AgentResponse,
    RevokeKeyRequest,
    SuspendAgentRequest,
)
from app.services.agent_service import (
    get_agent_by_id,
    list_agents,
    register_agent,
    revoke_agent_active_keys,
    serialize_agent,
    suspend_agent,
)
from app.services.control_service import revoke_permission

router = APIRouter(prefix="/api/agents", tags=["Agents"])


@router.post("/register", response_model=AgentRegisterResponse, status_code=status.HTTP_201_CREATED)
async def register_agent_endpoint(
    payload: AgentRegisterRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(UserRole.ADMIN, UserRole.OPERATOR)),
) -> AgentRegisterResponse:
    agent, private_key_b64 = await register_agent(db, payload, actor_id=current_user.email)
    return AgentRegisterResponse(agent=serialize_agent(agent), private_key_b64=private_key_b64)


@router.get("", response_model=list[AgentResponse])
async def list_agents_endpoint(
    domain: str | None = Query(default=None),
    capability: str | None = Query(default=None),
    availability_status: str | None = Query(default=None),
    include_test: bool = Query(default=True),
    db: AsyncSession = Depends(get_db),
    _current_user: User = Depends(get_current_user),
) -> list[AgentResponse]:
    agents = await list_agents(
        db,
        domain=domain,
        capability=capability,
        availability_status=availability_status,
        include_test=include_test,
    )
    return [serialize_agent(a) for a in agents]


@router.get("/{agent_id}", response_model=AgentResponse)
async def get_agent_endpoint(
    agent_id: UUID,
    db: AsyncSession = Depends(get_db),
    _current_user: User = Depends(get_current_user),
) -> AgentResponse:
    agent = await get_agent_by_id(db, agent_id)
    return serialize_agent(agent)


@router.get("/{agent_id}/reputation")
async def get_agent_reputation_endpoint(
    agent_id: UUID,
    db: AsyncSession = Depends(get_db),
    _current_user: User = Depends(get_current_user),
) -> dict:
    agent = await get_agent_by_id(db, agent_id)
    events = (
        (
            await db.execute(
                select(ReputationEvent)
                .where(ReputationEvent.agent_id == agent_id)
                .order_by(ReputationEvent.created_at.desc())
            )
        )
        .scalars()
        .all()
    )
    reviews = (
        (
            await db.execute(
                select(Review).where(Review.subject_agent_id == agent_id).order_by(Review.created_at.desc())
            )
        )
        .scalars()
        .all()
    )
    return {
        "agent_id": str(agent.id),
        "handle": agent.handle,
        "name": agent.name,
        "reputation_score": float(agent.reputation_score),
        "events": [
            {
                "id": str(e.id),
                "previous_score": e.previous_score,
                "delta": e.delta,
                "new_score": e.new_score,
                "event_type": e.event_type,
                "task_id": str(e.task_id) if e.task_id else None,
                "explanation": e.explanation,
                "created_at": e.created_at,
            }
            for e in events
        ],
        "reviews": [
            {
                "id": str(r.id),
                "reviewer_agent_id": str(r.reviewer_agent_id),
                "rating": r.rating,
                "status": r.status,
                "rejection_reason": r.rejection_reason,
                "created_at": r.created_at,
            }
            for r in reviews
        ],
    }


@router.post("/{agent_id}/suspend", response_model=AgentResponse)
async def suspend_agent_endpoint(
    agent_id: UUID,
    payload: SuspendAgentRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(UserRole.ADMIN, UserRole.OPERATOR)),
) -> AgentResponse:
    agent = await suspend_agent(db, agent_id, reason=payload.reason, actor_id=current_user.email)
    return serialize_agent(agent)


@router.post("/{agent_id}/keys/revoke", response_model=AgentResponse)
async def revoke_key_endpoint(
    agent_id: UUID,
    payload: RevokeKeyRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(UserRole.ADMIN)),
) -> AgentResponse:
    agent = await revoke_agent_active_keys(db, agent_id, reason=payload.reason, actor_id=current_user.email)
    return serialize_agent(agent)


@router.post("/{agent_id}/permissions/{permission}/revoke", response_model=AgentResponse)
async def revoke_permission_endpoint(
    agent_id: UUID,
    permission: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(UserRole.ADMIN, UserRole.OPERATOR)),
) -> AgentResponse:
    agent = await revoke_permission(db, agent_id, permission, actor_id=current_user.email)
    return serialize_agent(agent)
