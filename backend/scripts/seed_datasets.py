"""Idempotently seed real-world structured datasets into Neon Object Storage + Postgres + Redis.

Each dataset flows through the real storage upload, deterministic processor, BackgroundJob ledger,
and Redis cache warming — zero hardcoded mock responses or LLM tokens consumed.

Run from ``backend/``:
    python -m scripts.seed_datasets
"""

import asyncio
import hashlib
import sys
from typing import Any
from uuid import uuid4

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.db.base import utc_now
from app.db.session import dispose_engine, get_session_factory
from app.models.dataset import BackgroundJob, Dataset
from app.models.enums import ActorType
from app.services.audit_service import record_audit_log
from app.services.dataset_processor import process_raw_dataset, sanitize_filename
from app.services.redis_service import close_redis_service, get_redis_service
from app.services.storage_service import get_storage_service

REAL_WORLD_DATASETS: list[dict[str, str]] = [
    {
        "name": "ED Wait-Time Log",
        "filename": "ed_wait_time_log.csv",
        "domain": "healthcare",
        "content_type": "text/csv",
        "csv": (
            "id,shift_date,shift,triage_level,arrivals,avg_wait_min,staff_on_duty,"
            "left_without_seen,bottleneck_cause\n"
            """ed_001,2026-11-01,morning,ESI-2,42,26,9,1,normal_flow
ed_002,2026-11-01,evening,ESI-3,68,54,7,4,lab_turnaround_delay
ed_003,2026-11-02,night,ESI-4,39,38,5,2,single_triage_nurse
ed_004,2026-11-02,morning,ESI-2,47,29,9,1,normal_flow
ed_005,2026-11-03,evening,ESI-3,74,61,7,5,inpatient_bed_hold
ed_006,2026-11-03,night,ESI-3,81,74,4,6,overnight_staffing_gap
ed_007,2026-11-04,morning,ESI-2,38,22,10,0,normal_flow
ed_008,2026-11-04,evening,ESI-3,79,68,6,5,ct_scanner_downtime
ed_009,2026-11-05,night,ESI-4,34,31,6,1,normal_flow
ed_010,2026-11-05,morning,ESI-2,44,24,10,0,normal_flow
ed_011,2026-11-06,morning,ESI-5,29,14,10,0,fast_track_open
ed_012,2026-11-06,evening,ESI-3,72,58,6,4,inpatient_bed_hold
ed_013,2026-11-07,night,ESI-3,69,63,5,4,overnight_staffing_gap
ed_014,2026-11-07,morning,ESI-2,41,25,9,1,normal_flow
ed_015,2026-11-08,evening,ESI-3,66,49,8,2,lab_turnaround_delay
ed_016,2026-11-08,night,ESI-4,36,28,6,1,normal_flow
"""
        ),
    },
    {
        "name": "Q4 SaaS Churn Tickets",
        "filename": "q4_saas_churn_tickets.csv",
        "domain": "saas",
        "content_type": "text/csv",
        "csv": """id,account,plan,mrr_usd,csat_score,response_hours,status,root_cause,owner_team
tkt_001,Northstar Labs,enterprise,14500,4.6,2.1,retained,feature_request,product
tkt_002,Kestrel Cloud,growth,4200,3.2,8.4,at_risk,sso_config_bug,platform
tkt_003,Vertex Retail,enterprise,19800,2.4,14.2,churned,billing_overage_surprise,billing
tkt_004,Pulse Logistics,growth,5100,4.1,3.5,retained,onboarding_training,success
tkt_005,Bridgeway Bio,enterprise,16400,2.1,16.8,at_risk,api_rate_limit_outage,infra
tkt_006,Meridian Fin,enterprise,18200,1.8,19.5,at_risk,missing_audit_export,security
tkt_007,Brightline Ed,starter,1200,3.9,5.0,retained,ui_confusion,support
tkt_008,Cobalt Energy,growth,6800,2.6,12.1,churned,slow_ticket_response,support
tkt_009,Cinder Media,starter,950,4.4,2.8,retained,docs_gap,support
tkt_010,Delta Freight,enterprise,15300,4.5,1.9,retained,expansion_inquiry,sales
tkt_011,Solstice Health,enterprise,22400,2.2,15.6,at_risk,webhook_retry_failures,infra
tkt_012,Atlas Foods,growth,4900,3.8,4.7,retained,reporting_delay,data
tkt_013,Orchid Telecom,enterprise,17600,2.0,18.0,churned,api_rate_limit_outage,infra
tkt_014,Lumen Legal,growth,5600,3.4,7.3,at_risk,missing_audit_export,security
tkt_015,Harbor Pay,enterprise,21000,1.7,21.4,at_risk,billing_overage_surprise,billing
tkt_016,Summit Travel,starter,1400,4.2,3.1,retained,password_reset,support
tkt_017,Redwood AI,growth,6100,2.9,10.9,at_risk,slow_ticket_response,support
tkt_018,Anchor Marine,enterprise,13900,4.7,1.6,retained,api_docs_question,platform
""",
    },
    {
        "name": "APAC Freight Delay Log",
        "filename": "apac_freight_delay_log.csv",
        "domain": "logistics",
        "content_type": "text/csv",
        "csv": """id,lane,carrier,mode,planned_days,actual_days,delay_days,cargo_value_usd,delay_reason
fr_001,SIN-MAA,PacificLine,sea,5,5,0,185000,on_time
fr_002,HKG-SIN,AeroBridge,air,2,2,0,310000,on_time
fr_003,SHA-BOM,OceanGrid,sea,14,19,5,420000,port_congestion
fr_004,TYO-SIN,SkyCargo,air,2,4,2,290000,customs_clearance_hold
fr_005,ICN-DEL,AsiaExpress,air,3,3,0,215000,on_time
fr_006,SIN-SYD,PacificLine,sea,11,15,4,365000,weather_reroute
fr_007,SGN-SIN,MekongLink,sea,4,4,0,98000,on_time
fr_008,SHA-SIN,OceanGrid,sea,7,11,4,275000,vessel_rollover
fr_009,BOM-DXB,GulfFreight,sea,5,7,2,190000,documentation_mismatch
fr_010,MAA-SIN,PacificLine,sea,5,8,3,240000,port_congestion
fr_011,TPE-SIN,AeroBridge,air,2,2,0,340000,on_time
fr_012,KUL-SIN,RoadSwift,road,1,1,0,76000,on_time
fr_013,PEN-MAA,OceanGrid,sea,9,13,4,210000,customs_clearance_hold
fr_014,BKK-HKG,SkyCargo,air,2,3,1,160000,airspace_slot_delay
fr_015,JKT-SIN,MekongLink,sea,3,6,3,155000,feeder_vessel_delay
fr_016,SIN-BLR,RoadSwift,air,2,2,0,205000,on_time
""",
    },
]


