"""Deterministic helpers for Ask Data Q&A: starter questions, row-to-value checks, and export."""

import json
import re
from typing import Any

NUMBER_RE = re.compile(r"-?\d[\d,]*(?:\.\d+)?")
SKIP_COLS = {"id", "record_id", "uuid", "index"}
METRIC_STOPWORDS = {
    "a", "an", "and", "at", "by", "for", "from", "in", "is", "max", "maximum",
    "min", "minimum", "of", "on", "or", "peak", "per", "the", "to", "top", "with",
    "highest", "lowest", "worst", "best", "score", "value", "rate", "level", "record",
}


def split_evidence_refs(raw: str | list[str] | None) -> list[str]:
    """Normalize comma/semicolon-joined or bracketed evidence refs into distinct IDs."""
    if not raw:
        return []
    items = [raw] if isinstance(raw, str) else list(raw)
    out: list[str] = []
    for item in items:
        for part in re.split(r"[,;\s]+", str(item)):
            clean = part.strip("[]").strip()
            if clean:
                out.append(clean)
    return out


def _parse_float(raw: str) -> float | None:
    try:
        return float(raw.replace(",", ""))
    except ValueError:
        return None


def _extract_row_numbers(chunk_text: str) -> dict[str, float]:
    """Extract numeric field -> float pairs from a JSON row chunk, or unlabeled values."""
    try:
        obj = json.loads(chunk_text)
    except json.JSONDecodeError:
        obj = None

    nums: dict[str, float] = {}
    if isinstance(obj, dict):
        for k, v in obj.items():
            if str(k).lower() in SKIP_COLS:
                continue
            if isinstance(v, bool) or v is None:
                continue
            if isinstance(v, (int, float)):
                nums[str(k)] = float(v)
            elif isinstance(v, str):
                cleaned = v.strip().replace(",", "").replace("$", "")
                val = _parse_float(cleaned)
                if val is not None:
                    nums[str(k)] = val
    return nums


def generate_suggested_questions(processed: dict[str, Any]) -> list[str]:
    """Generate 3-4 concrete starter questions strictly from dataset columns/stats (0 LLM tokens)."""
    fmt = str(processed.get("format", "text"))
    schema = processed.get("schema_summary") or {}
    cols = [str(c) for c in (schema.get("columns") or []) if str(c).lower() not in SKIP_COLS]
    numeric_stats = processed.get("numeric_stats") or {}
    num_cols = [str(c) for c in numeric_stats.keys() if str(c).lower() not in SKIP_COLS]
    text_cols = [c for c in cols if c not in num_cols]

    questions: list[str] = []
    if fmt in ("csv", "tsv", "json") and num_cols:
        top_num = num_cols[0]
        questions.append(f"Which records have the highest and lowest {top_num.replace('_', ' ')}?")
        if len(num_cols) >= 2:
            second_num = num_cols[1]
            questions.append(
                f"What drives the worst {second_num.replace('_', ' ')} and which records stand out?"
            )
        if text_cols:
            group_col = next(
                (c for c in text_cols if c.lower() in ("status", "plan", "category", "tier", "region")),
                text_cols[0],
            )
            grp = group_col.replace("_", " ")
            questions.append(
                f"Summarize the main patterns grouped by {grp} and recommend next steps."
            )
        questions.append("Give me a plain-English executive summary with key risks and top 3 actions.")
    else:
        questions = [
            "What are the main findings and takeaways in this document?",
            "Which risks, gaps, or unresolved questions need attention first?",
            "List the 3 most practical next actions supported by this source.",
        ]
    return questions[:4]


def lookup_chunk(processed: dict[str, Any], ref_id: str) -> dict[str, Any] | None:
    """Return the exact stored chunk/row matching ``ref_id`` for the citation drawer."""
    target = ref_id.strip("[]").strip()
    for ch in processed.get("chunks") or []:
        if str(ch.get("ref", "")) == target:
            raw_text = str(ch.get("text", ""))
            parsed: Any = None
            try:
                parsed = json.loads(raw_text)
            except json.JSONDecodeError:
                parsed = None
            return {"ref": target, "raw_text": raw_text, "parsed": parsed}
    return None


