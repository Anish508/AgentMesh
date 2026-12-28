"""LangGraph 3-agent collaboration orchestrator with Ed25519 signing and SSE streaming.

Designed specifically for Vercel Python serverless execution:
Instead of relying on fire-and-forget ``BackgroundTasks``, ``stream_task_execution``
executes the LangGraph ``StateGraph`` step-by-step inside an SSE response stream,
persisting every transition, signed message, output, verification result, and
reputation ledger event to PostgreSQL as it happens.
"""

import json
from collections.abc import AsyncGenerator
from datetime import UTC, datetime
from typing import Any, TypedDict
from uuid import UUID, uuid4

from fastapi import HTTPException, status
from langgraph.graph import END, START, StateGraph
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.agents.research_agent import run_research_agent
from app.agents.risk_analysis_agent import run_risk_analysis_agent
from app.agents.verification_agent import run_verification_agent
from app.core.config import get_settings
from app.core.crypto import canonical_message_bytes, derive_system_keypair, sign_message_bytes
from app.db.base import utc_now
from app.models.agent import Agent
from app.models.dataset import Dataset
from app.models.enums import ActorType, MessageType, TaskStatus, VerificationStatus
from app.models.task import AgentMessage, Task, TaskAssignment, TaskOutput, VerificationResult
from app.models.trust import AuditLog, ReputationEvent
from app.schemas.message import SignedMessageRequest
from app.schemas.orchestration import (
    ResearchOutput,
    RiskAnalysisOutput,
    TaskClassification,
    TaskCreateRequest,
    VerificationOutput,
)
from app.services.agent_service import invalidate_agent_cache
from app.services.audit_service import record_audit_log
from app.services.control_service import is_emergency_stop_active
from app.services.dataset_processor import (
    build_compact_task_context,
    build_prompt_only_context,
)
from app.services.discovery_service import select_best_agent_for_role
from app.services.llm.router import LLMRouter, get_llm_router
from app.services.message_service import verify_and_record_message
from app.services.redis_service import get_redis_service
from app.services.storage_service import get_storage_service
from app.services.trust_service import apply_reputation_event


class MeshGraphState(TypedDict, total=False):
    task_id: str
    task_description: str
    status: str
    dataset: dict[str, Any]
    dataset_source: str
    context_text: str
    valid_refs: list[str]
    numeric_stats: dict[str, Any]
    token_budget: dict[str, int]
    research_agent_id: str
    research_handle: str
    risk_agent_id: str
    risk_handle: str
    verification_agent_id: str
    verification_handle: str
    research_output: dict[str, Any]
    risk_output: dict[str, Any]
    verification_output: dict[str, Any]
    report_object_key: str | None
    reputation_updates: list[dict[str, Any]]
    error: str | None
    events: list[dict[str, Any]]


def _sse_event(event_type: str, data: dict[str, Any]) -> str:
    return f"event: {event_type}\ndata: {json.dumps(data, default=str)}\n\n"


async def _sign_and_send(
    db: AsyncSession,
    *,
    sender_id: UUID,
    sender_handle: str,
    receiver_id: UUID | None,
    task_id: UUID,
    message_type: MessageType,
    payload: dict[str, Any],
    correlation_id: str,
) -> AgentMessage:
    settings = get_settings()
    bundle = derive_system_keypair(settings.keystore_master_key, sender_handle)
    msg_id = f"msg-{uuid4().hex[:14]}"
    ts = datetime.now(UTC)
    canonical = canonical_message_bytes(
        message_id=msg_id,
        sender_agent_id=str(sender_id),
        receiver_agent_id=str(receiver_id) if receiver_id else None,
        task_id=str(task_id),
        message_type=message_type.value,
        payload=payload,
        timestamp=ts,
        correlation_id=correlation_id,
    )
    signature = sign_message_bytes(bundle.private_key_b64, canonical)
    req = SignedMessageRequest(
        message_id=msg_id,
        sender_agent_id=sender_id,
        receiver_agent_id=receiver_id,
        task_id=task_id,
        message_type=message_type,
        payload=payload,
        timestamp=ts,
        correlation_id=correlation_id,
        idempotency_key=f"orch:{task_id}:{msg_id}",
        signature=signature,
        signing_key_id=bundle.key_id,
    )
    return await verify_and_record_message(db, req, actual_signing_agent_id=sender_id)


