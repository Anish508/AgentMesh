"""LLM provider health, routing policy, and usage log inspection routes."""

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import get_current_user
from app.db.session import get_db
from app.models.system import LLMUsageLog, User
from app.services.llm.router import get_llm_router

router = APIRouter(prefix="/api/llm", tags=["LLM Providers"])


@router.get("/status")
async def llm_status(_current_user: User = Depends(get_current_user)) -> dict:
    return await get_llm_router().status()


@router.get("/usage")
async def llm_usage(
    limit: int = Query(default=100, ge=1, le=300),
    db: AsyncSession = Depends(get_db),
    _current_user: User = Depends(get_current_user),
) -> list[dict]:
    rows = (
        (await db.execute(select(LLMUsageLog).order_by(LLMUsageLog.created_at.desc()).limit(limit)))
        .scalars()
        .all()
    )
    return [
        {
            "id": str(r.id),
            "provider": r.provider,
            "model": r.model,
            "operation": r.operation,
            "agent_id": str(r.agent_id) if r.agent_id else None,
            "task_id": str(r.task_id) if r.task_id else None,
            "input_tokens": r.input_tokens,
            "output_tokens": r.output_tokens,
            "latency_ms": r.latency_ms,
            "retry_count": r.retry_count,
            "cache_hit": r.cache_hit,
            "error_status": r.error_status,
            "created_at": r.created_at,
        }
        for r in rows
    ]
