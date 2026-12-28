"""Fast Q&A service over user datasets with rolling 3-turn memory and deterministic checks."""

from typing import Any
from uuid import UUID

from fastapi import HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.base import utc_now
from app.models.dataset import Dataset
from app.models.enums import ActorType
from app.models.qa import QAMessage, QAThread
from app.services.audit_service import record_audit_log
from app.services.dataset_processor import build_compact_task_context
from app.services.llm.router import LLMRouter, get_llm_router
from app.services.qa_verifier import cross_check_row_values, split_evidence_refs
from app.services.redis_service import get_redis_service
from app.services.storage_service import get_storage_service


class QATakeaway(BaseModel):
    point: str
    evidence_ref: str = ""


class QAMetric(BaseModel):
    metric: str
    value: str
    unit: str = ""
    evidence_ref: str = ""


class QAAnswerPayload(BaseModel):
    direct_answer: str = Field(
        description="2-3 clear plain-English sentences answering the user's business question directly."
    )
    key_takeaways: list[QATakeaway] = Field(default_factory=list, max_length=5)
    key_metrics: list[QAMetric] = Field(default_factory=list, max_length=6)
    evidence_refs: list[str] = Field(default_factory=list)
    recommendations: list[str] = Field(default_factory=list, max_length=4)
    uncertainties: list[str] = Field(default_factory=list, max_length=3)


QA_SYSTEM_PROMPT = (
    "You are AgentMesh Ask Data, a clear business analyst answering questions ONLY from the "
    "provided dataset records and summary stats. Write direct_answer in plain, readable English "
    "(2-3 sentences). Copy exact numbers and exact record IDs from [ref] tags—NEVER swap a value "
    "from one row onto another row's ID. Strip square brackets in evidence_ref fields. "
    "State clearly if data is missing. Return concise JSON."
)


async def load_processed_dataset(db: AsyncSession, dataset_id: UUID) -> tuple[Dataset, dict[str, Any]]:
    ds = (await db.execute(select(Dataset).where(Dataset.id == dataset_id))).scalar_one_or_none()
    if ds is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Dataset not found.")
    if ds.status != "READY" or not ds.processed_object_key:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Dataset is currently {ds.status}. Wait until background ingestion finishes.",
        )

    redis = get_redis_service()
    ckey = redis.cache_key("dataset", str(ds.id))
    cached = await redis.get_json(ckey)
    if isinstance(cached, dict) and "chunks" in cached:
        return ds, cached

    processed = await get_storage_service().get_json(ds.processed_object_key)
    await redis.set_json(ckey, processed, ttl_seconds=1800)
    return ds, processed


def _build_rolling_memory(prior_messages: list[QAMessage], max_turns: int = 3) -> str:
    """Summarize up to the last 3 Q&A exchanges compactly to keep follow-up token usage minimal."""
    tail = prior_messages[-(max_turns * 2) :]
    if not tail:
        return ""
    lines: list[str] = []
    for m in tail:
        if m.role == "user" and m.question_text:
            lines.append(f"Q: {m.question_text[:140]}")
        elif m.role == "assistant":
            da = str((m.answer_payload or {}).get("direct_answer", ""))[:180]
            if da:
                lines.append(f"A: {da}")
    return "\n".join(lines)[:650]


