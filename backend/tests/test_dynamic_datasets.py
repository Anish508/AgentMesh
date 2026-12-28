"""Tests for domain-agnostic dynamic dataset parsing, background job processing, and token trimming."""

import pytest

from app.services.dataset_processor import (
    build_compact_task_context,
    build_prompt_only_context,
    process_raw_dataset,
)


def test_csv_deterministic_stats_and_token_budget() -> None:
    rows = ["id,service,latency_ms,error_rate,note"]
    for i in range(1, 80):
        note = "normal operation" if i != 42 else "checkout timeout spike on payment gateway"
        rows.append(f"inc_{i},payments,{100 + i * 2},{0.5 if i != 42 else 14.2},{note} " + ("x" * 90))
    raw = "\n".join(rows).encode("utf-8")

    artifact = process_raw_dataset(raw, filename="incidents.csv", content_type="text/csv")
    assert artifact["format"] == "csv"
    assert artifact["row_count"] == 79
    assert artifact["is_sku_dataset"] is False
    assert "latency_ms" in artifact["numeric_stats"]
    assert artifact["numeric_stats"]["error_rate"]["max"] == 14.2
    assert artifact["compact_tokens_estimate"] < artifact["raw_tokens_estimate"]

    # Keyword relevance ranking surfaces the exact matching row first within budget
    ctx = build_compact_task_context(artifact, query="payment gateway checkout timeout spike")
    assert ctx["selected_chunks"][0]["ref"] == "inc_42"
    assert ctx["compact_tokens_estimate"] <= 1300


def test_text_chunking_and_prompt_only_context() -> None:
    body = ("Paragraph about customer churn drivers and renewal risk.\n\n" * 40).encode("utf-8")
    artifact = process_raw_dataset(body, filename="notes.md", content_type="text/markdown")
    assert artifact["format"] == "text"
    assert artifact["chunk_count"] >= 2
    assert all(r.startswith("chunk_") for r in artifact["schema_summary"]["sample_refs"])

    prompt_ctx = build_prompt_only_context("Evaluate Q4 onboarding friction across enterprise accounts.")
    assert prompt_ctx["valid_refs"] == ["task_prompt"]
    assert prompt_ctx["is_sku_dataset"] is False


def test_empty_dataset_rejected() -> None:
    with pytest.raises(ValueError):
        process_raw_dataset(b"   \n  ", filename="empty.txt", content_type="text/plain")
