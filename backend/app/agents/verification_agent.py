"""Independent Verification Agent — deterministic audit first, Groq semantic check second.

LLMs are NEVER the sole authority for verification. Every quantitative metric,
SKU identifier, and evidence record reference is recomputed deterministically.
"""

import json
from typing import Any
from uuid import UUID

from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.enums import VerificationStatus
from app.schemas.orchestration import (
    ResearchOutput,
    RiskAnalysisOutput,
    VerificationCheck,
    VerificationOutput,
)
from app.services.dataset_service import compute_deterministic_sku_impacts
from app.services.llm.base import LLMProviderError
from app.services.llm.router import LLMRouter


class _SemanticReview(BaseModel):
    notes: str
    unsupported_claims: list[str] = []


def _collect_valid_record_ids(dataset: dict[str, Any]) -> set[str]:
    valid: set[str] = set()
    evt = dataset.get("disruption_event") or {}
    if evt.get("record_id"):
        valid.add(str(evt["record_id"]))
    for group in ("suppliers", "affected_skus"):
        for item in dataset.get(group) or []:
            if item.get("record_id"):
                valid.add(str(item["record_id"]))
    return valid


async def run_verification_agent(
    *,
    router: LLMRouter,
    task_description: str,
    dataset: dict[str, Any],
    research: ResearchOutput,
    risk: RiskAnalysisOutput,
    db: AsyncSession | None = None,
    agent_id: UUID | None = None,
    task_id: UUID | None = None,
) -> VerificationOutput:
    valid_refs = _collect_valid_record_ids(dataset)
    expected_skus = {item["sku_id"]: item for item in compute_deterministic_sku_impacts(dataset)}

    passed: list[VerificationCheck] = []
    failed: list[VerificationCheck] = []
    corrections: list[str] = []

    def _record(check: VerificationCheck, correction: str | None = None) -> None:
        if check.passed:
            passed.append(check)
        else:
            failed.append(check)
            if correction:
                corrections.append(correction)

    # Check 1: Research evidence citations exist in source synthetic dataset
    cited = set(research.evidence_refs) | {f.evidence_ref for f in research.findings}
    unknown_refs = sorted(ref for ref in cited if ref not in valid_refs)
    _record(
        VerificationCheck(
            check_name="evidence_reference_integrity",
            passed=bool(cited) and not unknown_refs,
            expected=f"Subset of {sorted(valid_refs)}",
            actual=f"Cited={sorted(cited)}, unknown={unknown_refs}",
            detail="Every research citation must map to an existing synthetic record ID.",
        ),
        "Remove or correct fabricated evidence references that do not exist in the dataset.",
    )

    # Check 2: Research includes uncertainties & non-empty findings
    _record(
        VerificationCheck(
            check_name="research_completeness",
            passed=len(research.findings) >= 1 and len(research.uncertainties) >= 1,
            expected=">=1 grounded finding and >=1 stated uncertainty",
            actual=f"findings={len(research.findings)}, uncertainties={len(research.uncertainties)}",
            detail="Research output must state both evidence-backed findings and uncertainties.",
        ),
        "Include structured findings and explicit uncertainties.",
    )

    # Check 3: Deterministic recalculation of every SKU impact
    submitted_by_sku = {s.sku_id: s for s in risk.sku_impacts}
    math_mismatches: list[str] = []
    for sku_id, exp in expected_skus.items():
        got = submitted_by_sku.get(sku_id)
        if got is None:
            math_mismatches.append(f"Missing SKU {sku_id}")
            continue
        if (
            got.buffer_gap_days != exp["buffer_gap_days"]
            or got.units_at_risk != exp["units_at_risk"]
            or abs(got.revenue_at_risk_usd - exp["revenue_at_risk_usd"]) > 0.01
            or abs(got.sla_penalty_usd - exp["sla_penalty_usd"]) > 0.01
        ):
            math_mismatches.append(f"Mismatch on {sku_id}")

    _record(
        VerificationCheck(
            check_name="deterministic_impact_recalculation",
            passed=len(math_mismatches) == 0,
            expected="Exact match against synthetic SKU formula recalculation",
            actual="All SKUs matched" if not math_mismatches else "; ".join(math_mismatches),
            detail=(
                "Recomputes gap_days=max(0, disruption_days-buffer_days), "
                "units_at_risk, revenue_at_risk, and SLA penalties independently."
            ),
        ),
        "Correct mismatched SKU disruption math.",
    )

    # Check 4: Risk totals match sum of line items
    exp_units = sum(e["units_at_risk"] for e in expected_skus.values())
    exp_rev = round(sum(e["revenue_at_risk_usd"] for e in expected_skus.values()), 2)
    exp_sla = round(sum(e["sla_penalty_usd"] for e in expected_skus.values()), 2)
    totals_ok = (
        risk.total_units_at_risk == exp_units
        and abs(risk.total_revenue_at_risk_usd - exp_rev) <= 0.01
        and abs(risk.total_sla_penalty_usd - exp_sla) <= 0.01
    )
    _record(
        VerificationCheck(
            check_name="risk_totals_reconciliation",
            passed=totals_ok,
            expected=f"units={exp_units}, revenue={exp_rev}, sla={exp_sla}",
            actual=(
                f"units={risk.total_units_at_risk}, "
                f"revenue={risk.total_revenue_at_risk_usd}, sla={risk.total_sla_penalty_usd}"
            ),
            detail="Verifies aggregate totals equal the exact sum of SKU impacts.",
        ),
        "Reconcile total revenue, units, and SLA penalty against SKU rows.",
    )

    # Check 5: Actionable recommendations present
    _record(
        VerificationCheck(
            check_name="recommendations_present",
            passed=len(risk.recommendations) >= 2,
            expected=">=2 prioritized mitigation recommendations",
            actual=f"count={len(risk.recommendations)}",
            detail="Final risk report must include actionable mitigations.",
        ),
        "Add at least two concrete mitigation recommendations.",
    )

    # Optional secondary semantic review via Groq (never overrides failed deterministic checks)
    llm_notes: str | None = None
    try:
        sem_review, _ = await router.generate_structured(
            operation="verification_assistance",
            system_prompt=(
                "You assist an independent verification agent. Identify any unsupported claims "
                "or logical gaps in 2 short sentences. Return JSON only."
            ),
            user_prompt=json.dumps(
                {
                    "task": task_description,
                    "research_summary": research.summary,
                    "risk_summary": risk.summary,
                    "recommendations": risk.recommendations,
                    "deterministic_failed": [c.check_name for c in failed],
                },
                separators=(",", ":"),
            ),
            schema=_SemanticReview,
            db=db,
            agent_id=agent_id,
            task_id=task_id,
            max_tokens=400,
            temperature=0.0,
        )
        llm_notes = sem_review.notes
    except LLMProviderError as exc:
        llm_notes = f"Semantic review unavailable ({exc.provider}); deterministic checks govern verdict."

    total_checks = len(passed) + len(failed)
    score = round((len(passed) / total_checks) * 100.0, 2) if total_checks else 0.0
    verdict = VerificationStatus.PASSED.value if not failed else VerificationStatus.FAILED.value

    return VerificationOutput(
        status=verdict,
        deterministic_score=score,
        passed_checks=passed,
        failed_checks=failed,
        evidence_refs=sorted(valid_refs & cited),
        required_corrections=corrections,
        llm_notes=llm_notes,
    )