def cross_check_row_values(
    *,
    key_metrics: list[dict[str, Any]],
    cited_refs: list[str],
    processed: dict[str, Any],
) -> dict[str, Any]:
    """Deterministically verify cited IDs exist and catch numeric row-to-value swaps.

    Example: if a metric claims ``value="1.7"`` with ``evidence_ref="tkt_006"`` while
    ``tkt_006`` actually has ``csat_score=1.8`` and ``tkt_015`` has ``csat_score=1.7``,
    this flags the exact mismatch visibly without throwing away the answer.
    """
    chunks = list(processed.get("chunks") or [])
    by_ref: dict[str, dict[str, str]] = {str(ch.get("ref", "")): ch for ch in chunks}
    valid_refs = set(by_ref.keys())

    clean_cited = sorted(set(split_evidence_refs(cited_refs)))
    unknown_refs = [r for r in clean_cited if r not in valid_refs]

    # Build numeric index across all rows for mismatch pinpointing
    row_nums: dict[str, dict[str, float]] = {}
    for ref, ch in by_ref.items():
        nums = _extract_row_numbers(str(ch.get("text", "")))
        if nums:
            row_nums[ref] = nums

    mismatches: list[dict[str, str]] = []
    verified_metrics = 0

    for km in key_metrics:
        km_refs = split_evidence_refs(str(km.get("evidence_ref", "")))
        ref = km_refs[0] if km_refs else ""
        val_str = str(km.get("value", "")).strip()
        metric_name = str(km.get("metric", "")).strip()
        if not ref or ref not in row_nums:
            continue
        found_nums = NUMBER_RE.findall(val_str)
        if not found_nums:
            continue
        claimed = _parse_float(found_nums[0])
        if claimed is None:
            continue

        actual_map = row_nums[ref]
        # Skip aggregate metrics (sum/mean/count/total across multiple rows)
        lower_m = metric_name.lower()
        if any(tok in lower_m for tok in ("total", "sum", "average", "mean", "count", "aggregate")):
            continue

        name_tokens = {
            tok for tok in re.findall(r"[a-z0-9]+", lower_m) if tok not in METRIC_STOPWORDS and len(tok) > 1
        }
        # Prefer columns whose names match the metric tokens to prevent cross-column false passes
        # (e.g. "Minimum Staff on Duty: 4" accidentally matching `left_without_seen=4`).
        scored_cols: list[tuple[int, str, float]] = []
        for col, col_val in actual_map.items():
            col_tokens = {t for t in col.lower().split("_") if t}
            overlap = len(name_tokens & col_tokens)
            if overlap > 0:
                scored_cols.append((overlap, col, col_val))

        if scored_cols:
            max_overlap = max(s[0] for s in scored_cols)
            best_cols = [(c, v) for ov, c, v in scored_cols if ov == max_overlap]
            if any(abs(v - claimed) <= 0.01 for _, v in best_cols):
                verified_metrics += 1
                continue
            target_col, ref_col_val = best_cols[0]
            suggested_ref = ""
            for other_ref, other_map in row_nums.items():
                if other_ref == ref:
                    continue
                if target_col in other_map and abs(other_map[target_col] - claimed) <= 0.01:
                    suggested_ref = other_ref
                    break
            detail = (
                f"Metric '{metric_name}' cited {claimed:g} from [{ref}], "
                f"but [{ref}] has {target_col}={ref_col_val:g}"
                + (
                    f" ({claimed:g} matches [{suggested_ref}].{target_col})."
                    if suggested_ref
                    else "."
                )
            )
            mismatches.append(
                {
                    "metric": metric_name,
                    "claimed_value": f"{claimed:g}",
                    "cited_ref": ref,
                    "suggested_ref": suggested_ref,
                    "field": target_col,
                    "detail": detail,
                }
            )
            continue

        matched_in_ref = any(abs(v - claimed) <= 0.01 for v in actual_map.values())
        if matched_in_ref:
            verified_metrics += 1
            continue

        # Search if another row holds this exact number on a similarly named column
        better_match: tuple[str, str, float] | None = None
        for other_ref, other_map in row_nums.items():
            if other_ref == ref:
                continue
            for col, other_val in other_map.items():
                if abs(other_val - claimed) <= 0.01:
                    col_tokens = set(col.lower().split("_"))
                    if col_tokens & name_tokens or better_match is None:
                        better_match = (other_ref, col, other_val)
                        if col_tokens & name_tokens:
                            break
            if better_match:
                matched_tokens = set(better_match[1].lower().split("_")) & name_tokens
                if matched_tokens:
                    break

        if better_match:
            m_ref, m_col, _ = better_match
            ref_same_col = actual_map.get(m_col)
            detail = (
                f"Metric '{metric_name}' cited {claimed:g} from [{ref}]"
                + (f" ({m_col}={ref_same_col:g})" if ref_same_col is not None else "")
                + f", but {claimed:g} actually matches [{m_ref}] ({m_col})."
            )
            mismatches.append(
                {
                    "metric": metric_name,
                    "claimed_value": f"{claimed:g}",
                    "cited_ref": ref,
                    "suggested_ref": m_ref,
                    "field": m_col,
                    "detail": detail,
                }
            )

    return {
        "valid_refs_count": len(valid_refs),
        "cited_refs": clean_cited,
        "unknown_refs": unknown_refs,
        "verified_metrics_count": verified_metrics,
        "value_mismatches": mismatches,
        "has_warnings": bool(unknown_refs or mismatches),
    }