async def create_task(
    db: AsyncSession,
    payload: TaskCreateRequest,
    *,
    actor_id: str,
    router: LLMRouter | None = None,
) -> Task:
    if await is_emergency_stop_active(db):
        raise HTTPException(
            status_code=status.HTTP_423_LOCKED,
            detail="Global emergency stop is active. New tasks are blocked until an admin resumes.",
        )

    if payload.idempotency_key:
        existing = (
            await db.execute(select(Task).where(Task.idempotency_key == payload.idempotency_key))
        ).scalar_one_or_none()
        if existing is not None:
            return existing

    # Optional Groq classification/capability extraction when capabilities omitted
    caps = [c.strip().lower() for c in payload.required_capabilities if c.strip()]
    domain = payload.domain.strip().lower()
    if not caps:
        llm = router or get_llm_router()
        try:
            classified, _ = await llm.generate_structured(
                operation="capability_extraction",
                system_prompt=(
                    "Classify the task and list 3-5 lowercase snake_case capabilities from: "
                    "supplier_research, evidence_extraction, dependency_mapping, risk_analysis, "
                    "impact_quantification, mitigation_planning, independent_verification, "
                    "calculation_audit, evidence_validation."
                ),
                user_prompt=f"Title: {payload.title}\nDescription: {payload.description}",
                schema=TaskClassification,
                db=db,
                max_tokens=1024,
                temperature=0.0,
            )
            caps = [c.strip().lower() for c in classified.required_capabilities if c.strip()]
            domain = classified.domain.strip().lower() or domain
        except Exception:  # noqa: BLE001 - deterministic fallback capability set if classifier offline
            caps = ["supplier_research", "risk_analysis", "independent_verification"]

    dataset_ref: str | None = None
    if payload.dataset_id is not None:
        ds = (
            await db.execute(select(Dataset).where(Dataset.id == payload.dataset_id))
        ).scalar_one_or_none()
        if ds is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Selected dataset not found.")
        if ds.status != "READY":
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Dataset is still {ds.status}. Wait until background processing completes.",
            )
        dataset_ref = f"dataset:{ds.id}"

    task = Task(
        title=payload.title,
        description=payload.description,
        domain=domain,
        status=TaskStatus.PENDING.value,
        required_capabilities=caps,
        required_permissions=[p.strip().lower() for p in payload.required_permissions],
        dataset_object_key=dataset_ref,
        idempotency_key=payload.idempotency_key,
        timeout_seconds=payload.timeout_seconds,
        max_retries=payload.max_retries,
        created_by=actor_id,
    )
    db.add(task)
    await db.flush()
    await record_audit_log(
        db,
        actor_type=ActorType.HUMAN,
        actor_id=actor_id,
        action="TASK_CREATED",
        entity_type="task",
        entity_id=str(task.id),
        task_id=task.id,
        details={"title": task.title, "capabilities": caps},
    )
    await db.commit()
    await db.refresh(task)
    await invalidate_agent_cache()
    return task


async def _check_halted(db: AsyncSession, task_id: UUID) -> str | None:
    if await is_emergency_stop_active(db):
        return "Global emergency stop is active."
    task = (await db.execute(select(Task).where(Task.id == task_id))).scalar_one_or_none()
    if task is None:
        return "Task was deleted."
    if task.status == TaskStatus.CANCELLED.value:
        return task.failure_reason or "Task was cancelled."
    return None


