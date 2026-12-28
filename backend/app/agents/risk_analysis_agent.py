"""Domain-agnostic Risk & Impact Analysis Agent.

Uses deterministic Python math for structured SKU datasets OR computed column statistics
for arbitrary user-uploaded CSV/JSON/text datasets, minimizing LLM token consumption.
"""

import json
from typing import Any
from uuid import UUID

from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.schemas.orchestration import (
    KeyMetric,
    ResearchOutput,
    RiskAnalysisOutput,
    RiskSKUImpact,
)
from app.services.dataset_service import compute_deterministic_sku_impacts
from app.services.llm.base import LLMResult
from app.services.llm.router import LLMRouter


class _RiskNarrative(BaseModel):
    summary: str
    calculations_explanation: str
    recommendations: list[str] = Field(min_length=2, max_length=5)


class _GeneralAnalysis(BaseModel):
    overall_severity: str = Field(description="LOW | MEDIUM | HIGH")
    summary: str
    calculations_explanation: str
    key_metrics: list[KeyMetric] = Field(default_factory=list, max_length=6)
    recommendations: list[str] = Field(min_length=2, max_length=5)


SKU_SYSTEM_PROMPT = (
    "You are the AgentMesh Risk Analysis Agent. Review the research summary and pre-computed "
    "SKU figures. Do not alter provided numbers. Give 3-5 concise, prioritized mitigations."
)

GENERAL_SYSTEM_PROMPT = (
    "You are the AgentMesh Risk & Impact Analysis Agent. Evaluate operational, financial, "
    "technical, or compliance risks for ANY domain using ONLY the provided research summary "
    "and deterministic stats. Populate key_metrics from real stats/facts (never invent numbers) "
    "and give 2-5 concise, prioritized recommendations. Return JSON only."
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
    numeric_stats: dict[str, Any] | None = None,
    valid_refs: list[str] | None = None,
    db: AsyncSession | None = None,
    agent_id: UUID | None = None,
    task_id: UUID | None = None,
) -> tuple[RiskAnalysisOutput, LLMResult]:
    is_sku = isinstance(dataset, dict) and "affected_skus" in dataset and "disruption_event" in dataset
    if is_sku:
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
            system_prompt=SKU_SYSTEM_PROMPT,
            user_prompt=json.dumps(prompt_payload, separators=(",", ":")),
            schema=_RiskNarrative,
            db=db,
            agent_id=agent_id,
            task_id=task_id,
            max_tokens=900,
            temperature=0.1,
        )
        supporting_refs = sorted(
            {
                *(research.evidence_refs or []),
                *(s.record_id for s in sku_impacts),
                str(dataset.get("disruption_event", {}).get("record_id", "")),
            }
            - {""}
        )
        return (
            RiskAnalysisOutput(
                overall_severity=overall_severity,
                summary=narrative.summary,
                sku_impacts=sku_impacts,
                key_metrics=[
                    KeyMetric(
                        metric="Units at risk",
                        value=str(total_units),
                        unit="units",
                        severity=overall_severity,
                    ),
                    KeyMetric(
                        metric="Revenue at risk",
                        value=f"${total_rev:,.0f}",
                        unit="USD",
                        severity=overall_severity,
                    ),
                    KeyMetric(
                        metric="SLA penalty",
                        value=f"${total_sla:,.0f}",
                        unit="USD",
                        severity=overall_severity,
                    ),
                ],
                total_units_at_risk=total_units,
                total_revenue_at_risk_usd=total_rev,
                total_sla_penalty_usd=total_sla,
                calculations_explanation=narrative.calculations_explanation,
                supporting_evidence=supporting_refs,
                recommendations=narrative.recommendations,
            ),
            llm_result,
        )

    # Dynamic general-purpose branch for ANY user-uploaded dataset or prompt-only task
    compact_stats = numeric_stats or {}
    payload = {
        "task": task_description,
        "summary": research.summary,
        "findings": [f.model_dump() for f in research.findings[:6]],
        "uncertainties": research.uncertainties[:4],
        "numeric_stats": compact_stats,
        "valid_refs": (valid_refs or research.evidence_refs)[:20],
    }
    analysis, llm_result = await router.generate_structured(
        operation="risk_analysis",
        system_prompt=GENERAL_SYSTEM_PROMPT,
        user_prompt=json.dumps(payload, separators=(",", ":")),
        schema=_GeneralAnalysis,
        db=db,
        agent_id=agent_id,
        task_id=task_id,
        max_tokens=900,
        temperature=0.1,
    )

    # Merge deterministic column statistics if the LLM omitted them
    metrics = list(analysis.key_metrics)
    if not metrics and compact_stats:
        for col, st in list(compact_stats.items())[:5]:
            if isinstance(st, dict):
                metrics.append(
                    KeyMetric(
                        metric=col,
                        value=f"sum={st.get('sum')} mean={st.get('mean')}",
                        unit=f"n={st.get('count')}",
                        severity="INFO",
                    )
                )

    sev = analysis.overall_severity.upper().strip()
    if sev not in ("LOW", "MEDIUM", "HIGH"):
        sev = "MEDIUM"

    return (
        RiskAnalysisOutput(
            overall_severity=sev,
            summary=analysis.summary,
            sku_impacts=[],
            key_metrics=metrics,
            total_units_at_risk=0,
            total_revenue_at_risk_usd=0.0,
            total_sla_penalty_usd=0.0,
            calculations_explanation=analysis.calculations_explanation,
            supporting_evidence=sorted(set(research.evidence_refs)),
            recommendations=analysis.recommendations,
        ),
        llm_result,
    )
