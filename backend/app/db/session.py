"""Async SQLAlchemy engine tuned for Neon PgBouncer and Vercel serverless."""

from collections.abc import AsyncGenerator
from typing import Any

from sqlalchemy import text
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)
from sqlalchemy.pool import NullPool

from app.core.config import get_settings

_engine: AsyncEngine | None = None
_session_factory: async_sessionmaker[AsyncSession] | None = None


def get_engine() -> AsyncEngine | None:
    """Lazily initialize the async engine with NullPool for serverless safety.

    Neon's pooled endpoint uses PgBouncer transaction pooling, so server-side
    prepared statements are disabled via ``prepare_threshold=None``.
    """
    global _engine, _session_factory
    settings = get_settings()
    if not settings.database_configured:
        return None
    if _engine is None:
        _engine = create_async_engine(
            settings.async_database_url,
            poolclass=NullPool,
            echo=False,
            connect_args={
                "prepare_threshold": None,
                "connect_timeout": 10,
            },
        )
        _session_factory = async_sessionmaker(
            bind=_engine,
            class_=AsyncSession,
            expire_on_commit=False,
            autoflush=False,
        )
    return _engine


def get_session_factory() -> async_sessionmaker[AsyncSession] | None:
    if _session_factory is None:
        get_engine()
    return _session_factory


async def get_db() -> AsyncGenerator[AsyncSession, None]:
    """FastAPI dependency yielding a scoped async SQLAlchemy session."""
    factory = get_session_factory()
    if factory is None:
        raise RuntimeError("DATABASE_URL is not configured.")
    async with factory() as session:
        yield session


async def dispose_engine() -> None:
    """Cleanly close engine connections on app shutdown."""
    global _engine, _session_factory
    if _engine is not None:
        await _engine.dispose()
        _engine = None
        _session_factory = None


async def check_database_health() -> dict[str, Any]:
    """Execute a live SELECT 1 against Neon PostgreSQL."""
    settings = get_settings()
    if not settings.database_configured:
        return {"status": "unconfigured", "ok": False, "error": "DATABASE_URL is missing"}
    engine = get_engine()
    assert engine is not None
    try:
        async with engine.connect() as conn:
            result = await conn.execute(text("SELECT version(), current_database()"))
            row = result.first()
            return {
                "status": "ok",
                "ok": True,
                "host": settings.safe_database_host,
                "database": row[1] if row else None,
                "server_version": row[0].split(" on ")[0] if row and row[0] else None,
            }
    except Exception as exc:  # noqa: BLE001
        return {
            "status": "error",
            "ok": False,
            "host": settings.safe_database_host,
            "error": f"{type(exc).__name__}: {exc}",
        }
