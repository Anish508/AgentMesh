"""Unit tests for Ask Data deterministic starter questions, row-value cross-checks, and export."""

from app.services.dataset_processor import process_raw_dataset
from app.services.qa_verifier import (
    cross_check_row_values,
    format_qa_markdown_export,
    generate_suggested_questions,
    lookup_chunk,
)


def _sample_saas_artifact() -> dict:
    raw = (
        b"id,account,mrr_usd,csat_score,status\n"
        b"tkt_006,Meridian Fin,18200,1.8,at_risk\n"
        b"tkt_015,Harbor Pay,21000,1.7,at_risk\n"
    )
    return process_raw_dataset(raw, filename="saas.csv", content_type="text/csv")


def test_cross_check_catches_row_value_swap() -> None:
    artifact = _sample_saas_artifact()
    result = cross_check_row_values(
        key_metrics=[
            {"metric": "Harbor Pay MRR", "value": "21000", "evidence_ref": "tkt_015"},
            # Deliberate swap mimicking the live QA observation: 1.7 belongs to tkt_015, not tkt_006!
            {"metric": "Minimum CSAT Score", "value": "1.7", "evidence_ref": "tkt_006"},
        ],
        cited_refs=["tkt_006", "tkt_015"],
        processed=artifact,
    )
    assert result["verified_metrics_count"] == 1
    assert len(result["value_mismatches"]) == 1
    mm = result["value_mismatches"][0]
    assert mm["cited_ref"] == "tkt_006"
    assert mm["suggested_ref"] == "tkt_015"
    assert result["has_warnings"] is True


def test_suggested_questions_lookup_and_markdown_export() -> None:
    artifact = _sample_saas_artifact()
    qs = generate_suggested_questions(artifact)
    assert 3 <= len(qs) <= 4
    assert any("mrr usd" in q.lower() or "csat score" in q.lower() for q in qs)

    found = lookup_chunk(artifact, "[tkt_015]")
    assert found is not None
    assert found["parsed"]["account"] == "Harbor Pay"

    md = format_qa_markdown_export(
        thread_title="Churn Review",
        dataset_name="saas.csv",
        messages=[
            {"role": "user", "mode": "fast_qa", "question_text": "Who is highest risk?"},
            {
                "role": "assistant",
                "mode": "fast_qa",
                "model": "openai/gpt-oss-20b",
                "answer_payload": {
                    "direct_answer": "Harbor Pay carries $21,000 MRR at risk.",
                    "key_takeaways": [{"point": "Lowest CSAT is 1.7", "evidence_ref": "tkt_015"}],
                    "key_metrics": [
                        {"metric": "MRR", "value": "21000", "unit": "USD", "evidence_ref": "tkt_015"}
                    ],
                    "recommendations": ["Schedule executive review."],
                },
                "verification_flags": {"value_mismatches": []},
            },
        ],
    )
    assert "# Churn Review" in md
    assert "`[tkt_015]`" in md
    assert "Harbor Pay" in md
