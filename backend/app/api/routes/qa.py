"""Ask Data Q&A endpoints: persistent threads, fast Groq Q&A, citation lookup, and export."""

from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import JSONResponse, PlainTextResponse
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import get_current_user, require_roles
from app.db.session import get_db
from app.models.dataset import Dataset
from app.models.enums import UserRole
from app.models.qa import QAMessage, QAThread
from app.models.system import User
from app.models.task import Task
from app.services.qa_service import (
    ask_dataset_question,
    load_processed_dataset,
    record_deep_analysis_message,
    serialize_qa_message,
    serialize_qa_thread,
)
from app.services.qa_verifier import (
    format_qa_markdown_export,
    generate_suggested_questions,
    lookup_chunk,
)

router = APIRouter(prefix="/api/qa", tags=["Ask Data Q&A"])


class CreateThreadRequest(BaseModel):
    dataset_id: UUID
    title: str | None = Field(default=None, max_length=160)


class AskQuestionRequest(BaseModel):
    question: str = Field(..., min_length=3, max_length=1500)


class AttachDeepTaskRequest(BaseModel):
    question: str = Field(..., min_length=3, max_length=1500)
    task_id: UUID


@router.get("/threads")
async def list_threads_endpoint(
    dataset_id: UUID | None = Query(default=None),
    limit: int = Query(default=40, ge=1, le=100),
    db: AsyncSession = Depends(get_db),
    _current_user: User = Depends(get_current_user),
) -> list[dict[str, Any]]:
    stmt = select(QAThread).order_by(QAThread.updated_at.desc()).limit(limit)
    if dataset_id is not None:
        stmt = stmt.where(QAThread.dataset_id == dataset_id)
    threads = (await db.execute(stmt)).scalars().all()
    if not threads:
        return []
    ds_ids = list({t.dataset_id for t in threads})
    ds_rows = (await db.execute(select(Dataset).where(Dataset.id.in_(ds_ids)))).scalars().all()
    ds_names = {d.id: d.name for d in ds_rows}
    return [serialize_qa_thread(t, ds_names.get(t.dataset_id)) for t in threads]


@router.post("/threads", status_code=status.HTTP_201_CREATED)
async def create_thread_endpoint(
    payload: CreateThreadRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(UserRole.ADMIN, UserRole.OPERATOR)),
) -> dict[str, Any]:
    ds, processed = await load_processed_dataset(db, payload.dataset_id)
    thread = QAThread(
        dataset_id=ds.id,
        title=(payload.title or f"New conversation · {ds.name}")[:200],
        created_by=current_user.email,
    )
    db.add(thread)
    await db.commit()
    await db.refresh(thread)
    return {
        **serialize_qa_thread(thread, ds.name),
        "messages": [],
        "suggested_questions": generate_suggested_questions(processed),
    }


@router.get("/threads/{thread_id}")
async def get_thread_endpoint(
    thread_id: UUID,
    db: AsyncSession = Depends(get_db),
    _current_user: User = Depends(get_current_user),
) -> dict[str, Any]:
    thread = (await db.execute(select(QAThread).where(QAThread.id == thread_id))).scalar_one_or_none()
    if thread is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Q&A thread not found.")
    ds, processed = await load_processed_dataset(db, thread.dataset_id)
    msgs = (
        (
            await db.execute(
                select(QAMessage)
                .where(QAMessage.thread_id == thread.id)
                .order_by(QAMessage.created_at.asc())
            )
        )
        .scalars()
        .all()
    )
    return {
        **serialize_qa_thread(thread, ds.name),
        "dataset_domain": ds.domain,
        "dataset_rows": ds.row_count,
        "messages": [serialize_qa_message(m) for m in msgs],
        "suggested_questions": generate_suggested_questions(processed),
    }


@router.delete("/threads/{thread_id}")
async def delete_thread_endpoint(
    thread_id: UUID,
    db: AsyncSession = Depends(get_db),
    _current_user: User = Depends(require_roles(UserRole.ADMIN, UserRole.OPERATOR)),
) -> dict[str, Any]:
    thread = (await db.execute(select(QAThread).where(QAThread.id == thread_id))).scalar_one_or_none()
    if thread is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Q&A thread not found.")
    await db.delete(thread)
    await db.commit()
    return {"deleted": True, "id": str(thread_id)}


