"""Synthetic dataset loader backed by Neon Object Storage with bundled fallback."""

import json
from pathlib import Path
from typing import Any

from app.services.storage_service import get_storage_service

LOCAL_DATASET_PATH = Path(__file__).resolve().parent.parent / "data" / "synthetic_supplier_dataset.json"
DEFAULT_DATASET_KEY = "datasets/synthetic_supplier_dataset.json"


def load_local_synthetic_dataset() -> dict[str, Any]:
    return json.loads(LOCAL_DATASET_PATH.read_text(encoding="utf-8"))


async def load_synthetic_dataset(object_key: str | None = None) -> tuple[dict[str, Any], str]:
    """Load synthetic dataset from Neon Object Storage when reachable, else local bundle."""
    key = object_key or DEFAULT_DATASET_KEY
    storage = get_storage_service()
    try:
        data = await storage.get_json(key)
        if isinstance(data, dict) and "affected_skus" in data:
            return data, f"neon-storage:{key}"
    except Exception:  # noqa: BLE001 - intentional fallback when local DNS/storage offline
        pass
    return load_local_synthetic_dataset(), "bundled-synthetic-json"


async def upload_default_dataset_to_storage() -> dict[str, Any] | None:
    """Upload the default synthetic manufacturing dataset to Neon Object Storage."""
    storage = get_storage_service()
    payload = load_local_synthetic_dataset()
    try:
        return await storage.put_json(DEFAULT_DATASET_KEY, payload)
    except Exception:  # noqa: BLE001
        return None


def compute_deterministic_sku_impacts(dataset: dict[str, Any]) -> list[dict[str, Any]]:
    """Ground-truth deterministic calculations used by Risk and Verification agents."""
    disruption_days = int(dataset.get("disruption_event", {}).get("disruption_days", 0))
    results: list[dict[str, Any]] = []
    for sku in dataset.get("affected_skus", []):
        buffer_days = int(sku["inventory_buffer_days"])
        daily_units = int(sku["daily_production_units"])
        unit_revenue = float(sku["unit_revenue_usd"])
        unit_margin = float(sku["unit_margin_usd"])
        sla_per_day = float(sku.get("sla_penalty_per_day_usd", 0.0))

        gap_days = max(0, disruption_days - buffer_days)
        units_at_risk = gap_days * daily_units
        revenue_at_risk = round(units_at_risk * unit_revenue, 2)
        margin_at_risk = round(units_at_risk * unit_margin, 2)
        sla_penalty = round(gap_days * sla_per_day, 2)
        results.append(
            {
                "record_id": sku["record_id"],
                "sku_id": sku["sku_id"],
                "product_name": sku["product_name"],
                "disruption_days": disruption_days,
                "inventory_buffer_days": buffer_days,
                "buffer_gap_days": gap_days,
                "units_at_risk": units_at_risk,
                "revenue_at_risk_usd": revenue_at_risk,
                "margin_at_risk_usd": margin_at_risk,
                "sla_penalty_usd": sla_penalty,
            }
        )
    return results
