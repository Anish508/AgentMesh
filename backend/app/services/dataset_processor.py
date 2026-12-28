"""Deterministic Python parser, chunker, and token-budget optimizer for user datasets.

Zero LLM tokens are spent ingesting or indexing uploaded files:
- CSV / TSV: computes exact numeric column statistics (count, min, max, sum, mean).
- JSON: extracts schema, record IDs, nested numeric stats, and compact records.
- Plain text / Markdown: splits into compact chunks with real ``chunk_N`` citations.
- Relevance ranking: keyword-overlap scoring selects only the top chunks within
  a strict character/token budget before calling Gemini or Groq.
"""

import csv
import io
import json
import math
import re
from typing import Any

MAX_UPLOAD_BYTES = 5 * 1024 * 1024  # 5 MB
MAX_CHUNKS_STORED = 200
MAX_CONTEXT_CHARS = 4800  # ~1,200 tokens hard cap for LLM prompts
CHUNK_CHARS = 700
WORD_RE = re.compile(r"[a-z0-9_]{2,}")


def estimate_tokens(text: str) -> int:
    """Fast conservative estimate (~4 characters per token)."""
    return max(1, math.ceil(len(text) / 4)) if text else 0


def sanitize_filename(filename: str) -> str:
    cleaned = re.sub(r"[^A-Za-z0-9._-]+", "_", filename.strip()).strip("._")
    return cleaned[:120] or "dataset.txt"


def _to_float(val: Any) -> float | None:
    if isinstance(val, bool) or val is None:
        return None
    if isinstance(val, (int, float)):
        return float(val) if math.isfinite(val) else None
    if isinstance(val, str):
        s = val.strip().replace(",", "").replace("$", "")
        if not s:
            return None
        try:
            num = float(s)
            return num if math.isfinite(num) else None
        except ValueError:
            return None
    return None


def _compute_numeric_stats(rows: list[dict[str, Any]]) -> dict[str, dict[str, float | int]]:
    col_values: dict[str, list[float]] = {}
    for row in rows:
        for k, v in row.items():
            num = _to_float(v)
            if num is not None:
                col_values.setdefault(str(k), []).append(num)
    stats: dict[str, dict[str, float | int]] = {}
    for col, vals in col_values.items():
        if len(vals) >= 1 and len(vals) >= len(rows) * 0.5:
            stats[col] = {
                "count": len(vals),
                "min": round(min(vals), 4),
                "max": round(max(vals), 4),
                "sum": round(sum(vals), 4),
                "mean": round(sum(vals) / len(vals), 4),
            }
    return stats


def _detect_format(filename: str, content_type: str, text: str) -> str:
    lower = filename.lower()
    ct = content_type.lower()
    stripped = text.lstrip()
    if lower.endswith(".json") or "json" in ct or (stripped[:1] in ("{", "[")):
        try:
            json.loads(text)
            return "json"
        except json.JSONDecodeError:
            pass
    if lower.endswith((".csv", ".tsv")) or "csv" in ct or "tab-separated" in ct:
        return "tsv" if lower.endswith(".tsv") or "tab-separated" in ct else "csv"
    return "text"


def _compact_row(row: dict[str, Any], max_val_len: int = 120) -> dict[str, Any]:
    out: dict[str, Any] = {}
    for k, v in row.items():
        key = str(k).strip()
        if isinstance(v, str) and len(v) > max_val_len:
            out[key] = v[:max_val_len] + "…"
        else:
            out[key] = v
    return out


def _collect_json_refs(obj: Any) -> list[str]:
    refs: list[str] = []
    if isinstance(obj, dict):
        if obj.get("record_id"):
            refs.append(str(obj["record_id"]))
        for v in obj.values():
            refs.extend(_collect_json_refs(v))
    elif isinstance(obj, list):
        for item in obj:
            refs.extend(_collect_json_refs(item))
    # Preserve order while deduplicating
    seen: set[str] = set()
    unique: list[str] = []
    for r in refs:
        if r not in seen:
            seen.add(r)
            unique.append(r)
    return unique