def build_collaboration_graph(
    *,
    db: AsyncSession,
    router: LLMRouter,
    task_id: UUID,
    correlation_id: str,
):
    """Construct the compiled LangGraph StateGraph for the 3-agent pipeline."""

    async def discover_node(state: MeshGraphState) -> dict[str, Any]:
        halted = await _check_halted(db, task_id)
        if halted:
            return {"status": TaskStatus.CANCELLED.value, "error": halted}

        task = (await db.execute(select(Task).where(Task.id == task_id))).scalar_one()
        task.status = TaskStatus.DISCOVERING.value
        task.updated_at = utc_now()
        await db.commit()

        chosen_ids: set[UUID] = set()
        research_cand, _ = await select_best_agent_for_role(
            db,
            required_capabilities=["supplier_research", "evidence_extraction"],
            required_permissions=["read_datasets", "submit_results"],
            exclude_agent_ids=chosen_ids,
        )
        if research_cand is None:
            return {
                "status": TaskStatus.FAILED.value,
                "error": "No eligible Research Agent discovered (check availability, keys, and permissions).",
            }
        chosen_ids.add(research_cand.agent_id)

        risk_cand, _ = await select_best_agent_for_role(
            db,
            required_capabilities=["risk_analysis", "impact_quantification"],
            required_permissions=["read_datasets", "submit_results"],
            exclude_agent_ids=chosen_ids,
        )
        if risk_cand is None:
            return {
                "status": TaskStatus.FAILED.value,
                "error": "No eligible Risk Analysis Agent discovered.",
            }
        chosen_ids.add(risk_cand.agent_id)

        verifier_cand, _ = await select_best_agent_for_role(
            db,
            required_capabilities=["independent_verification", "calculation_audit"],
            required_permissions=["verify_outputs", "submit_results"],
            exclude_agent_ids=chosen_ids,
        )
        if verifier_cand is None:
            return {
                "status": TaskStatus.FAILED.value,
                "error": "No eligible Verification Agent discovered.",
            }

        role_specs = [
            ("research", research_cand),
            ("risk_analysis", risk_cand),
            ("verification", verifier_cand),
        ]
        for role, cand in role_specs:
            existing = (
                await db.execute(
                    select(TaskAssignment).where(
                        TaskAssignment.task_id == task_id,
                        TaskAssignment.agent_id == cand.agent_id,
                        TaskAssignment.role == role,
                    )
                )
            ).scalar_one_or_none()
            if existing is None:
                db.add(
                    TaskAssignment(
                        task_id=task_id,
                        agent_id=cand.agent_id,
                        role=role,
                        discovery_score=cand.discovery_score,
                        score_breakdown={
                            "capability": cand.capability_match_score,
                            "reputation": cand.reputation_component,
                            "availability": cand.availability_component,
                            "permission": cand.permission_component,
                        },
                        selection_reason=cand.selection_reason,
                        status="assigned",
                    )
                )

        # Load dynamic user dataset (Neon Object Storage / Redis cache) or prompt-only context.
        # Zero static synthetic fixtures are ever substituted for user tasks.
        raw_ref = task.dataset_object_key or ""
        if raw_ref.startswith("dataset:"):
            ds_uuid = UUID(raw_ref.split(":", 1)[1])
            ds_row = (await db.execute(select(Dataset).where(Dataset.id == ds_uuid))).scalar_one_or_none()
            if ds_row is None or not ds_row.processed_object_key:
                return {
                    "status": TaskStatus.FAILED.value,
                    "error": "Attached dataset is missing or not yet processed.",
                }
            redis = get_redis_service()
            processed = await redis.get_json(redis.cache_key("dataset", str(ds_row.id)))
            if not isinstance(processed, dict):
                processed = await get_storage_service().get_json(ds_row.processed_object_key)
                await redis.set_json(redis.cache_key("dataset", str(ds_row.id)), processed, ttl_seconds=1800)
            built = build_compact_task_context(processed, query=state["task_description"])
            dataset = built["sku_dataset"] if built["is_sku_dataset"] and built["sku_dataset"] else processed
            source = f"neon-storage:{ds_row.raw_object_key}"
        else:
            built = build_prompt_only_context(state["task_description"])
            dataset = {}
            source = "task-prompt-only"

        token_budget = {
            "raw_tokens_estimate": int(built["raw_tokens_estimate"]),
            "compact_tokens_estimate": int(built["compact_tokens_estimate"]),
        }

        task.status = TaskStatus.ASSIGNED.value
        task.dataset_object_key = source
        task.updated_at = utc_now()
        await record_audit_log(
            db,
            actor_type=ActorType.SYSTEM,
            actor_id="discovery-engine",
            action="AGENTS_ASSIGNED",
            entity_type="task",
            entity_id=str(task_id),
            task_id=task_id,
            details={
                "agents": {r: {"handle": c.handle, "score": c.discovery_score} for r, c in role_specs},
                "dataset_source": source,
                "token_budget": token_budget,
            },
        )
        await db.commit()

        return {
            "status": TaskStatus.ASSIGNED.value,
            "dataset": dataset,
            "dataset_source": source,
            "context_text": built["context_text"],
            "valid_refs": built["valid_refs"],
            "numeric_stats": built["numeric_stats"],
            "token_budget": token_budget,
            "research_agent_id": str(research_cand.agent_id),
            "research_handle": research_cand.handle,
            "risk_agent_id": str(risk_cand.agent_id),
            "risk_handle": risk_cand.handle,
            "verification_agent_id": str(verifier_cand.agent_id),
            "verification_handle": verifier_cand.handle,
            "events": [
                {
                    "type": "discovery",
                    "assignments": [
                        {
                            "role": r,
                            "agent_id": str(c.agent_id),
                            "handle": c.handle,
                            "name": c.name,
                            "score": c.discovery_score,
                            "reason": c.selection_reason,
                        }
                        for r, c in role_specs
                    ],
                    "dataset_source": source,
                    "token_budget": token_budget,
                }
            ],
        }

    async def research_node(state: MeshGraphState) -> dict[str, Any]:
        halted = await _check_halted(db, task_id)
        if halted:
            return {"status": TaskStatus.CANCELLED.value, "error": halted}

        task = (await db.execute(select(Task).where(Task.id == task_id))).scalar_one()
        task.status = TaskStatus.IN_PROGRESS.value
        task.updated_at = utc_now()
        await db.commit()

        r_id = UUID(state["research_agent_id"])
        r_handle = state["research_handle"]
        output, llm_meta = await run_research_agent(
            router=router,
            task_description=state["task_description"],
            dataset=state["dataset"],
            context_text=state.get("context_text"),
            valid_refs=state.get("valid_refs"),
            db=db,
            agent_id=r_id,
            task_id=task_id,
        )
        out_dict = output.model_dump()
        db.add(
            TaskOutput(
                task_id=task_id,
                agent_id=r_id,
                agent_role="research",
                output_json=out_dict,
                schema_valid=True,
            )
        )
        await _sign_and_send(
            db,
            sender_id=r_id,
            sender_handle=r_handle,
            receiver_id=UUID(state["risk_agent_id"]),
            task_id=task_id,
            message_type=MessageType.TASK_RESULT,
            payload={"role": "research", "summary": output.summary, "evidence_refs": output.evidence_refs},
            correlation_id=correlation_id,
        )
        return {
            "research_output": out_dict,
            "events": [
                {
                    "type": "agent_output",
                    "role": "research",
                    "agent_handle": r_handle,
                    "provider": llm_meta.provider,
                    "model": llm_meta.model,
                    "latency_ms": llm_meta.latency_ms,
                    "output": out_dict,
                }
            ],
        }

    async def risk_node(state: MeshGraphState) -> dict[str, Any]:
        halted = await _check_halted(db, task_id)
        if halted:
            return {"status": TaskStatus.CANCELLED.value, "error": halted}

        risk_id = UUID(state["risk_agent_id"])
        risk_handle = state["risk_handle"]
        research_obj = ResearchOutput.model_validate(state["research_output"])
        output, llm_meta = await run_risk_analysis_agent(
            router=router,
            task_description=state["task_description"],
            dataset=state["dataset"],
            research=research_obj,
            numeric_stats=state.get("numeric_stats"),
            valid_refs=state.get("valid_refs"),
            db=db,
            agent_id=risk_id,
            task_id=task_id,
        )
        out_dict = output.model_dump()
        db.add(
            TaskOutput(
                task_id=task_id,
                agent_id=risk_id,
                agent_role="risk_analysis",
                output_json=out_dict,
                schema_valid=True,
            )
        )
        await _sign_and_send(
            db,
            sender_id=risk_id,
            sender_handle=risk_handle,
            receiver_id=UUID(state["verification_agent_id"]),
            task_id=task_id,
            message_type=MessageType.VERIFICATION_REQUEST,
            payload={
                "role": "risk_analysis",
                "overall_severity": output.overall_severity,
                "total_revenue_at_risk_usd": output.total_revenue_at_risk_usd,
            },
            correlation_id=correlation_id,
        )
        return {
            "risk_output": out_dict,
            "events": [
                {
                    "type": "agent_output",
                    "role": "risk_analysis",
                    "agent_handle": risk_handle,
                    "provider": llm_meta.provider,
                    "model": llm_meta.model,
                    "latency_ms": llm_meta.latency_ms,
                    "output": out_dict,
                }
            ],
        }

    async def verify_node(state: MeshGraphState) -> dict[str, Any]:
        halted = await _check_halted(db, task_id)
        if halted:
            return {"status": TaskStatus.CANCELLED.value, "error": halted}

        task = (await db.execute(select(Task).where(Task.id == task_id))).scalar_one()
        task.status = TaskStatus.VERIFYING.value
        task.updated_at = utc_now()
        await db.commit()

        v_id = UUID(state["verification_agent_id"])
        v_handle = state["verification_handle"]
        research_obj = ResearchOutput.model_validate(state["research_output"])
        risk_obj = RiskAnalysisOutput.model_validate(state["risk_output"])

        verification: VerificationOutput = await run_verification_agent(
            router=router,
            task_description=state["task_description"],
            dataset=state["dataset"],
            research=research_obj,
            risk=risk_obj,
            valid_refs_override=state.get("valid_refs"),
            numeric_stats=state.get("numeric_stats"),
            db=db,
            agent_id=v_id,
            task_id=task_id,
        )
        v_dict = verification.model_dump()
        ver_row = VerificationResult(
            task_id=task_id,
            verifier_agent_id=v_id,
            target_agent_id=UUID(state["risk_agent_id"]),
            status=verification.status,
            passed_checks=[c.model_dump() for c in verification.passed_checks],
            failed_checks=[c.model_dump() for c in verification.failed_checks],
            evidence_refs=verification.evidence_refs,
            required_corrections=verification.required_corrections,
            deterministic_score=verification.deterministic_score,
            llm_notes=verification.llm_notes,
        )
        db.add(ver_row)
        await db.flush()

        await _sign_and_send(
            db,
            sender_id=v_id,
            sender_handle=v_handle,
            receiver_id=None,
            task_id=task_id,
            message_type=MessageType.VERIFICATION_RESULT,
            payload={"status": verification.status, "deterministic_score": verification.deterministic_score},
            correlation_id=correlation_id,
        )

        # Idempotent reputation ledger updates
        event_type = (
            "VERIFIED_SUCCESS"
            if verification.status == VerificationStatus.PASSED.value
            else "VERIFICATION_FAILED"
        )
        rep_updates: list[dict[str, Any]] = []
        for role_label, aid_str in [
            ("research", state["research_agent_id"]),
            ("risk_analysis", state["risk_agent_id"]),
            ("verification", state["verification_agent_id"]),
        ]:
            aid = UUID(aid_str)
            rep_ev = await apply_reputation_event(
                db,
                agent_id=aid,
                event_type=event_type if role_label != "verification" else "VERIFIED_SUCCESS",
                explanation=f"Task {task_id} ({role_label}) ended with verification {verification.status}.",
                idempotency_key=f"task:{task_id}:agent:{aid}:role:{role_label}",
                task_id=task_id,
                verification_result_id=ver_row.id,
            )
            rep_updates.append(
                {
                    "agent_id": str(aid),
                    "role": role_label,
                    "previous_score": rep_ev.previous_score,
                    "delta": rep_ev.delta,
                    "new_score": rep_ev.new_score,
                    "event_type": rep_ev.event_type,
                }
            )

        final_report = {
            "task_id": str(task_id),
            "dataset_source": state.get("dataset_source"),
            "token_budget": state.get("token_budget"),
            "verification_status": verification.status,
            "deterministic_score": verification.deterministic_score,
            "research": state["research_output"],
            "risk_analysis": state["risk_output"],
            "verification": v_dict,
            "reputation_updates": rep_updates,
            "generated_at": utc_now().isoformat(),
        }

        # Persist final report to Neon Object Storage when reachable
        report_key: str | None = f"reports/task-{task_id}.json"
        try:
            await get_storage_service().put_json(report_key, final_report)
        except Exception:  # noqa: BLE001 - local DNS fallback; DB holds canonical final_report
            report_key = None

        task.status = (
            TaskStatus.COMPLETED.value
            if verification.status == VerificationStatus.PASSED.value
            else TaskStatus.FAILED.value
        )
        task.final_report = final_report
        task.report_object_key = report_key
        task.completed_at = utc_now()
        task.updated_at = utc_now()
        await record_audit_log(
            db,
            actor_type=ActorType.SYSTEM,
            actor_id="orchestrator",
            action=f"TASK_{task.status}",
            entity_type="task",
            entity_id=str(task_id),
            task_id=task_id,
            details={"verification_score": verification.deterministic_score, "report_object_key": report_key},
        )
        await db.commit()
        await invalidate_agent_cache()

        return {
            "status": task.status,
            "verification_output": v_dict,
            "report_object_key": report_key,
            "reputation_updates": rep_updates,
            "events": [
                {"type": "verification", "verification": v_dict},
                {"type": "reputation", "updates": rep_updates},
                {"type": "completed", "status": task.status, "final_report": final_report},
            ],
        }

    def _route_after_step(state: MeshGraphState) -> str:
        if state.get("status") in (TaskStatus.FAILED.value, TaskStatus.CANCELLED.value):
            return "halt"
        return "next"

    graph = StateGraph(MeshGraphState)
    graph.add_node("discover", discover_node)
    graph.add_node("research", research_node)
    graph.add_node("risk", risk_node)
    graph.add_node("verify", verify_node)
    graph.add_edge(START, "discover")
    graph.add_conditional_edges("discover", _route_after_step, {"next": "research", "halt": END})
    graph.add_conditional_edges("research", _route_after_step, {"next": "risk", "halt": END})
    graph.add_conditional_edges("risk", _route_after_step, {"next": "verify", "halt": END})
    graph.add_edge("verify", END)
    return graph.compile()


