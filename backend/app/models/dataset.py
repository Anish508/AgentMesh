"""User-uploaded datasets and Redis-backed background ingestion job models."""

from datetime import datetime
from typing import Any
from uuid import UUID

from sqlalchemy import DateTime, ForeignKey, Index, Integer, String, Text, Uuid
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, UTCTimestampMixin, UUIDPrimaryKeyMixin, utc_now
from app.models.types import JSONType


class Dataset(Base, UUIDPrimaryKeyMixin, UTCTimestampMixin):
    __tablename__ = "datasets"
    __table_args__ = (
        Index("ix_datasets_status_created", "status", "created_at"),
        Index("ix_datasets_sha256", "sha256"),
    )

    name: Mapped[str] = mapped_column(String(200), nullable=False)
    filename: Mapped[str] = mapped_column(String(200), nullable=False)
    content_type: Mapped[str] = mapped_column(String(120), nullable=False)
    domain: Mapped[str] = mapped_column(String(80), nullable=False, default="general")
    source_type: Mapped[str] = mapped_column(String(32), nullable=False, default="upload")
    raw_object_key: Mapped[str] = mapped_column(String(256), nullable=False)
    processed_object_key: Mapped[str | None] = mapped_column(String(256), nullable=True)
    sha256: Mapped[str] = mapped_column(String(64), nullable=False)
    byte_size: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    row_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    chunk_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    estimated_raw_tokens: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    estimated_compact_tokens: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    schema_summary: Mapped[dict[str, Any]] = mapped_column(JSONType, nullable=False, default=dict)
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="QUEUED", index=True)
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_by: Mapped[str | None] = mapped_column(String(120), nullable=True)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=utc_now,
        onupdate=utc_now,
        nullable=False,
    )


class BackgroundJob(Base, UUIDPrimaryKeyMixin, UTCTimestampMixin):
    __tablename__ = "background_jobs"
    __table_args__ = (Index("ix_background_jobs_status_created", "status", "created_at"),)

    job_type: Mapped[str] = mapped_column(String(64), nullable=False, default="dataset_ingest")
    dataset_id: Mapped[UUID | None] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("datasets.id", ondelete="CASCADE"),
        nullable=True,
        index=True,
    )
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="QUEUED", index=True)
    attempts: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    max_attempts: Mapped[int] = mapped_column(Integer, nullable=False, default=3)
    queue_backend: Mapped[str] = mapped_column(String(32), nullable=False, default="redis-list")
    result_summary: Mapped[dict[str, Any]] = mapped_column(JSONType, nullable=False, default=dict)
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
