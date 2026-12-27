"""Live health and readiness endpoints checking Postgres, Object Storage, and Redis."""

from datetime import UTC, datetime
from typing import Any

from fastapi import APIRouter

from app.core.config import get_settings
from app.db.session import check_database_health
from app.services.redis_service import get_redis_service
from app.services.storage_service import get_storage_service

router = APIRouter(prefix="/api/health", tags=["Health"])


@router.get("/live")
async def liveness() -> dict[str, str]:
    """Fast process liveness check with no external I/O."""
    return {
        "status": "ok",
        "service": "agentmesh-api",
        "timestamp": datetime.now(UTC).isoformat(),
    }


@router.get("")
async def readiness() -> dict[str, Any]:
    """Check Neon PostgreSQL, Neon Object Storage, and Redis live."""
    settings = get_settings()
    db_status = await check_database_health()
    storage_status = await get_storage_service().health_check()
    redis_status = await get_redis_service().health_check()

    all_ok = bool(db_status.get("ok") and storage_status.get("ok") and redis_status.get("ok"))
    llm_status = {
        "gemini": {
            "configured": bool(settings.gemini_api_key.strip()),
            "model": settings.gemini_model,
        },
        "groq": {
            "configured": bool(settings.groq_api_key.strip()),
            "model": settings.groq_model,
        },
        "default_provider": settings.default_llm_provider,
    }

    return {
        "status": "ok" if all_ok else "degraded",
        "environment": settings.app_env,
        "runtime": "vercel-python" if settings.app_env == "production" else "local",
        "timestamp": datetime.now(UTC).isoformat(),
        "services": {
            "postgres": db_status,
            "object_storage": storage_status,
            "redis": redis_status,
            "llm_providers": llm_status,
        },
    }
