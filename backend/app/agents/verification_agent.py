"""Domain-agnostic Independent Verification Agent.

Deterministic audit rules always govern the verdict; Groq provides an optional
secondary semantic check (cached in Redis when identical, max_tokens=1024 for
reasoning model safety).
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
from app.services.qa_verifier import cross_check_row_values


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
    valid_refs_override: list[str] | None = None,
    numeric_stats: dict[str, Any] | None = None,
    db: AsyncSession | None = None,
    agent_id: UUID | None = None,
    task_id: UUID | None = None,
) -> VerificationOutput:
    is_sku = isinstance(dataset, dict) and "affected_skus" in dataset and "disruption_event" in dataset
    valid_refs = set(valid_refs_override or []) if valid_refs_override else _collect_valid_record_ids(dataset)
    if not valid_refs:
        valid_refs = {"task_prompt"}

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

    # Check 1: Evidence citations exist in real uploaded dataset (or task_prompt)
    raw_cited = set(research.evidence_refs) | {f.evidence_ref for f in research.findings}
    cited = {r.strip("[]") for r in raw_cited}
    unknown_refs = sorted(ref for ref in cited if ref and ref not in valid_refs)
    _record(
        VerificationCheck(
            check_name="evidence_reference_integrity",
            passed=bool(cited) and not unknown_refs,
            expected=f"Subset of {len(valid_refs)} valid refs (e.g. {sorted(valid_refs)[:6]})",
            actual=f"Cited={sorted(cited)}, unknown={unknown_refs}",
            detail="Every research citation must map to an existing record/chunk ID in the active source.",
        ),
        "Remove fabricated evidence references that do not exist in the uploaded data.",
    )

    # Check 2: Research completeness (findings + stated uncertainties)
    _record(
        VerificationCheck(
            check_name="research_completeness",
            passed=len(research.findings) >= 1 and len(research.uncertainties) >= 1,
            expected=">=1 grounded finding and >=1 stated uncertainty",
            actual=f"findings={len(research.findings)}, uncertainties={len(research.uncertainties)}",
            detail="Research output must provide grounded findings and explicit uncertainties.",
        ),
        "Include structured findings and explicit uncertainties.",
    )

    if is_sku:
        expected_skus = {item["sku_id"]: item for item in compute_deterministic_sku_impacts(dataset)}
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
                expected="Exact match against SKU formula recalculation",
                actual="All SKUs matched" if not math_mismatches else "; ".join(math_mismatches),
                detail="Recomputes gap_days, units_at_risk, revenue_at_risk, and SLA penalties.",
            ),
            "Correct mismatched SKU disruption math.",
        )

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
    else:
        # Dynamic quantitative/structural checks for general-purpose datasets
        has_metrics = len(risk.key_metrics) >= 1 or not numeric_stats
        _record(
            VerificationCheck(
                check_name="quantitative_evidence_alignment",
                passed=has_metrics,
                expected="Key metrics present when numeric columns exist",
                actual=f"metrics={len(risk.key_metrics)}, numeric_cols={len(numeric_stats or {})}",
                detail="Checks that quantitative summaries reflect parsed numeric fields from user data.",
            ),
            "Populate key_metrics from the dataset's computed statistics.",
        )
        valid_sev = risk.overall_severity in ("LOW", "MEDIUM", "HIGH")
        _record(
            VerificationCheck(
                check_name="severity_classification_valid",
                passed=valid_sev and bool(risk.calculations_explanation.strip()),
                expected="severity in {LOW, MEDIUM, HIGH} with rationale",
                actual=f"severity={risk.overall_severity}",
                detail="Verifies structured risk rating includes explicit reasoning.",
            ),
            "Provide a valid severity level (LOW/MEDIUM/HIGH) and rationale.",
        )

        # Cross-check row-level numeric attribution when user uploaded chunks exist
        if isinstance(dataset, dict) and dataset.get("chunks"):
            row_check = cross_check_row_values(
                key_metrics=[m.model_dump() for m in risk.key_metrics],
                cited_refs=list(cited),
                processed=dataset,
            )
            mismatches = row_check["value_mismatches"]
            _record(
                VerificationCheck(
                    check_name="row_value_attribution_check",
                    passed=len(mismatches) == 0,
                    expected="Cited numeric metrics match the exact values in their cited row ID",
                    actual=(
                        f"{row_check['verified_metrics_count']} metric(s) matched exact cited row values"
                        if not mismatches
                        else "; ".join(m["detail"] for m in mismatches[:3])
                    ),
                    detail="Prevents attributing a numeric value from one record onto another record ID.",
                ),
                "Verify each metric's evidence_ref matches the exact row holding that number.",
            )

    # Check 5: Actionable recommendations present
    _record(
        VerificationCheck(
            check_name="recommendations_present",
            passed=len(risk.recommendations) >= 2,
            expected=">=2 prioritized recommendations",
            actual=f"count={len(risk.recommendations)}",
            detail="Final output must include actionable recommendations.",
        ),
        "Add at least two concrete recommendations.",
    )

    # Optional secondary semantic review via Groq (cached via Redis, reasoning-safe max_tokens=1024)
    llm_notes: str | None = None
    try:
        sem_review, _ = await router.generate_structured(
            operation="verification_assistance",
            system_prompt=(
                "Assist an independent verification agent. Identify unsupported claims or gaps "
                "in 2 concise sentences. Return JSON only."
            ),
            user_prompt=json.dumps(
                {
                    "task": task_description[:600],
                    "research_summary": research.summary[:600],
                    "evidence_refs": sorted(valid_refs & cited)[:20],
                    "risk_summary": risk.summary[:600],
                    "key_metrics": [m.model_dump() for m in risk.key_metrics[:6]],
                    "recommendations": risk.recommendations[:4],
                    "passed_checks": [c.check_name for c in passed],
                    "failed": [c.check_name for c in failed],
                },
                separators=(",", ":"),
            ),
            schema=_SemanticReview,
            db=db,
            agent_id=agent_id,
            task_id=task_id,
            max_tokens=1024,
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
