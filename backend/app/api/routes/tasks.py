"""Task creation, SSE execution streaming, timeline inspection, and cancellation routes."""

from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import get_current_user, require_roles
from app.db.session import get_db
from app.models.enums import UserRole
from app.models.system import User
from app.models.task import Task
from app.schemas.orchestration import TaskCreateRequest, TaskResponse
from app.services.control_service import cancel_task
from app.services.orchestrator_service import (
    create_task,
    get_task_execution_timeline,
    stream_task_execution,
)

router = APIRouter(prefix="/api/tasks", tags=["Tasks"])


class CancelTaskRequest(BaseModel):
    reason: str = Field(default="Cancelled by human operator", min_length=3, max_length=400)


def _to_response(t: Task) -> TaskResponse:
    return TaskResponse(
        id=t.id,
        title=t.title,
        description=t.description,
        domain=t.domain,
        status=t.status,
        required_capabilities=list(t.required_capabilities or []),
        required_permissions=list(t.required_permissions or []),
        dataset_object_key=t.dataset_object_key,
        report_object_key=t.report_object_key,
        final_report=t.final_report,
        failure_reason=t.failure_reason,
        created_by=t.created_by,
        created_at=t.created_at,
        updated_at=t.updated_at,
        completed_at=t.completed_at,
    )


@router.post("", response_model=TaskResponse, status_code=status.HTTP_201_CREATED)
async def create_task_endpoint(
    payload: TaskCreateRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(UserRole.ADMIN, UserRole.OPERATOR)),
) -> TaskResponse:
    task = await create_task(db, payload, actor_id=current_user.email)
    return _to_response(task)


@router.get("", response_model=list[TaskResponse])
async def list_tasks_endpoint(
    limit: int = Query(default=30, ge=1, le=100),
    db: AsyncSession = Depends(get_db),
    _current_user: User = Depends(get_current_user),
) -> list[TaskResponse]:
    rows = (await db.execute(select(Task).order_by(Task.created_at.desc()).limit(limit))).scalars().all()
    return [_to_response(t) for t in rows]


@router.get("/{task_id}", response_model=TaskResponse)
async def get_task_endpoint(
    task_id: UUID,
    db: AsyncSession = Depends(get_db),
    _current_user: User = Depends(get_current_user),
) -> TaskResponse:
    task = (await db.execute(select(Task).where(Task.id == task_id))).scalar_one_or_none()
    if task is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Task not found.")
    return _to_response(task)


@router.get("/{task_id}/execution")
async def get_execution_endpoint(
    task_id: UUID,
    db: AsyncSession = Depends(get_db),
    _current_user: User = Depends(get_current_user),
) -> dict:
    return await get_task_execution_timeline(db, task_id)


@router.post("/{task_id}/run")
async def run_task_sse(
    task_id: UUID,
    db: AsyncSession = Depends(get_db),
    _current_user: User = Depends(require_roles(UserRole.ADMIN, UserRole.OPERATOR)),
) -> StreamingResponse:
    """Execute the LangGraph 3-agent collaboration workflow streaming live SSE frames."""
    return StreamingResponse(
        stream_task_execution(db, task_id),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@router.get("/{task_id}/stream")
async def stream_task_sse(
    task_id: UUID,
    db: AsyncSession = Depends(get_db),
    _current_user: User = Depends(get_current_user),
) -> StreamingResponse:
    """GET SSE alias so standard EventSource clients can attach as well."""
    return StreamingResponse(
        stream_task_execution(db, task_id),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@router.post("/{task_id}/cancel", response_model=TaskResponse)
async def cancel_task_endpoint(
    task_id: UUID,
    payload: CancelTaskRequest = CancelTaskRequest(),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(UserRole.ADMIN, UserRole.OPERATOR)),
) -> TaskResponse:
    task = await cancel_task(db, task_id, reason=payload.reason, actor_id=current_user.email)
    return _to_response(task)