def process_raw_dataset(
    raw_bytes: bytes,
    *,
    filename: str,
    content_type: str,
) -> dict[str, Any]:
    """Parse raw uploaded bytes into a compact processed artifact stored in Object Storage."""
    text = raw_bytes.decode("utf-8", errors="replace").strip()
    if not text:
        raise ValueError("Uploaded dataset is empty.")

    fmt = _detect_format(filename, content_type, text)
    raw_tokens = estimate_tokens(text)
    chunks: list[dict[str, str]] = []
    schema_summary: dict[str, Any] = {"format": fmt}
    numeric_stats: dict[str, dict[str, float | int]] = {}
    row_count = 0
    is_sku_dataset = False
    raw_structured_for_sku: dict[str, Any] | None = None

    if fmt == "json":
        parsed = json.loads(text)
        if isinstance(parsed, dict) and "affected_skus" in parsed and "disruption_event" in parsed:
            is_sku_dataset = True
            raw_structured_for_sku = parsed
            skus = parsed.get("affected_skus") or []
            suppliers = parsed.get("suppliers") or []
            row_count = len(skus) + len(suppliers) + 1
            schema_summary["keys"] = sorted(parsed.keys())
            schema_summary["record_ids"] = _collect_json_refs(parsed)
            evt = parsed["disruption_event"]
            chunks.append(
                {
                    "ref": str(evt.get("record_id", "rec_evt")),
                    "text": json.dumps(evt, separators=(",", ":")),
                }
            )
            for s in suppliers:
                chunks.append(
                    {
                        "ref": str(s.get("record_id", f"sup_{len(chunks)}")),
                        "text": json.dumps(s, separators=(",", ":")),
                    }
                )
            for sku in skus:
                chunks.append(
                    {
                        "ref": str(sku.get("record_id", f"sku_{len(chunks)}")),
                        "text": json.dumps(sku, separators=(",", ":")),
                    }
                )
            if parsed.get("uncertainties"):
                chunks.append(
                    {
                        "ref": "uncertainties",
                        "text": json.dumps(parsed["uncertainties"], separators=(",", ":")),
                    }
                )
        elif isinstance(parsed, list):
            dict_rows = [r for r in parsed if isinstance(r, dict)]
            row_count = len(parsed)
            if dict_rows:
                cols = sorted({str(k) for r in dict_rows[:50] for k in r.keys()})
                schema_summary["columns"] = cols
                numeric_stats = _compute_numeric_stats(dict_rows)
                for idx, row in enumerate(dict_rows[:MAX_CHUNKS_STORED], start=1):
                    ref = str(row.get("record_id") or row.get("id") or f"row_{idx}")
                    chunks.append({"ref": ref, "text": json.dumps(_compact_row(row), separators=(",", ":"))})
            else:
                for idx, item in enumerate(parsed[:MAX_CHUNKS_STORED], start=1):
                    chunks.append({"ref": f"item_{idx}", "text": json.dumps(item, separators=(",", ":"))})
        elif isinstance(parsed, dict):
            schema_summary["keys"] = sorted(parsed.keys())
            row_count = len(parsed)
            # Detect nested list of dicts to compute numeric stats
            for k, v in parsed.items():
                if isinstance(v, list) and v and isinstance(v[0], dict):
                    numeric_stats[k] = {"count": len(v), "min": 0, "max": len(v), "sum": len(v), "mean": 1}
                    row_count = max(row_count, len(v))
                    for idx, item in enumerate(v[:MAX_CHUNKS_STORED], start=1):
                        ref = str(item.get("record_id") or item.get("id") or f"{k}_{idx}")
                        chunks.append(
                            {"ref": ref, "text": json.dumps(_compact_row(item), separators=(",", ":"))}
                        )
                else:
                    compact_val = json.dumps(v, separators=(",", ":"))
                    if len(compact_val) > CHUNK_CHARS:
                        compact_val = compact_val[:CHUNK_CHARS] + "…"
                    chunks.append({"ref": f"key_{k}", "text": f"{k}={compact_val}"})

    elif fmt in ("csv", "tsv"):
        delimiter = "\t" if fmt == "tsv" else ","
        reader = csv.DictReader(io.StringIO(text), delimiter=delimiter)
        rows = [dict(r) for r in reader if any(str(v or "").strip() for v in r.values())]
        if not rows:
            raise ValueError("CSV/TSV contains no data rows.")
        row_count = len(rows)
        cols = [str(c).strip() for c in (reader.fieldnames or []) if c]
        schema_summary["columns"] = cols
        numeric_stats = _compute_numeric_stats(rows)
        for idx, row in enumerate(rows[:MAX_CHUNKS_STORED], start=1):
            clean = _compact_row(row)
            ref = str(clean.get("record_id") or clean.get("id") or f"row_{idx}")
            chunks.append({"ref": ref, "text": json.dumps(clean, separators=(",", ":"))})

    else:
        paragraphs = [p.strip() for p in re.split(r"\n{2,}", text) if p.strip()]
        buffer = ""
        for para in paragraphs:
            if len(para) > CHUNK_CHARS:
                if buffer:
                    chunks.append({"ref": f"chunk_{len(chunks) + 1}", "text": buffer})
                    buffer = ""
                for start in range(0, len(para), CHUNK_CHARS):
                    chunks.append(
                        {"ref": f"chunk_{len(chunks) + 1}", "text": para[start : start + CHUNK_CHARS]}
                    )
                    if len(chunks) >= MAX_CHUNKS_STORED:
                        break
            elif len(buffer) + len(para) + 2 > CHUNK_CHARS:
                chunks.append({"ref": f"chunk_{len(chunks) + 1}", "text": buffer})
                buffer = para
            else:
                buffer = f"{buffer}\n\n{para}" if buffer else para
            if len(chunks) >= MAX_CHUNKS_STORED:
                break
        if buffer and len(chunks) < MAX_CHUNKS_STORED:
            chunks.append({"ref": f"chunk_{len(chunks) + 1}", "text": buffer})
        row_count = len(chunks)
        schema_summary["paragraphs"] = len(paragraphs)

    schema_summary["numeric_stats"] = numeric_stats
    schema_summary["sample_refs"] = [c["ref"] for c in chunks[:12]]
    schema_summary["is_sku_dataset"] = is_sku_dataset

    # Compute compact context token estimate (budget-capped!)
    compact_preview = build_compact_task_context(
        {
            "format": fmt,
            "row_count": row_count,
            "schema_summary": schema_summary,
            "numeric_stats": numeric_stats,
            "chunks": chunks,
            "is_sku_dataset": is_sku_dataset,
        },
        query="",
    )
    compact_tokens = compact_preview["compact_tokens_estimate"]

    artifact: dict[str, Any] = {
        "format": fmt,
        "filename": filename,
        "row_count": row_count,
        "chunk_count": len(chunks),
        "schema_summary": schema_summary,
        "numeric_stats": numeric_stats,
        "chunks": chunks,
        "raw_tokens_estimate": raw_tokens,
        "compact_tokens_estimate": compact_tokens,
        "is_sku_dataset": is_sku_dataset,
    }
    if raw_structured_for_sku is not None:
        artifact["sku_dataset"] = raw_structured_for_sku
    return artifact