def format_qa_markdown_export(
    *,
    thread_title: str,
    dataset_name: str,
    messages: list[dict[str, Any]],
) -> str:
    """Export a clean executive Markdown brief for sharing or archiving."""
    lines = [
        f"# {thread_title}",
        "",
        f"- **Data source:** {dataset_name}",
        f"- **Messages:** {len(messages)}",
        "",
        "---",
        "",
    ]
    for msg in messages:
        if msg["role"] == "user":
            lines.append(f"## Question: {msg['question_text']}")
            lines.append("")
            continue
        ans = msg.get("answer_payload") or {}
        flags = msg.get("verification_flags") or {}
        mode_label = "Deep 3-Agent Analysis" if msg["mode"] == "deep_analysis" else "Fast Verified Q&A"
        lines.append(f"**Mode:** {mode_label} | **Model:** {msg.get('model') or '—'}")
        lines.append("")
        if ans.get("direct_answer"):
            lines.append(str(ans["direct_answer"]))
            lines.append("")
        takeaways = ans.get("key_takeaways") or []
        if takeaways:
            lines.append("### Key Takeaways")
            for t in takeaways:
                if isinstance(t, dict):
                    ref = f" `[{t['evidence_ref']}]`" if t.get("evidence_ref") else ""
                    lines.append(f"- {t.get('point', '')}{ref}")
                else:
                    lines.append(f"- {t}")
            lines.append("")
        metrics = ans.get("key_metrics") or []
        if metrics:
            lines.append("### Key Metrics")
            lines.append("| Metric | Value | Unit | Citation |")
            lines.append("| --- | --- | --- | --- |")
            for m in metrics:
                ref = f"`[{m.get('evidence_ref')}]`" if m.get("evidence_ref") else "—"
                lines.append(
                    f"| {m.get('metric', '')} | {m.get('value', '')} | {m.get('unit', '')} | {ref} |"
                )
            lines.append("")
        recs = ans.get("recommendations") or []
        if recs:
            lines.append("### Recommended Next Steps")
            for r in recs:
                lines.append(f"- {r}")
            lines.append("")
        mismatches = flags.get("value_mismatches") or []
        if mismatches:
            lines.append("### Verification Flags")
            for mm in mismatches:
                lines.append(f"- ⚠️ {mm.get('detail', '')}")
            lines.append("")
        lines.append("---")
        lines.append("")
    return "\n".join(lines)