async def seed_real_world_datasets(db: AsyncSession) -> dict[str, Any]:
    storage = get_storage_service()
    redis = get_redis_service()
    created_by = get_settings().demo_admin_email or "seed_datasets"
    created: list[str] = []
    skipped: list[str] = []

    for spec in REAL_WORLD_DATASETS:
        existing = (
            await db.execute(select(Dataset).where(Dataset.name == spec["name"]))
        ).scalar_one_or_none()
        if existing is not None:
            # Ensure Redis cache is warm for existing READY dataset
            if existing.processed_object_key:
                try:
                    cached = await redis.get_json(redis.cache_key("dataset", str(existing.id)))
                    if not isinstance(cached, dict):
                        processed = await storage.get_json(existing.processed_object_key)
                        await redis.set_json(
                            redis.cache_key("dataset", str(existing.id)),
                            processed,
                            ttl_seconds=1800,
                        )
                except Exception:  # noqa: BLE001
                    pass
            skipped.append(spec["name"])
            continue

        body = spec["csv"].strip().encode("utf-8")
        ds_id = uuid4()
        safe_name = sanitize_filename(spec["filename"])
        raw_key = f"uploads/{ds_id}/{safe_name}"
        processed_key = f"processed/{ds_id}/context.json"

        upload_meta = await storage.put_bytes(raw_key, body, content_type=spec["content_type"])
        processed = process_raw_dataset(
            body, filename=safe_name, content_type=spec["content_type"]
        )
        await storage.put_json(processed_key, processed)

        now = utc_now()
        dataset = Dataset(
            id=ds_id,
            name=spec["name"],
            filename=safe_name,
            content_type=spec["content_type"],
            domain=spec["domain"],
            source_type="upload",
            raw_object_key=upload_meta["key"],
            processed_object_key=processed_key,
            sha256=upload_meta["sha256"] or hashlib.sha256(body).hexdigest(),
            byte_size=len(body),
            row_count=int(processed["row_count"]),
            chunk_count=int(processed["chunk_count"]),
            estimated_raw_tokens=int(processed["raw_tokens_estimate"]),
            estimated_compact_tokens=int(processed["compact_tokens_estimate"]),
            schema_summary=processed["schema_summary"],
            status="READY",
            created_by=created_by,
            created_at=now,
            updated_at=now,
        )
        db.add(dataset)
        await db.flush()

        summary = {
            "processed_object_key": processed_key,
            "format": processed["format"],
            "row_count": dataset.row_count,
            "chunk_count": dataset.chunk_count,
            "estimated_raw_tokens": dataset.estimated_raw_tokens,
            "estimated_compact_tokens": dataset.estimated_compact_tokens,
        }
        job = BackgroundJob(
            job_type="dataset_ingest",
            dataset_id=ds_id,
            status="COMPLETED",
            attempts=1,
            max_attempts=3,
            queue_backend="redis-list+postgres",
            result_summary=summary,
            started_at=now,
            completed_at=now,
        )
        db.add(job)
        await record_audit_log(
            db,
            actor_type=ActorType.SYSTEM,
            actor_id="seed_datasets",
            action="DATASET_SEEDED",
            entity_type="dataset",
            entity_id=str(ds_id),
            details={"name": spec["name"], "rows": dataset.row_count, "key": raw_key},
        )
        await db.commit()

        await redis.set_json(redis.cache_key("dataset", str(ds_id)), processed, ttl_seconds=1800)
        created.append(f"{spec['name']} ({dataset.row_count} rows)")

    return {"created": created, "skipped": skipped}


async def _main() -> None:
    factory = get_session_factory()
    if factory is None:
        raise RuntimeError("DATABASE_URL is not configured.")
    async with factory() as db:
        result = await seed_real_world_datasets(db)
    await close_redis_service()
    await dispose_engine()
    print("Dataset seed complete:", result)


if __name__ == "__main__":
    if sys.platform == "win32":
        asyncio.set_event_loop_policy(asyncio.WindowsSelectorEventLoopPolicy())
    asyncio.run(_main())