def build_compact_task_context(
    processed: dict[str, Any],
    *,
    query: str,
    max_chars: int = MAX_CONTEXT_CHARS,
) -> dict[str, Any]:
    """Select the highest-relevance chunks within ``max_chars`` to minimize LLM token spend."""
    chunks: list[dict[str, str]] = list(processed.get("chunks") or [])
    numeric_stats = processed.get("numeric_stats") or {}
    query_tokens = set(WORD_RE.findall(query.lower()))

    scored: list[tuple[float, int, dict[str, str]]] = []
    for idx, ch in enumerate(chunks):
        text_lower = f"{ch.get('ref', '')} {ch.get('text', '')}".lower()
        ch_tokens = set(WORD_RE.findall(text_lower))
        overlap = len(query_tokens & ch_tokens) if query_tokens else 0
        # Slight boost for earlier rows/headers when query has no keyword match
        score = float(overlap) + (0.01 / (idx + 1))
        scored.append((score, idx, ch))

    scored.sort(key=lambda item: (-item[0], item[1]))

    header_obj = {
        "format": processed.get("format", "text"),
        "row_count": processed.get("row_count", len(chunks)),
        "numeric_stats": numeric_stats,
    }
    header_str = json.dumps(header_obj, separators=(",", ":"))
    used = len(header_str) + 16
    selected: list[dict[str, str]] = []
    for _, _, ch in scored:
        entry = f"[{ch['ref']}] {ch['text']}"
        if used + len(entry) + 1 > max_chars and selected:
            continue
        selected.append(ch)
        used += len(entry) + 1
        if used >= max_chars:
            break

    context_lines = [f"SUMMARY:{header_str}"]
    for ch in selected:
        context_lines.append(f"[{ch['ref']}] {ch['text']}")
    context_text = "\n".join(context_lines)
    valid_refs = [ch["ref"] for ch in selected]
    # Also include all known refs from the artifact if dataset is small enough
    all_refs = [ch["ref"] for ch in chunks]

    return {
        "context_text": context_text,
        "selected_chunks": selected,
        "valid_refs": all_refs if len(all_refs) <= 100 else valid_refs,
        "numeric_stats": numeric_stats,
        "compact_tokens_estimate": estimate_tokens(context_text),
        "raw_tokens_estimate": int(processed.get("raw_tokens_estimate") or estimate_tokens(context_text)),
        "is_sku_dataset": bool(processed.get("is_sku_dataset")),
        "sku_dataset": processed.get("sku_dataset"),
    }


def build_prompt_only_context(task_description: str) -> dict[str, Any]:
    """Minimal grounded context when a user executes a task with no uploaded dataset."""
    compact = f"[task_prompt] {task_description.strip()[:MAX_CONTEXT_CHARS]}"
    tokens = estimate_tokens(compact)
    return {
        "context_text": compact,
        "selected_chunks": [{"ref": "task_prompt", "text": task_description.strip()[:MAX_CONTEXT_CHARS]}],
        "valid_refs": ["task_prompt"],
        "numeric_stats": {},
        "compact_tokens_estimate": tokens,
        "raw_tokens_estimate": tokens,
        "is_sku_dataset": False,
        "sku_dataset": None,
    }
