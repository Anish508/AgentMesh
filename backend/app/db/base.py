"""Declarative SQLAlchemy base and common UUID/UTC timestamp mixins."""

from datetime import UTC, datetime
from uuid import UUID, uuid4

from sqlalchemy import DateTime
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


def utc_now() -> datetime:
    return datetime.now(UTC)


class Base(DeclarativeBase):
    """Base class for all AgentMesh relational ORM models."""


class UUIDPrimaryKeyMixin:
    """UUID primary key mixin required for all core tables."""

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)


class UTCTimestampMixin:
    """UTC creation timestamp mixin."""

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=utc_now,
        nullable=False,
    )