async def stream_task_execution(
    db: AsyncSession,
    task_id: UUID,
    *,
    router: LLMRouter | None = None,
) -> AsyncGenerator[str, None]:
    """Execute the LangGraph workflow and yield live SSE frames."""
    task = (await db.execute(select(Task).where(Task.id == task_id))).scalar_one_or_none()
    if task is None:
        yield _sse_event("error", {"detail": "Task not found."})
        return

    if task.status in (TaskStatus.COMPLETED.value, TaskStatus.FAILED.value, TaskStatus.CANCELLED.value):
        yield _sse_event(
            "completed",
            {"task_id": str(task.id), "status": task.status, "final_report": task.final_report},
        )
        return

    llm = router or get_llm_router()
    correlation_id = f"corr-{uuid4().hex[:12]}"
    compiled = build_collaboration_graph(db=db, router=llm, task_id=task.id, correlation_id=correlation_id)
    yield _sse_event(
        "status", {"task_id": str(task.id), "status": "STARTING", "correlation_id": correlation_id}
    )

    initial_state: MeshGraphState = {
        "task_id": str(task.id),
        "task_description": f"{task.title}\n{task.description}",
        "status": task.status,
    }
    try:
        async for step in compiled.astream(initial_state, stream_mode="updates"):
            for node_name, delta in step.items():
                if not isinstance(delta, dict):
                    continue
                if delta.get("status"):
                    yield _sse_event("status", {"node": node_name, "status": delta["status"]})
                if delta.get("error"):
                    task_row = (await db.execute(select(Task).where(Task.id == task.id))).scalar_one_or_none()
                    if task_row and task_row.status not in (
                        TaskStatus.CANCELLED.value,
                        TaskStatus.COMPLETED.value,
                    ):
                        task_row.status = delta.get("status", TaskStatus.FAILED.value)
                        task_row.failure_reason = str(delta["error"])
                        task_row.completed_at = utc_now()
                        await db.commit()
                    yield _sse_event(
                        "error",
                        {"node": node_name, "status": delta.get("status"), "detail": delta["error"]},
                    )
                for ev in delta.get("events", []):
                    yield _sse_event(ev["type"], ev)
    except Exception as exc:  # noqa: BLE001
        task_row = (await db.execute(select(Task).where(Task.id == task.id))).scalar_one_or_none()
        if task_row and task_row.status != TaskStatus.CANCELLED.value:
            task_row.status = TaskStatus.FAILED.value
            task_row.failure_reason = f"{type(exc).__name__}: {exc}"
            task_row.completed_at = utc_now()
            await record_audit_log(
                db,
                actor_type=ActorType.SYSTEM,
                actor_id="orchestrator",
                action="TASK_FAILED",
                entity_type="task",
                entity_id=str(task_id),
                task_id=task_id,
                details={"error": str(exc)},
            )
            await db.commit()
        yield _sse_event("error", {"status": "FAILED", "detail": f"{type(exc).__name__}: {exc}"})


