"""FastAPI application entrypoint for AgentMesh."""

from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.routes.agents import router as agents_router
from app.api.routes.attacks import router as attacks_router
from app.api.routes.auth import router as auth_router
from app.api.routes.control import router as control_router
from app.api.routes.datasets import router as datasets_router
from app.api.routes.discovery import router as discovery_router
from app.api.routes.health import router as health_router
from app.api.routes.llm import router as llm_router
from app.api.routes.messages import router as messages_router
from app.api.routes.qa import router as qa_router
from app.api.routes.reputation import router as reputation_router
from app.api.routes.tasks import router as tasks_router
from app.core.config import get_settings
from app.core.logging import configure_logging
from app.db.session import dispose_engine
from app.services.redis_service import close_redis_service


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncGenerator[None, None]:
    settings = get_settings()
    configure_logging(settings.log_level)
    yield
    await close_redis_service()
    await dispose_engine()


def create_app() -> FastAPI:
    settings = get_settings()
    configure_logging(settings.log_level)

    app = FastAPI(
        title=settings.app_name,
        version="1.0.0",
        description="Trust-Aware Discovery and Collaboration Network for Autonomous AI Agents.",
        lifespan=lifespan,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    app.include_router(health_router)
    app.include_router(auth_router)
    app.include_router(agents_router)
    app.include_router(messages_router)
    app.include_router(discovery_router)
    app.include_router(datasets_router)
    app.include_router(tasks_router)
    app.include_router(qa_router)
    app.include_router(reputation_router)
    app.include_router(attacks_router)
    app.include_router(control_router)
    app.include_router(llm_router)

    @app.get("/", tags=["Root"])
    async def root() -> dict[str, str]:
        return {
            "name": settings.app_name,
            "tagline": "Discover. Collaborate. Trust.",
            "version": "1.0.0",
            "docs": "/docs",
            "health": "/api/health",
        }

    return app


app = create_app()
