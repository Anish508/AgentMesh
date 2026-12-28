"""Durable background job queue backed by Redis lists (appuser ACL-safe) + PostgreSQL.

Why not Node BullMQ?
1. The AgentMesh API runs Python/FastAPI (BullMQ is Node/TypeScript only).
2. The configured Redis ``appuser`` ACL disallows Lua ``EVAL`` and Pub/Sub, which BullMQ requires.
Using Redis ``LPUSH``/``RPOP`` under ``app:agentmesh:queue:*`` paired with PostgreSQL
``background_jobs`` provides durable FIFO queueing, retries, job status polling,
and graceful degradation if Redis is temporarily unreachable.
"""

import logging
from typing import Any
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.base import utc_now
from app.db.session import get_session_factory
from app.models.dataset import BackgroundJob, Dataset
from app.services.dataset_processor import process_raw_dataset
from app.services.redis_service import get_redis_service
from app.services.storage_service import get_storage_service

logger = logging.getLogger(__name__)
INGEST_QUEUE_NAME = "dataset_ingest"


async def enqueue_dataset_ingestion(
    db: AsyncSession,
    *,
    dataset: Dataset,
) -> BackgroundJob:
    """Create a durable BackgroundJob row and push onto the Redis FIFO queue."""
    job = BackgroundJob(
        job_type="dataset_ingest",
        dataset_id=dataset.id,
        status="QUEUED",
        attempts=0,
        max_attempts=3,
        queue_backend="redis-list",
        result_summary={},
    )
    db.add(job)
    await db.flush()

    pushed = await get_redis_service().enqueue_job(
        INGEST_QUEUE_NAME,
        {
            "job_id": str(job.id),
            "dataset_id": str(dataset.id),
            "raw_object_key": dataset.raw_object_key,
        },
    )
    if not pushed:
        job.queue_backend = "postgres"
    await db.commit()
    await db.refresh(job)
    return job


async def process_dataset_job(job_id: UUID, db: AsyncSession | None = None) -> dict[str, Any]:
    """Execute one dataset ingestion job idempotently and store processed output in Object Storage."""
    owns_session = db is None
    if db is None:
        factory = get_session_factory()
        if factory is None:
            raise RuntimeError("DATABASE_URL is not configured.")
        async with factory() as session:
            return await process_dataset_job(job_id, db=session)

    assert owns_session is False
    job = (await db.execute(select(BackgroundJob).where(BackgroundJob.id == job_id))).scalar_one_or_none()
    if job is None:
        return {"status": "missing", "job_id": str(job_id)}
    if job.status == "COMPLETED":
        return {"status": "COMPLETED", "job_id": str(job_id), "summary": job.result_summary}

    dataset = (
        await db.execute(select(Dataset).where(Dataset.id == job.dataset_id))
    ).scalar_one_or_none()
    if dataset is None:
        job.status = "FAILED"
        job.error_message = "Associated dataset record not found."
        job.completed_at = utc_now()
        await db.commit()
        return {"status": "FAILED", "job_id": str(job_id), "error": job.error_message}

    job.status = "PROCESSING"
    job.attempts += 1
    job.started_at = utc_now()
    dataset.status = "PROCESSING"
    dataset.updated_at = utc_now()
    await db.commit()

    storage = get_storage_service()
    redis = get_redis_service()
    try:
        raw_bytes = await storage.get_bytes(dataset.raw_object_key)
        processed = process_raw_dataset(
            raw_bytes,
            filename=dataset.filename,
            content_type=dataset.content_type,
        )
        processed_key = f"processed/{dataset.id}/context.json"
        await storage.put_json(processed_key, processed)

        dataset.processed_object_key = processed_key
        dataset.row_count = int(processed["row_count"])
        dataset.chunk_count = int(processed["chunk_count"])
        dataset.estimated_raw_tokens = int(processed["raw_tokens_estimate"])
        dataset.estimated_compact_tokens = int(processed["compact_tokens_estimate"])
        dataset.schema_summary = processed["schema_summary"]
        dataset.status = "READY"
        dataset.error_message = None
        dataset.updated_at = utc_now()

        summary = {
            "processed_object_key": processed_key,
            "format": processed["format"],
            "row_count": dataset.row_count,
            "chunk_count": dataset.chunk_count,
            "estimated_raw_tokens": dataset.estimated_raw_tokens,
            "estimated_compact_tokens": dataset.estimated_compact_tokens,
        }
        job.status = "COMPLETED"
        job.result_summary = summary
        job.error_message = None
        job.completed_at = utc_now()
        await db.commit()

        # Cache compact processed artifact in Redis (30 min TTL) for fast zero-S3 task startup
        await redis.set_json(redis.cache_key("dataset", str(dataset.id)), processed, ttl_seconds=1800)
        return {"status": "COMPLETED", "job_id": str(job_id), "summary": summary}
    except Exception as exc:  # noqa: BLE001
        err_text = f"{type(exc).__name__}: {exc}"
        logger.warning("Dataset job failed", extra={"structured": {"job_id": str(job_id), "error": err_text}})
        job.status = "FAILED"
        job.error_message = err_text
        job.completed_at = utc_now()
        dataset.status = "FAILED"
        dataset.error_message = err_text
        dataset.updated_at = utc_now()
        await db.commit()
        return {"status": "FAILED", "job_id": str(job_id), "error": err_text}


async def drain_pending_jobs(db: AsyncSession, limit: int = 10) -> list[dict[str, Any]]:
    """Pop queued jobs from Redis list (with Postgres fallback) and process up to ``limit``."""
    redis = get_redis_service()
    results: list[dict[str, Any]] = []
    seen_ids: set[str] = set()

    for _ in range(limit):
        envelope = await redis.dequeue_job(INGEST_QUEUE_NAME)
        if not envelope or not envelope.get("job_id"):
            break
        jid = str(envelope["job_id"])
        seen_ids.add(jid)
        results.append(await process_dataset_job(UUID(jid), db=db))

    if len(results) < limit:
        remaining = limit - len(results)
        rows = (
            (
                await db.execute(
                    select(BackgroundJob)
                    .where(BackgroundJob.status == "QUEUED")
                    .order_by(BackgroundJob.created_at.asc())
                    .limit(remaining)
                )
            )
            .scalars()
            .all()
        )
        for job in rows:
            if str(job.id) in seen_ids:
                continue
            results.append(await process_dataset_job(job.id, db=db))

    return results


async def drain_pending_jobs_bg(limit: int = 10) -> None:
    """FastAPI BackgroundTasks entrypoint using its own DB session to pop and process queued jobs."""
    factory = get_session_factory()
    if factory is None:
        return
    async with factory() as session:
        await drain_pending_jobs(session, limit=limit)


async def get_queue_status(db: AsyncSession) -> dict[str, Any]:
    redis_depth = await get_redis_service().queue_length(INGEST_QUEUE_NAME)
    counts_rows = (
        await db.execute(select(BackgroundJob.status, func.count()).group_by(BackgroundJob.status))
    ).all()
    counts = {str(status): int(cnt) for status, cnt in counts_rows}
    return {
        "queue_name": f"app:agentmesh:queue:{INGEST_QUEUE_NAME}",
        "queue_backend": "redis-list+postgres" if redis_depth is not None else "postgres",
        "redis_depth": redis_depth,
        "jobs": {
            "QUEUED": counts.get("QUEUED", 0),
            "PROCESSING": counts.get("PROCESSING", 0),
            "COMPLETED": counts.get("COMPLETED", 0),
            "FAILED": counts.get("FAILED", 0),
        },
    }
