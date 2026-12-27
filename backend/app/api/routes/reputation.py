"""Reputation ledger and peer review submission routes."""

from uuid import UUID

from fastapi import APIRouter, Depends, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import get_current_user, require_roles
from app.db.session import get_db
from app.models.enums import UserRole
from app.models.system import User
from app.models.trust import ReputationEvent, Review
from app.services.trust_service import submit_review

router = APIRouter(prefix="/api", tags=["Trust & Reputation"])


class ReviewCreateRequest(BaseModel):
    reviewer_agent_id: UUID
    subject_agent_id: UUID
    task_id: UUID | None = None
    rating: int = Field(..., ge=1, le=5)
    comment: str | None = Field(default=None, max_length=500)


@router.post("/reviews", status_code=status.HTTP_201_CREATED)
async def create_review_endpoint(
    payload: ReviewCreateRequest,
    db: AsyncSession = Depends(get_db),
    _current_user: User = Depends(require_roles(UserRole.ADMIN, UserRole.OPERATOR)),
) -> dict:
    review = await submit_review(
        db,
        reviewer_agent_id=payload.reviewer_agent_id,
        subject_agent_id=payload.subject_agent_id,
        task_id=payload.task_id,
        rating=payload.rating,
        comment=payload.comment,
    )
    return {
        "id": str(review.id),
        "task_id": str(review.task_id) if review.task_id else None,
        "reviewer_agent_id": str(review.reviewer_agent_id),
        "subject_agent_id": str(review.subject_agent_id),
        "rating": review.rating,
        "comment": review.comment,
        "status": review.status,
        "rejection_reason": review.rejection_reason,
        "created_at": review.created_at,
    }


@router.get("/reputation/events")
async def list_all_reputation_events(
    limit: int = Query(default=100, ge=1, le=300),
    db: AsyncSession = Depends(get_db),
    _current_user: User = Depends(get_current_user),
) -> list[dict]:
    rows = (
        (await db.execute(select(ReputationEvent).order_by(ReputationEvent.created_at.desc()).limit(limit)))
        .scalars()
        .all()
    )
    return [
        {
            "id": str(r.id),
            "agent_id": str(r.agent_id),
            "previous_score": r.previous_score,
            "delta": r.delta,
            "new_score": r.new_score,
            "event_type": r.event_type,
            "task_id": str(r.task_id) if r.task_id else None,
            "explanation": r.explanation,
            "created_at": r.created_at,
        }
        for r in rows
    ]


@router.get("/reviews")
async def list_reviews(
    limit: int = Query(default=100, ge=1, le=300),
    db: AsyncSession = Depends(get_db),
    _current_user: User = Depends(get_current_user),
) -> list[dict]:
    rows = (await db.execute(select(Review).order_by(Review.created_at.desc()).limit(limit))).scalars().all()
    return [
        {
            "id": str(r.id),
            "task_id": str(r.task_id) if r.task_id else None,
            "reviewer_agent_id": str(r.reviewer_agent_id),
            "subject_agent_id": str(r.subject_agent_id),
            "rating": r.rating,
            "comment": r.comment,
            "status": r.status,
            "rejection_reason": r.rejection_reason,
            "created_at": r.created_at,
        }
        for r in rows
    ]
