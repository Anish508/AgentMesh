"""Task lifecycle, assignment, signed message, output, and verification models."""

from datetime import datetime
from typing import Any
from uuid import UUID

from sqlalchemy import (
    Boolean,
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
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, UTCTimestampMixin, UUIDPrimaryKeyMixin, utc_now
from app.models.enums import TaskStatus
from app.models.types import JSONType


class Task(Base, UUIDPrimaryKeyMixin, UTCTimestampMixin):
    __tablename__ = "tasks"
    __table_args__ = (Index("ix_tasks_status_created", "status", "created_at"),)

    title: Mapped[str] = mapped_column(String(200), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    domain: Mapped[str] = mapped_column(String(80), nullable=False, default="supply-chain")
    status: Mapped[str] = mapped_column(
        String(32), nullable=False, default=TaskStatus.PENDING.value, index=True
    )
    required_capabilities: Mapped[list[str]] = mapped_column(JSONType, nullable=False, default=list)
    required_permissions: Mapped[list[str]] = mapped_column(JSONType, nullable=False, default=list)
    idempotency_key: Mapped[str | None] = mapped_column(String(128), unique=True, nullable=True)
    dataset_object_key: Mapped[str | None] = mapped_column(String(256), nullable=True)
    report_object_key: Mapped[str | None] = mapped_column(String(256), nullable=True)
    final_report: Mapped[dict[str, Any] | None] = mapped_column(JSONType, nullable=True)
    timeout_seconds: Mapped[int] = mapped_column(Integer, nullable=False, default=120)
    max_retries: Mapped[int] = mapped_column(Integer, nullable=False, default=2)
    retry_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    failure_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_by: Mapped[str | None] = mapped_column(String(120), nullable=True)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=utc_now,
        onupdate=utc_now,
        nullable=False,
    )
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class TaskAssignment(Base, UUIDPrimaryKeyMixin):
    __tablename__ = "task_assignments"
    __table_args__ = (
        UniqueConstraint("task_id", "agent_id", "role", name="uq_task_assignment_role"),
        Index("ix_task_assignments_task", "task_id"),
    )

    task_id: Mapped[UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("tasks.id", ondelete="CASCADE"),
        nullable=False,
    )
    agent_id: Mapped[UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("agents.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    role: Mapped[str] = mapped_column(String(64), nullable=False)
    discovery_score: Mapped[float] = mapped_column(Float, nullable=False)
    score_breakdown: Mapped[dict[str, Any]] = mapped_column(JSONType, nullable=False, default=dict)
    selection_reason: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="assigned")
    assigned_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class AgentMessage(Base, UUIDPrimaryKeyMixin, UTCTimestampMixin):
    __tablename__ = "agent_messages"
    __table_args__ = (
        Index("ix_agent_messages_task_ts", "task_id", "timestamp"),
        Index("ix_agent_messages_sender", "sender_agent_id"),
    )

    message_id: Mapped[str] = mapped_column(String(64), unique=True, nullable=False, index=True)
    sender_agent_id: Mapped[UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("agents.id", ondelete="RESTRICT"),
        nullable=False,
    )
    receiver_agent_id: Mapped[UUID | None] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("agents.id", ondelete="RESTRICT"),
        nullable=True,
    )
    task_id: Mapped[UUID | None] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("tasks.id", ondelete="SET NULL"),
        nullable=True,
    )
    message_type: Mapped[str] = mapped_column(String(48), nullable=False, index=True)
    payload: Mapped[dict[str, Any]] = mapped_column(JSONType, nullable=False, default=dict)
    timestamp: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    correlation_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    idempotency_key: Mapped[str | None] = mapped_column(String(128), unique=True, nullable=True)
    signature: Mapped[str] = mapped_column(String(256), nullable=False)
    signing_key_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    signature_verified: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    rejected_reason: Mapped[str | None] = mapped_column(Text, nullable=True)


class TaskOutput(Base, UUIDPrimaryKeyMixin, UTCTimestampMixin):
    __tablename__ = "task_outputs"
    __table_args__ = (Index("ix_task_outputs_task_agent", "task_id", "agent_id"),)

    task_id: Mapped[UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("tasks.id", ondelete="CASCADE"),
        nullable=False,
    )
    agent_id: Mapped[UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("agents.id", ondelete="RESTRICT"),
        nullable=False,
    )
    agent_role: Mapped[str] = mapped_column(String(64), nullable=False)
    output_json: Mapped[dict[str, Any]] = mapped_column(JSONType, nullable=False, default=dict)
    object_storage_key: Mapped[str | None] = mapped_column(String(256), nullable=True)
    schema_valid: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    validation_errors: Mapped[list[str] | None] = mapped_column(JSONType, nullable=True)
    version: Mapped[int] = mapped_column(Integer, nullable=False, default=1)


class VerificationResult(Base, UUIDPrimaryKeyMixin, UTCTimestampMixin):
    __tablename__ = "verification_results"
    __table_args__ = (Index("ix_verification_results_task", "task_id"),)

    task_id: Mapped[UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("tasks.id", ondelete="CASCADE"),
        nullable=False,
    )
    verifier_agent_id: Mapped[UUID | None] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("agents.id", ondelete="SET NULL"),
        nullable=True,
    )
    target_agent_id: Mapped[UUID | None] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("agents.id", ondelete="SET NULL"),
        nullable=True,
    )
    status: Mapped[str] = mapped_column(String(32), nullable=False)
    passed_checks: Mapped[list[dict[str, Any]]] = mapped_column(JSONType, nullable=False, default=list)
    failed_checks: Mapped[list[dict[str, Any]]] = mapped_column(JSONType, nullable=False, default=list)
    evidence_refs: Mapped[list[str]] = mapped_column(JSONType, nullable=False, default=list)
    required_corrections: Mapped[list[str]] = mapped_column(JSONType, nullable=False, default=list)
    deterministic_score: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    llm_notes: Mapped[str | None] = mapped_column(Text, nullable=True)
