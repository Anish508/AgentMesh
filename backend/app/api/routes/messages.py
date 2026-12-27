"""Authenticated AgentMesh message submission and inspection endpoints."""

from uuid import UUID

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import get_current_user
from app.db.session import get_db
from app.models.system import User
from app.models.task import AgentMessage
from app.schemas.message import AgentMessageResponse, SignedMessageRequest
from app.services.message_service import verify_and_record_message

router = APIRouter(prefix="/api/messages", tags=["Messages"])


@router.post("/submit", response_model=AgentMessageResponse, status_code=status.HTTP_201_CREATED)
async def submit_signed_message(
    payload: SignedMessageRequest,
    db: AsyncSession = Depends(get_db),
) -> AgentMessageResponse:
    """Accept an agent-signed message verified strictly by Ed25519 signature."""
    record = await verify_and_record_message(db, payload)
    return AgentMessageResponse(
        id=record.id,
        message_id=record.message_id,
        sender_agent_id=record.sender_agent_id,
        receiver_agent_id=record.receiver_agent_id,
        task_id=record.task_id,
        message_type=record.message_type,
        payload=record.payload,
        timestamp=record.timestamp,
        correlation_id=record.correlation_id,
        signing_key_id=record.signing_key_id,
        signature_verified=record.signature_verified,
        rejected_reason=record.rejected_reason,
        created_at=record.created_at,
    )


@router.get("", response_model=list[AgentMessageResponse])
async def list_messages(
    task_id: UUID | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
    db: AsyncSession = Depends(get_db),
    _current_user: User = Depends(get_current_user),
) -> list[AgentMessageResponse]:
    stmt = select(AgentMessage).order_by(AgentMessage.created_at.desc()).limit(limit)
    if task_id:
        stmt = stmt.where(AgentMessage.task_id == task_id)
    rows = (await db.execute(stmt)).scalars().all()
    return [
        AgentMessageResponse(
            id=r.id,
            message_id=r.message_id,
            sender_agent_id=r.sender_agent_id,
            receiver_agent_id=r.receiver_agent_id,
            task_id=r.task_id,
            message_type=r.message_type,
            payload=r.payload,
            timestamp=r.timestamp,
            correlation_id=r.correlation_id,
            signing_key_id=r.signing_key_id,
            signature_verified=r.signature_verified,
            rejected_reason=r.rejected_reason,
            created_at=r.created_at,
        )
        for r in rows
    ]
