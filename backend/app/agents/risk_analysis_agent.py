"""Independent Risk Analysis Agent — combines deterministic math with LLM recommendations."""

import json
from typing import Any
from uuid import UUID

from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.schemas.orchestration import ResearchOutput, RiskAnalysisOutput, RiskSKUImpact
from app.services.dataset_service import compute_deterministic_sku_impacts
from app.services.llm.base import LLMResult
from app.services.llm.router import LLMRouter


class _RiskNarrative(BaseModel):
    summary: str
    calculations_explanation: str
    recommendations: list[str] = Field(min_length=2, max_length=6)


SYSTEM_PROMPT = (
    "You are the AgentMesh Risk Analysis Agent. Review the Research Agent output and the "
    "pre-computed deterministic SKU impact figures. Explain the business severity and calculations "
    "clearly, and give 3-5 concrete, prioritized mitigation recommendations grounded in the records. "
    "Do not alter the provided numbers. Be concise."
)


def _classify_severity(total_rev: float, max_gap_days: int) -> str:
    if total_rev >= 2_500_000 or max_gap_days >= 10:
        return "HIGH"
    if total_rev >= 750_000 or max_gap_days >= 4:
        return "MEDIUM"
    return "LOW"


async def run_risk_analysis_agent(
    *,
    router: LLMRouter,
    task_description: str,
    dataset: dict[str, Any],
    research: ResearchOutput,
    db: AsyncSession | None = None,
    agent_id: UUID | None = None,
    task_id: UUID | None = None,
) -> tuple[RiskAnalysisOutput, LLMResult]:
    computed = compute_deterministic_sku_impacts(dataset)
    sku_impacts = [
        RiskSKUImpact(
            sku_id=item["sku_id"],
            record_id=item["record_id"],
            buffer_gap_days=item["buffer_gap_days"],
            units_at_risk=item["units_at_risk"],
            revenue_at_risk_usd=item["revenue_at_risk_usd"],
            margin_at_risk_usd=item["margin_at_risk_usd"],
            sla_penalty_usd=item["sla_penalty_usd"],
            severity=_classify_severity(item["revenue_at_risk_usd"], item["buffer_gap_days"]),
        )
        for item in computed
    ]
    total_units = sum(s.units_at_risk for s in sku_impacts)
    total_rev = round(sum(s.revenue_at_risk_usd for s in sku_impacts), 2)
    total_sla = round(sum(s.sla_penalty_usd for s in sku_impacts), 2)
    max_gap = max((s.buffer_gap_days for s in sku_impacts), default=0)
    overall_severity = _classify_severity(total_rev, max_gap)

    prompt_payload = {
        "task": task_description,
        "research_summary": research.summary,
        "dependencies": research.dependencies,
        "deterministic_sku_impacts": [s.model_dump() for s in sku_impacts],
        "totals": {
            "total_units_at_risk": total_units,
            "total_revenue_at_risk_usd": total_rev,
            "total_sla_penalty_usd": total_sla,
            "overall_severity": overall_severity,
        },
        "alternate_supplier": dataset.get("suppliers", [])[-1] if dataset.get("suppliers") else {},
    }
    narrative, llm_result = await router.generate_structured(
        operation="risk_analysis",
        system_prompt=SYSTEM_PROMPT,
        user_prompt=json.dumps(prompt_payload, separators=(",", ":")),
        schema=_RiskNarrative,
        db=db,
        agent_id=agent_id,
        task_id=task_id,
        max_tokens=1200,
        temperature=0.15,
    )

    supporting_refs = sorted(
        {
            *(research.evidence_refs or []),
            *(s.record_id for s in sku_impacts),
            str(dataset.get("disruption_event", {}).get("record_id", "")),
        }
        - {""}
    )

    output = RiskAnalysisOutput(
        overall_severity=overall_severity,
        summary=narrative.summary,
        sku_impacts=sku_impacts,
        total_units_at_risk=total_units,
        total_revenue_at_risk_usd=total_rev,
        total_sla_penalty_usd=total_sla,
        calculations_explanation=narrative.calculations_explanation,
        supporting_evidence=supporting_refs,
        recommendations=narrative.recommendations,
    )
    return output, llm_result
