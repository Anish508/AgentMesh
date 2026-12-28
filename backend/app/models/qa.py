"""Persistent Ask Data Q&A threads and verified answers models."""

from datetime import datetime
from typing import Any
from uuid import UUID

from sqlalchemy import Boolean, DateTime, ForeignKey, Index, Integer, String, Text, Uuid
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, UTCTimestampMixin, UUIDPrimaryKeyMixin, utc_now
from app.models.types import JSONType


class QAThread(Base, UUIDPrimaryKeyMixin, UTCTimestampMixin):
    __tablename__ = "qa_threads"
    __table_args__ = (Index("ix_qa_threads_dataset_created", "dataset_id", "created_at"),)

    dataset_id: Mapped[UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("datasets.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    created_by: Mapped[str | None] = mapped_column(String(120), nullable=True)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=utc_now,
        onupdate=utc_now,
        nullable=False,
    )


class QAMessage(Base, UUIDPrimaryKeyMixin, UTCTimestampMixin):
    __tablename__ = "qa_messages"
    __table_args__ = (Index("ix_qa_messages_thread_created", "thread_id", "created_at"),)

    thread_id: Mapped[UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("qa_threads.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    role: Mapped[str] = mapped_column(String(16), nullable=False)  # "user" | "assistant"
    mode: Mapped[str] = mapped_column(String(24), nullable=False, default="fast_qa")
    question_text: Mapped[str | None] = mapped_column(Text, nullable=True)
    answer_payload: Mapped[dict[str, Any]] = mapped_column(JSONType, nullable=False, default=dict)
    verification_flags: Mapped[dict[str, Any]] = mapped_column(JSONType, nullable=False, default=dict)
    evidence_refs: Mapped[list[str]] = mapped_column(JSONType, nullable=False, default=list)
    linked_task_id: Mapped[UUID | None] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("tasks.id", ondelete="SET NULL"),
        nullable=True,
    )
    provider: Mapped[str | None] = mapped_column(String(32), nullable=True)
    model: Mapped[str | None] = mapped_column(String(80), nullable=True)
    input_tokens: Mapped[int | None] = mapped_column(Integer, nullable=True)
    output_tokens: Mapped[int | None] = mapped_column(Integer, nullable=True)
    latency_ms: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    cache_hit: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
