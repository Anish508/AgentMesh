"""Dynamic user dataset ingestion, Neon Object Storage, and background job queue API."""

import hashlib
from typing import Any
from uuid import UUID, uuid4

from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    File,
    Form,
    HTTPException,
    Query,
    UploadFile,
    status,
)
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import get_current_user, require_roles
from app.db.session import get_db
from app.models.dataset import BackgroundJob, Dataset
from app.models.enums import ActorType, UserRole
from app.models.system import User
from app.services.audit_service import record_audit_log
from app.services.dataset_processor import MAX_UPLOAD_BYTES, sanitize_filename
from app.services.job_queue_service import (
    drain_pending_jobs,
    enqueue_dataset_ingestion,
    get_queue_status,
    process_dataset_job,
)
from app.services.redis_service import get_redis_service
from app.services.storage_service import get_storage_service

router = APIRouter(prefix="/api/datasets", tags=["Datasets"])

ALLOWED_EXTENSIONS = (".csv", ".tsv", ".json", ".txt", ".md")


class InlineDatasetRequest(BaseModel):
    name: str = Field(..., min_length=2, max_length=160)
    domain: str = Field(default="general", min_length=2, max_length=80)
    format: str = Field(default="text", pattern="^(text|csv|tsv|json)$")
    content: str = Field(..., min_length=10, max_length=1_500_000)


def _serialize_dataset(d: Dataset, job: BackgroundJob | None = None) -> dict[str, Any]:
    savings_pct = 0
    if d.estimated_raw_tokens > 0 and d.estimated_compact_tokens > 0:
        savings_pct = max(
            0, round((1 - d.estimated_compact_tokens / d.estimated_raw_tokens) * 100)
        )
    return {
        "id": str(d.id),
        "name": d.name,
        "filename": d.filename,
        "content_type": d.content_type,
        "domain": d.domain,
        "source_type": d.source_type,
        "raw_object_key": d.raw_object_key,
        "processed_object_key": d.processed_object_key,
        "sha256": d.sha256,
        "byte_size": d.byte_size,
        "row_count": d.row_count,
        "chunk_count": d.chunk_count,
        "estimated_raw_tokens": d.estimated_raw_tokens,
        "estimated_compact_tokens": d.estimated_compact_tokens,
        "token_savings_pct": savings_pct,
        "schema_summary": d.schema_summary,
        "status": d.status,
        "error_message": d.error_message,
        "created_by": d.created_by,
        "created_at": d.created_at,
        "updated_at": d.updated_at,
        "latest_job": (
            {
                "id": str(job.id),
                "status": job.status,
                "attempts": job.attempts,
                "queue_backend": job.queue_backend,
                "error_message": job.error_message,
                "completed_at": job.completed_at,
            }
            if job is not None
            else None
        ),
    }


@router.get("/queue/status")
async def queue_status_endpoint(
    db: AsyncSession = Depends(get_db),
    _current_user: User = Depends(get_current_user),
) -> dict[str, Any]:
    return await get_queue_status(db)


@router.post("/queue/process")
async def queue_process_endpoint(
    limit: int = Query(default=10, ge=1, le=25),
    db: AsyncSession = Depends(get_db),
    _current_user: User = Depends(require_roles(UserRole.ADMIN, UserRole.OPERATOR)),
) -> dict[str, Any]:
    processed = await drain_pending_jobs(db, limit=limit)
    return {"processed_count": len(processed), "results": processed}


@router.get("")
async def list_datasets_endpoint(
    limit: int = Query(default=40, ge=1, le=100),
    db: AsyncSession = Depends(get_db),
    _current_user: User = Depends(get_current_user),
) -> list[dict[str, Any]]:
    datasets = (
        (await db.execute(select(Dataset).order_by(Dataset.created_at.desc()).limit(limit)))
        .scalars()
        .all()
    )
    if not datasets:
        return []
    jobs = (
        (
            await db.execute(
                select(BackgroundJob)
                .where(BackgroundJob.dataset_id.in_([d.id for d in datasets]))
                .order_by(BackgroundJob.created_at.desc())
            )
        )
        .scalars()
        .all()
    )
    latest_by_ds: dict[UUID, BackgroundJob] = {}
    for j in jobs:
        if j.dataset_id and j.dataset_id not in latest_by_ds:
            latest_by_ds[j.dataset_id] = j
    return [_serialize_dataset(d, latest_by_ds.get(d.id)) for d in datasets]


@router.post("/upload", status_code=status.HTTP_202_ACCEPTED)
async def upload_dataset_endpoint(
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    name: str = Form(default=""),
    domain: str = Form(default="general"),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(UserRole.ADMIN, UserRole.OPERATOR)),
) -> dict[str, Any]:
    raw_name = file.filename or "dataset.txt"
    safe_name = sanitize_filename(raw_name)
    if not safe_name.lower().endswith(ALLOWED_EXTENSIONS):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unsupported file type. Allowed: {', '.join(ALLOWED_EXTENSIONS)}",
        )

    body = await file.read()
    if not body:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="File is empty.")
    if len(body) > MAX_UPLOAD_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=f"File exceeds {MAX_UPLOAD_BYTES // (1024 * 1024)} MB limit.",
        )

    ds_id = uuid4()
    raw_key = f"uploads/{ds_id}/{safe_name}"
    content_type = file.content_type or "text/plain"
    storage = get_storage_service()
    try:
        upload_meta = await storage.put_bytes(raw_key, body, content_type=content_type)
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=f"Neon Object Storage upload failed: {type(exc).__name__}",
        ) from exc

    dataset = Dataset(
        id=ds_id,
        name=(name.strip() or raw_name)[:200],
        filename=safe_name,
        content_type=content_type,
        domain=(domain.strip().lower() or "general")[:80],
        source_type="upload",
        raw_object_key=upload_meta["key"],
        sha256=upload_meta["sha256"],
        byte_size=len(body),
        schema_summary={},
        status="QUEUED",
        created_by=current_user.email,
    )
    db.add(dataset)
    await db.flush()
    job = await enqueue_dataset_ingestion(db, dataset=dataset)
    await record_audit_log(
        db,
        actor_type=ActorType.HUMAN,
        actor_id=current_user.email,
        action="DATASET_UPLOADED",
        entity_type="dataset",
        entity_id=str(dataset.id),
        details={"filename": safe_name, "bytes": len(body), "job_id": str(job.id), "key": raw_key},
    )
    await db.commit()
    await db.refresh(dataset)

    # Trigger background processing immediately after response returns (serverless-safe via FastAPI)
    background_tasks.add_task(process_dataset_job, job.id)
    return _serialize_dataset(dataset, job)