@router.post("/threads/{thread_id}/ask")
async def ask_question_endpoint(
    thread_id: UUID,
    payload: AskQuestionRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(UserRole.ADMIN, UserRole.OPERATOR)),
) -> dict[str, Any]:
    thread = (await db.execute(select(QAThread).where(QAThread.id == thread_id))).scalar_one_or_none()
    if thread is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Q&A thread not found.")
    user_msg, assistant_msg = await ask_dataset_question(
        db,
        thread=thread,
        question=payload.question,
        actor_id=current_user.email,
    )
    return {
        "thread_title": thread.title,
        "user_message": serialize_qa_message(user_msg),
        "assistant_message": serialize_qa_message(assistant_msg),
    }


@router.post("/threads/{thread_id}/attach-deep-task")
async def attach_deep_task_endpoint(
    thread_id: UUID,
    payload: AttachDeepTaskRequest,
    db: AsyncSession = Depends(get_db),
    _current_user: User = Depends(require_roles(UserRole.ADMIN, UserRole.OPERATOR)),
) -> dict[str, Any]:
    thread = (await db.execute(select(QAThread).where(QAThread.id == thread_id))).scalar_one_or_none()
    if thread is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Q&A thread not found.")
    task = (await db.execute(select(Task).where(Task.id == payload.task_id))).scalar_one_or_none()
    if task is None or not task.final_report:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Completed task report not found.")
    msg = await record_deep_analysis_message(
        db,
        thread_id=thread.id,
        question=payload.question,
        task_id=task.id,
        final_report=task.final_report,
    )
    return serialize_qa_message(msg)


@router.get("/datasets/{dataset_id}/suggested")
async def suggested_questions_endpoint(
    dataset_id: UUID,
    db: AsyncSession = Depends(get_db),
    _current_user: User = Depends(get_current_user),
) -> dict[str, Any]:
    ds, processed = await load_processed_dataset(db, dataset_id)
    return {
        "dataset_id": str(ds.id),
        "dataset_name": ds.name,
        "suggested_questions": generate_suggested_questions(processed),
    }


@router.get("/datasets/{dataset_id}/ref/{ref_id}")
async def citation_lookup_endpoint(
    dataset_id: UUID,
    ref_id: str,
    db: AsyncSession = Depends(get_db),
    _current_user: User = Depends(get_current_user),
) -> dict[str, Any]:
    ds, processed = await load_processed_dataset(db, dataset_id)
    found = lookup_chunk(processed, ref_id)
    if found is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Citation '{ref_id}' not found.")
    return {"dataset_id": str(ds.id), "dataset_name": ds.name, **found}


@router.get("/threads/{thread_id}/export")
async def export_thread_endpoint(
    thread_id: UUID,
    export_format: str = Query(default="markdown", alias="format", pattern="^(markdown|json)$"),
    db: AsyncSession = Depends(get_db),
    _current_user: User = Depends(get_current_user),
) -> Any:
    thread = (await db.execute(select(QAThread).where(QAThread.id == thread_id))).scalar_one_or_none()
    if thread is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Q&A thread not found.")
    ds = (await db.execute(select(Dataset).where(Dataset.id == thread.dataset_id))).scalar_one_or_none()
    msgs = (
        (
            await db.execute(
                select(QAMessage)
                .where(QAMessage.thread_id == thread.id)
                .order_by(QAMessage.created_at.asc())
            )
        )
        .scalars()
        .all()
    )
    serialized = [serialize_qa_message(m) for m in msgs]
    if export_format == "json":
        return JSONResponse(
            content={
                "thread": serialize_qa_thread(thread, ds.name if ds else None),
                "messages": serialized,
            }
        )
    md = format_qa_markdown_export(
        thread_title=thread.title,
        dataset_name=ds.name if ds else str(thread.dataset_id),
        messages=serialized,
    )
    return PlainTextResponse(content=md, media_type="text/markdown; charset=utf-8")