async def ask_dataset_question(
    db: AsyncSession,
    *,
    thread: QAThread,
    question: str,
    actor_id: str,
    router: LLMRouter | None = None,
) -> tuple[QAMessage, QAMessage]:
    ds, processed = await load_processed_dataset(db, thread.dataset_id)

    prior = (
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
    memory_text = _build_rolling_memory(list(prior), max_turns=3)
    retrieval_query = f"{question} {memory_text[-220:]}" if memory_text else question
    built = build_compact_task_context(processed, query=retrieval_query, max_chars=4400)

    user_msg = QAMessage(
        thread_id=thread.id,
        role="user",
        mode="fast_qa",
        question_text=question.strip(),
        answer_payload={},
        verification_flags={},
        evidence_refs=[],
    )
    db.add(user_msg)
    await db.flush()

    prompt_parts = [f"QUESTION:\n{question.strip()}"]
    if memory_text:
        prompt_parts.append(f"PRIOR_CONTEXT (last 3 turns):\n{memory_text}")
    prompt_parts.append(f"VALID_REFS:{','.join(built['valid_refs'][:30])}")
    prompt_parts.append(f"DATA:\n{built['context_text']}")

    llm = router or get_llm_router()
    answer, llm_meta = await llm.generate_structured(
        operation="dataset_qa",
        system_prompt=QA_SYSTEM_PROMPT,
        user_prompt="\n\n".join(prompt_parts),
        schema=QAAnswerPayload,
        db=db,
        task_id=None,
        max_tokens=1024,
        temperature=0.05,
    )

    answer_dict = answer.model_dump()
    all_cited = split_evidence_refs(
        list(answer.evidence_refs)
        + [t.evidence_ref for t in answer.key_takeaways if t.evidence_ref]
        + [m.evidence_ref for m in answer.key_metrics if m.evidence_ref]
    )
    flags = cross_check_row_values(
        key_metrics=[m.model_dump() for m in answer.key_metrics],
        cited_refs=all_cited,
        processed=processed,
    )
    answer_dict["evidence_refs"] = flags["cited_refs"]

    assistant_msg = QAMessage(
        thread_id=thread.id,
        role="assistant",
        mode="fast_qa",
        question_text=question.strip(),
        answer_payload=answer_dict,
        verification_flags=flags,
        evidence_refs=flags["cited_refs"],
        provider=llm_meta.provider,
        model=llm_meta.model,
        input_tokens=llm_meta.input_tokens,
        output_tokens=llm_meta.output_tokens,
        latency_ms=llm_meta.latency_ms,
        cache_hit=llm_meta.cache_hit,
    )
    db.add(assistant_msg)
    thread.updated_at = utc_now()
    if len(prior) == 0 and thread.title.startswith("New conversation"):
        thread.title = question.strip()[:120]

    await record_audit_log(
        db,
        actor_type=ActorType.HUMAN,
        actor_id=actor_id,
        action="QA_QUESTION_ASKED",
        entity_type="qa_thread",
        entity_id=str(thread.id),
        details={
            "dataset_id": str(ds.id),
            "provider": llm_meta.provider,
            "model": llm_meta.model,
            "cache_hit": llm_meta.cache_hit,
            "input_tokens": llm_meta.input_tokens,
            "output_tokens": llm_meta.output_tokens,
            "mismatch_count": len(flags["value_mismatches"]),
        },
    )
    await db.commit()
    await db.refresh(user_msg)
    await db.refresh(assistant_msg)
    return user_msg, assistant_msg


def serialize_qa_message(m: QAMessage) -> dict[str, Any]:
    return {
        "id": str(m.id),
        "thread_id": str(m.thread_id),
        "role": m.role,
        "mode": m.mode,
        "question_text": m.question_text,
        "answer_payload": m.answer_payload,
        "verification_flags": m.verification_flags,
        "evidence_refs": m.evidence_refs,
        "linked_task_id": str(m.linked_task_id) if m.linked_task_id else None,
        "provider": m.provider,
        "model": m.model,
        "input_tokens": m.input_tokens,
        "output_tokens": m.output_tokens,
        "latency_ms": m.latency_ms,
        "cache_hit": m.cache_hit,
        "created_at": m.created_at,
    }


def serialize_qa_thread(t: QAThread, dataset_name: str | None = None) -> dict[str, Any]:
    return {
        "id": str(t.id),
        "dataset_id": str(t.dataset_id),
        "dataset_name": dataset_name,
        "title": t.title,
        "created_by": t.created_by,
        "created_at": t.created_at,
        "updated_at": t.updated_at,
    }


async def record_deep_analysis_message(
    db: AsyncSession,
    *,
    thread_id: UUID,
    question: str,
    task_id: UUID,
    final_report: dict[str, Any],
) -> QAMessage:
    """Attach a completed Deep 3-Agent Analysis run cleanly into the Q&A thread."""
    risk = final_report.get("risk_analysis") or {}
    research = final_report.get("research") or {}
    ver = final_report.get("verification") or {}

    findings = research.get("findings") or []
    answer_payload: dict[str, Any] = {
        "direct_answer": risk.get("summary") or research.get("summary") or "Deep analysis completed.",
        "key_takeaways": [
            {"point": f.get("finding", ""), "evidence_ref": f.get("evidence_ref", "")}
            for f in findings[:5]
        ],
        "key_metrics": risk.get("key_metrics") or [],
        "evidence_refs": sorted(set(split_evidence_refs(research.get("evidence_refs") or []))),
        "recommendations": risk.get("recommendations") or [],
        "uncertainties": research.get("uncertainties") or [],
    }
    flags = {
        "verification_status": ver.get("status"),
        "deterministic_score": ver.get("deterministic_score"),
        "passed_checks_count": len(ver.get("passed_checks") or []),
        "failed_checks_count": len(ver.get("failed_checks") or []),
        "llm_notes": ver.get("llm_notes"),
        "value_mismatches": ver.get("value_mismatches") or [],
        "unknown_refs": [],
        "has_warnings": ver.get("status") != "PASSED" or bool(ver.get("value_mismatches")),
    }
    user_msg = QAMessage(
        thread_id=thread_id,
        role="user",
        mode="deep_analysis",
        question_text=question,
        answer_payload={},
        verification_flags={},
        evidence_refs=[],
        linked_task_id=task_id,
    )
    assistant_msg = QAMessage(
        thread_id=thread_id,
        role="assistant",
        mode="deep_analysis",
        question_text=question,
        answer_payload=answer_payload,
        verification_flags=flags,
        evidence_refs=answer_payload["evidence_refs"],
        linked_task_id=task_id,
        provider="langgraph-3agent",
        model="gemini + groq",
    )
    db.add(user_msg)
    db.add(assistant_msg)
    await db.commit()
    await db.refresh(assistant_msg)
    return assistant_msg
