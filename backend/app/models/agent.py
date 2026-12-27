"""Agent registry, capability, permission, and Ed25519 public key models."""

from datetime import datetime
from uuid import UUID

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
    Uuid,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, UTCTimestampMixin, UUIDPrimaryKeyMixin, utc_now
from app.models.enums import AvailabilityStatus, KeyStatus
from app.models.types import JSONType


class Agent(Base, UUIDPrimaryKeyMixin, UTCTimestampMixin):
    __tablename__ = "agents"
    __table_args__ = (
        CheckConstraint(
            "reputation_score >= 0 AND reputation_score <= 100", name="ck_agents_reputation_range"
        ),
        Index("ix_agents_domain_status", "domain", "availability_status"),
    )

    handle: Mapped[str] = mapped_column(String(80), unique=True, nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    owner: Mapped[str] = mapped_column(String(120), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False, default="")
    domain: Mapped[str] = mapped_column(String(80), nullable=False, index=True)
    input_formats: Mapped[list[str]] = mapped_column(JSONType, nullable=False, default=list)
    output_formats: Mapped[list[str]] = mapped_column(JSONType, nullable=False, default=list)
    reputation_score: Mapped[float] = mapped_column(Float, nullable=False, default=50.0)
    availability_status: Mapped[str] = mapped_column(
        String(32),
        nullable=False,
        default=AvailabilityStatus.AVAILABLE.value,
        index=True,
    )
    is_system: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    is_test_account: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=utc_now,
        onupdate=utc_now,
        nullable=False,
    )

    capabilities: Mapped[list["AgentCapability"]] = relationship(
        back_populates="agent",
        cascade="all, delete-orphan",
        lazy="selectin",
    )
    permissions: Mapped[list["AgentPermission"]] = relationship(
        back_populates="agent",
        cascade="all, delete-orphan",
        lazy="selectin",
    )
    keys: Mapped[list["AgentKey"]] = relationship(
        back_populates="agent",
        cascade="all, delete-orphan",
        lazy="selectin",
    )


class AgentCapability(Base, UUIDPrimaryKeyMixin, UTCTimestampMixin):
    __tablename__ = "agent_capabilities"
    __table_args__ = (
        UniqueConstraint("agent_id", "capability", name="uq_agent_capability"),
        CheckConstraint("proficiency >= 1 AND proficiency <= 100", name="ck_capability_proficiency"),
        Index("ix_agent_capabilities_capability", "capability"),
    )

    agent_id: Mapped[UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("agents.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    capability: Mapped[str] = mapped_column(String(80), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False, default="")
    proficiency: Mapped[int] = mapped_column(Integer, nullable=False, default=80)

    agent: Mapped[Agent] = relationship(back_populates="capabilities")


class AgentPermission(Base, UUIDPrimaryKeyMixin, UTCTimestampMixin):
    __tablename__ = "agent_permissions"
    __table_args__ = (
        UniqueConstraint("agent_id", "permission", name="uq_agent_permission"),
        Index("ix_agent_permissions_permission", "permission"),
    )

    agent_id: Mapped[UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("agents.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    permission: Mapped[str] = mapped_column(String(80), nullable=False)
    scope: Mapped[str] = mapped_column(String(80), nullable=False, default="network")
    granted_by: Mapped[str] = mapped_column(String(120), nullable=False, default="system")
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    agent: Mapped[Agent] = relationship(back_populates="permissions")


class AgentKey(Base, UUIDPrimaryKeyMixin, UTCTimestampMixin):
    """Stores ONLY Ed25519 public keys. Private keys never enter the database."""

    __tablename__ = "agent_keys"
    __table_args__ = (Index("ix_agent_keys_agent_status", "agent_id", "status"),)

    agent_id: Mapped[UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("agents.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    key_id: Mapped[str] = mapped_column(String(64), unique=True, nullable=False, index=True)
    algorithm: Mapped[str] = mapped_column(String(32), nullable=False, default="Ed25519")
    public_key_b64: Mapped[str] = mapped_column(String(128), nullable=False)
    status: Mapped[str] = mapped_column(String(24), nullable=False, default=KeyStatus.ACTIVE.value)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    revoked_reason: Mapped[str | None] = mapped_column(Text, nullable=True)

    agent: Mapped[Agent] = relationship(back_populates="keys")
