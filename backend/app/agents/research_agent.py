"""Domain-agnostic Research Agent — analyzes compact user-supplied or prompt-only context."""

import json
from typing import Any
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from app.schemas.orchestration import ResearchOutput
from app.services.dataset_processor import build_compact_task_context
from app.services.llm.base import LLMResult
from app.services.llm.router import LLMRouter

SYSTEM_PROMPT = (
    "You are the AgentMesh Research Agent. Analyze the provided records for any domain "
    "(finance, software, operations, healthcare, supply chain, legal, etc.). "
    "Cite ONLY exact reference IDs shown in square brackets (e.g. [row_1], [chunk_1], [REC-EVT-001], "
    "or [task_prompt]). Strip brackets in evidence_refs. State uncertainties clearly. "
    "Never invent facts or external figures. Return concise JSON."
)


async def run_research_agent(
    *,
    router: LLMRouter,
    task_description: str,
    dataset: dict[str, Any],
    context_text: str | None = None,
    valid_refs: list[str] | None = None,
    db: AsyncSession | None = None,
    agent_id: UUID | None = None,
    task_id: UUID | None = None,
) -> tuple[ResearchOutput, LLMResult]:
    if context_text is None:
        # Backward-compatibility for direct callers passing a raw structured dataset dict
        if isinstance(dataset, dict) and "affected_skus" in dataset and "disruption_event" in dataset:
            compact_data = json.dumps(dataset, separators=(",", ":"))
            user_prompt = f"TASK:\n{task_description}\n\nRECORDS:\n{compact_data}"
        else:
            built = build_compact_task_context(dataset, query=task_description)
            refs_hint = ",".join(built["valid_refs"][:20])
            user_prompt = (
                f"TASK:\n{task_description}\n"
                f"VALID_REFS:{refs_hint}\n"
                f"DATA:\n{built['context_text']}"
            )
    else:
        refs_hint = ",".join((valid_refs or [])[:24])
        user_prompt = (
            f"TASK:\n{task_description}\n"
            f"VALID_REFS:{refs_hint}\n"
            f"DATA:\n{context_text}"
        )

    return await router.generate_structured(
        operation="research_synthesis",
        system_prompt=SYSTEM_PROMPT,
        user_prompt=user_prompt,
        schema=ResearchOutput,
        db=db,
        agent_id=agent_id,
        task_id=task_id,
        max_tokens=1050,
        temperature=0.1,
    )
