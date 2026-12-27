"""Three mandatory reproducible attack simulation routes."""

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import require_roles
from app.db.session import get_db
from app.models.enums import UserRole
from app.models.system import User
from app.services.attack_service import (
    run_bad_work_attack,
    run_fake_reviews_attack,
    run_impersonation_attack,
)

router = APIRouter(prefix="/api/attacks", tags=["Security Attacks"])


class FakeReviewsRequest(BaseModel):
    fake_account_count: int = Field(default=5, ge=2, le=10)


@router.post("/impersonation")
async def attack_impersonation(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(UserRole.ADMIN, UserRole.OPERATOR)),
) -> dict:
    return await run_impersonation_attack(db, actor_id=current_user.email)


@router.post("/fake-reviews")
async def attack_fake_reviews(
    payload: FakeReviewsRequest = FakeReviewsRequest(),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(UserRole.ADMIN, UserRole.OPERATOR)),
) -> dict:
    return await run_fake_reviews_attack(
        db,
        fake_account_count=payload.fake_account_count,
        actor_id=current_user.email,
    )


@router.post("/bad-work")
async def attack_bad_work(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(UserRole.ADMIN, UserRole.OPERATOR)),
) -> dict:
    return await run_bad_work_attack(db, actor_id=current_user.email)