@router.post("/inline", status_code=status.HTTP_202_ACCEPTED)
async def inline_dataset_endpoint(
    payload: InlineDatasetRequest,
    background_tasks: BackgroundTasks,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(UserRole.ADMIN, UserRole.OPERATOR)),
) -> dict[str, Any]:
    ext = {"json": "json", "csv": "csv", "tsv": "tsv"}.get(payload.format, "txt")
    ct = {
        "json": "application/json",
        "csv": "text/csv",
        "tsv": "text/tab-separated-values",
    }.get(payload.format, "text/plain")
    body = payload.content.encode("utf-8")
    ds_id = uuid4()
    safe_name = sanitize_filename(f"{payload.name}.{ext}")
    raw_key = f"uploads/{ds_id}/{safe_name}"

    storage = get_storage_service()
    try:
        upload_meta = await storage.put_bytes(raw_key, body, content_type=ct)
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=f"Neon Object Storage upload failed: {type(exc).__name__}",
        ) from exc

    dataset = Dataset(
        id=ds_id,
        name=payload.name.strip()[:200],
        filename=safe_name,
        content_type=ct,
        domain=(payload.domain.strip().lower() or "general")[:80],
        source_type="inline",
        raw_object_key=upload_meta["key"],
        sha256=upload_meta["sha256"] or hashlib.sha256(body).hexdigest(),
        byte_size=len(body),
        schema_summary={},
        status="QUEUED",
        created_by=current_user.email,
    )
    db.add(dataset)
    await db.flush()
    job = await enqueue_dataset_ingestion(db, dataset=dataset)
    await record_audit_log(
        db,
        actor_type=ActorType.HUMAN,
        actor_id=current_user.email,
        action="DATASET_ADDED_INLINE",
        entity_type="dataset",
        entity_id=str(dataset.id),
        details={"format": payload.format, "bytes": len(body), "job_id": str(job.id), "key": raw_key},
    )
    await db.commit()
    await db.refresh(dataset)

    background_tasks.add_task(process_dataset_job, job.id)
    return _serialize_dataset(dataset, job)


@router.get("/{dataset_id}")
async def get_dataset_endpoint(
    dataset_id: UUID,
    db: AsyncSession = Depends(get_db),
    _current_user: User = Depends(get_current_user),
) -> dict[str, Any]:
    dataset = (await db.execute(select(Dataset).where(Dataset.id == dataset_id))).scalar_one_or_none()
    if dataset is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Dataset not found.")
    job = (
        await db.execute(
            select(BackgroundJob)
            .where(BackgroundJob.dataset_id == dataset.id)
            .order_by(BackgroundJob.created_at.desc())
            .limit(1)
        )
    ).scalar_one_or_none()
    return _serialize_dataset(dataset, job)


@router.get("/{dataset_id}/url")
async def dataset_presigned_url_endpoint(
    dataset_id: UUID,
    db: AsyncSession = Depends(get_db),
    _current_user: User = Depends(get_current_user),
) -> dict[str, Any]:
    dataset = (await db.execute(select(Dataset).where(Dataset.id == dataset_id))).scalar_one_or_none()
    if dataset is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Dataset not found.")
    url = await get_storage_service().create_presigned_get_url(dataset.raw_object_key, expires_in=900)
    return {
        "dataset_id": str(dataset.id),
        "bucket": get_storage_service().bucket,
        "key": dataset.raw_object_key,
        "expires_in_seconds": 900,
        "url": url,
    }


@router.delete("/{dataset_id}")
async def delete_dataset_endpoint(
    dataset_id: UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(UserRole.ADMIN, UserRole.OPERATOR)),
) -> dict[str, Any]:
    dataset = (await db.execute(select(Dataset).where(Dataset.id == dataset_id))).scalar_one_or_none()
    if dataset is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Dataset not found.")

    storage = get_storage_service()
    for key in (dataset.raw_object_key, dataset.processed_object_key):
        if key:
            try:
                await storage.delete_object(key)
            except Exception:  # noqa: BLE001
                pass
    redis = get_redis_service()
    await redis.delete(redis.cache_key("dataset", str(dataset.id)))
    await db.delete(dataset)
    await record_audit_log(
        db,
        actor_type=ActorType.HUMAN,
        actor_id=current_user.email,
        action="DATASET_DELETED",
        entity_type="dataset",
        entity_id=str(dataset_id),
    )
    await db.commit()
    return {"deleted": True, "id": str(dataset_id)}
