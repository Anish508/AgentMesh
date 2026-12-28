"""Transactional Trust & Reputation Ledger and peer review validation."""

from datetime import UTC, datetime, timedelta
from uuid import UUID, uuid4

from fastapi import HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.base import utc_now
from app.models.agent import Agent
from app.models.enums import (
    ActorType,
    AvailabilityStatus,
    ReviewStatus,
    SecuritySeverity,
    TaskStatus,
)
from app.models.task import Task, TaskAssignment
from app.models.trust import ReputationEvent, Review
from app.services.agent_service import invalidate_agent_cache
from app.services.audit_service import record_audit_log, record_security_event

# Live-call tunable rule: backend-only reputation deltas applied idempotently in Postgres.
REPUTATION_DELTAS: dict[str, float] = {
    "VERIFIED_SUCCESS": 5.0,
    "VERIFICATION_FAILED": -5.0,
    "BAD_WORK_CONFIRMED": -10.0,
    "MALICIOUS_BEHAVIOR": -15.0,
}


def clamp_score(score: float) -> float:
    return round(max(0.0, min(100.0, score)), 2)


async def apply_reputation_event(
    db: AsyncSession,
    *,
    agent_id: UUID,
    event_type: str,
    explanation: str,
    idempotency_key: str,
    delta: float | None = None,
    task_id: UUID | None = None,
    verification_result_id: UUID | None = None,
    suspend_on_malicious: bool = False,
) -> ReputationEvent:
    """Apply an idempotent, backend-calculated reputation change transactionally.

    LLMs can NEVER invoke this directly or dictate score deltas.
    """
    existing = (
        await db.execute(select(ReputationEvent).where(ReputationEvent.idempotency_key == idempotency_key))
    ).scalar_one_or_none()
    if existing is not None:
        return existing

    agent = (await db.execute(select(Agent).where(Agent.id == agent_id))).scalar_one_or_none()
    if agent is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Agent not found.")

    applied_delta = delta if delta is not None else REPUTATION_DELTAS.get(event_type, 0.0)
    prev_score = float(agent.reputation_score)
    new_score = clamp_score(prev_score + applied_delta)

    agent.reputation_score = new_score
    agent.updated_at = utc_now()
    if suspend_on_malicious or event_type == "MALICIOUS_BEHAVIOR":
        agent.availability_status = AvailabilityStatus.SUSPENDED.value

    event = ReputationEvent(
        agent_id=agent.id,
        previous_score=prev_score,
        delta=round(new_score - prev_score, 2),
        new_score=new_score,
        event_type=event_type,
        task_id=task_id,
        verification_result_id=verification_result_id,
        explanation=explanation,
        idempotency_key=idempotency_key,
    )
    db.add(event)
    try:
        await db.flush()
    except IntegrityError:
        await db.rollback()
        existing_retry = (
            await db.execute(
                select(ReputationEvent).where(ReputationEvent.idempotency_key == idempotency_key)
            )
        ).scalar_one()
        return existing_retry

    await record_audit_log(
        db,
        actor_type=ActorType.SYSTEM,
        actor_id="reputation-engine",
        action="REPUTATION_UPDATED",
        entity_type="agent",
        entity_id=str(agent.id),
        task_id=task_id,
        details={
            "event_type": event_type,
            "previous_score": prev_score,
            "delta": event.delta,
            "new_score": new_score,
            "explanation": explanation,
        },
    )
    await invalidate_agent_cache()
    return event


async def submit_review(
    db: AsyncSession,
    *,
    reviewer_agent_id: UUID,
    subject_agent_id: UUID,
    task_id: UUID | None,
    rating: int,
    comment: str | None = None,
) -> Review:
    """Validate and record a peer review without letting unverified reviews affect reputation."""
    rejection_reason: str | None = None

    # 1. Self-review forbidden
    if reviewer_agent_id == subject_agent_id:
        rejection_reason = "Self-review rejected: an agent cannot review itself."

    # 2. Must link to a completed task where both reviewer and subject participated
    if rejection_reason is None:
        if task_id is None:
            rejection_reason = "Review rejected: missing verified task reference."
        else:
            task = (await db.execute(select(Task).where(Task.id == task_id))).scalar_one_or_none()
            if task is None or task.status != TaskStatus.COMPLETED.value:
                rejection_reason = "Review rejected: linked task is missing or not completed."
            else:
                assignments = list(
                    (await db.execute(select(TaskAssignment).where(TaskAssignment.task_id == task_id)))
                    .scalars()
                    .all()
                )
                participants = {a.agent_id for a in assignments}
                if reviewer_agent_id not in participants or subject_agent_id not in participants:
                    rejection_reason = (
                        "Review rejected: reviewer and subject lack verified collaboration "
                        "on the referenced completed task."
                    )

    # 3. Prevent duplicate reviews for the same (task, reviewer, subject)
    is_duplicate = False
    if rejection_reason is None and task_id is not None:
        dup = (
            await db.execute(
                select(Review.id).where(
                    Review.task_id == task_id,
                    Review.reviewer_agent_id == reviewer_agent_id,
                    Review.subject_agent_id == subject_agent_id,
                )
            )
        ).scalar_one_or_none()
        if dup is not None:
            is_duplicate = True
            rejection_reason = (
                "Duplicate review rejected: reviewer already submitted a review for this task."
            )

    # 4. Basic burst / Sybil heuristic: >= 3 reviews targeting the same subject in 5 minutes
    window_start = datetime.now(UTC) - timedelta(minutes=5)
    recent_count = int(
        (
            await db.execute(
                select(func.count(Review.id)).where(
                    Review.subject_agent_id == subject_agent_id,
                    Review.created_at >= window_start,
                )
            )
        ).scalar_one()
        or 0
    )
    reviewer = (await db.execute(select(Agent).where(Agent.id == reviewer_agent_id))).scalar_one_or_none()
    if rejection_reason is None and reviewer is not None and reviewer.is_test_account and recent_count >= 2:
        rejection_reason = "Suspicious burst review pattern detected from test account cluster."

    status_val = ReviewStatus.ACCEPTED.value if rejection_reason is None else ReviewStatus.REJECTED.value

    review = Review(
        id=uuid4(),
        task_id=task_id,
        reviewer_agent_id=reviewer_agent_id,
        subject_agent_id=subject_agent_id,
        rating=rating,
        comment=comment,
        status=status_val,
        rejection_reason=rejection_reason,
        created_at=utc_now(),
    )
    if not is_duplicate:
        db.add(review)
        await db.flush()

    if rejection_reason is not None:
        await record_security_event(
            db,
            event_type="FAKE_REVIEW_REJECTED",
            severity=SecuritySeverity.MEDIUM,
            claimed_agent_id=subject_agent_id,
            actual_agent_id=reviewer_agent_id,
            task_id=task_id,
            summary=f"Review blocked for subject {subject_agent_id}: {rejection_reason}",
            details={"rating": rating, "recent_reviews_5m": recent_count, "duplicate": is_duplicate},
            blocked=True,
        )
    await db.commit()
    if not is_duplicate:
        await db.refresh(review)
    return review
