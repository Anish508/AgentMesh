"""Independent Research Agent — extracts grounded evidence from synthetic records."""

import json
from typing import Any
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from app.schemas.orchestration import ResearchOutput
from app.services.llm.base import LLMResult
from app.services.llm.router import LLMRouter

SYSTEM_PROMPT = (
    "You are the AgentMesh Research Agent. Analyze the supplied synthetic manufacturing records "
    "for the task. Cite ONLY exact record_id values that appear in the input data "
    "(e.g., REC-EVT-001, REC-SUP-001, REC-SKU-001). State uncertainties clearly and avoid inventing "
    "external facts, real companies, or unsupported metrics. Be concise."
)


async def run_research_agent(
    *,
    router: LLMRouter,
    task_description: str,
    dataset: dict[str, Any],
    db: AsyncSession | None = None,
    agent_id: UUID | None = None,
    task_id: UUID | None = None,
) -> tuple[ResearchOutput, LLMResult]:
    user_prompt = (
        f"TASK:\n{task_description}\n\n"
        f"SYNTHETIC RECORDS (JSON):\n{json.dumps(dataset, separators=(',', ':'))}"
    )
    return await router.generate_structured(
        operation="research_synthesis",
        system_prompt=SYSTEM_PROMPT,
        user_prompt=user_prompt,
        schema=ResearchOutput,
        db=db,
        agent_id=agent_id,
        task_id=task_id,
        max_tokens=1600,
        temperature=0.1,
    )