async def get_task_execution_timeline(db: AsyncSession, task_id: UUID) -> dict[str, Any]:
    task = (await db.execute(select(Task).where(Task.id == task_id))).scalar_one_or_none()
    if task is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Task not found.")

    assignments = list(
        (await db.execute(select(TaskAssignment).where(TaskAssignment.task_id == task_id))).scalars().all()
    )
    agents_map: dict[UUID, Agent] = {}
    if assignments:
        rows = (
            (await db.execute(select(Agent).where(Agent.id.in_([a.agent_id for a in assignments]))))
            .scalars()
            .all()
        )
        agents_map = {a.id: a for a in rows}

    messages = list(
        (
            await db.execute(
                select(AgentMessage)
                .where(AgentMessage.task_id == task_id)
                .order_by(AgentMessage.timestamp.asc())
            )
        )
        .scalars()
        .all()
    )
    outputs = list(
        (
            await db.execute(
                select(TaskOutput).where(TaskOutput.task_id == task_id).order_by(TaskOutput.created_at.asc())
            )
        )
        .scalars()
        .all()
    )
    verifications = list(
        (
            await db.execute(
                select(VerificationResult)
                .where(VerificationResult.task_id == task_id)
                .order_by(VerificationResult.created_at.asc())
            )
        )
        .scalars()
        .all()
    )
    rep_events = list(
        (
            await db.execute(
                select(ReputationEvent)
                .where(ReputationEvent.task_id == task_id)
                .order_by(ReputationEvent.created_at.asc())
            )
        )
        .scalars()
        .all()
    )
    audits = list(
        (
            await db.execute(
                select(AuditLog).where(AuditLog.task_id == task_id).order_by(AuditLog.created_at.asc())
            )
        )
        .scalars()
        .all()
    )

    return {
        "task": {
            "id": str(task.id),
            "title": task.title,
            "description": task.description,
            "domain": task.domain,
            "status": task.status,
            "required_capabilities": task.required_capabilities,
            "required_permissions": task.required_permissions,
            "dataset_object_key": task.dataset_object_key,
            "report_object_key": task.report_object_key,
            "final_report": task.final_report,
            "failure_reason": task.failure_reason,
            "created_at": task.created_at,
            "completed_at": task.completed_at,
        },
        "assignments": [
            {
                "agent_id": str(a.agent_id),
                "handle": agents_map[a.agent_id].handle if a.agent_id in agents_map else None,
                "name": agents_map[a.agent_id].name if a.agent_id in agents_map else None,
                "role": a.role,
                "discovery_score": a.discovery_score,
                "score_breakdown": a.score_breakdown,
                "selection_reason": a.selection_reason,
                "status": a.status,
                "assigned_at": a.assigned_at,
            }
            for a in assignments
        ],
        "messages": [
            {
                "message_id": m.message_id,
                "sender_agent_id": str(m.sender_agent_id),
                "receiver_agent_id": str(m.receiver_agent_id) if m.receiver_agent_id else None,
                "message_type": m.message_type,
                "payload": m.payload,
                "timestamp": m.timestamp,
                "signing_key_id": m.signing_key_id,
                "signature_verified": m.signature_verified,
                "rejected_reason": m.rejected_reason,
            }
            for m in messages
        ],
        "outputs": [
            {
                "agent_id": str(o.agent_id),
                "agent_role": o.agent_role,
                "output_json": o.output_json,
                "schema_valid": o.schema_valid,
                "created_at": o.created_at,
            }
            for o in outputs
        ],
        "verifications": [
            {
                "id": str(v.id),
                "status": v.status,
                "deterministic_score": v.deterministic_score,
                "passed_checks": v.passed_checks,
                "failed_checks": v.failed_checks,
                "evidence_refs": v.evidence_refs,
                "required_corrections": v.required_corrections,
                "llm_notes": v.llm_notes,
                "created_at": v.created_at,
            }
            for v in verifications
        ],
        "reputation_events": [
            {
                "agent_id": str(r.agent_id),
                "previous_score": r.previous_score,
                "delta": r.delta,
                "new_score": r.new_score,
                "event_type": r.event_type,
                "explanation": r.explanation,
                "created_at": r.created_at,
            }
            for r in rep_events
        ],
        "audit_logs": [
            {
                "actor_type": a.actor_type,
                "actor_id": a.actor_id,
                "action": a.action,
                "entity_type": a.entity_type,
                "details": a.details,
                "created_at": a.created_at,
            }
            for a in audits
        ],
    }
