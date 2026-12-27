"""Idempotent development seed script for AgentMesh.

Seeds:
- Singleton ``network_state`` row (emergency_stop=False)
- Demo admin dashboard user (from DEMO_ADMIN_EMAIL / DEMO_ADMIN_PASSWORD env vars)
- Three built-in independent AI agents with stateless HKDF-derived Ed25519 public keys
  (private keys are NEVER stored in the database or printed).

Run from ``backend/``:
    python -m scripts.seed_dev
"""

import asyncio
import sys
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.crypto import derive_system_keypair
from app.core.security import hash_password
from app.db.session import dispose_engine, get_session_factory
from app.models.agent import Agent, AgentCapability, AgentKey, AgentPermission
from app.models.enums import AvailabilityStatus, KeyStatus, UserRole
from app.models.system import NetworkState, User

BUILTIN_AGENTS: list[dict[str, Any]] = [
    {
        "handle": "research-agent",
        "name": "Research Agent",
        "owner": "AgentMesh Core",
        "description": (
            "Extracts supplier disruption facts, affected entities, dependencies, "
            "confidence indicators, and uncertainties from synthetic manufacturing records."
        ),
        "domain": "supply-chain",
        "input_formats": ["json", "text"],
        "output_formats": ["json"],
        "capabilities": [
            ("supplier_research", "Research synthetic manufacturing supplier records", 92),
            ("evidence_extraction", "Extract structured evidence citations and IDs", 90),
            ("dependency_mapping", "Map tier-1 and tier-2 supplier dependencies", 88),
            ("structured_synthesis", "Synthesize findings into validated JSON schemas", 86),
        ],
        "permissions": [
            ("read_datasets", "synthetic-storage"),
            ("delegate_tasks", "network"),
            ("submit_results", "network"),
            ("request_verification", "network"),
        ],
    },
    {
        "handle": "risk-analysis-agent",
        "name": "Risk Analysis Agent",
        "owner": "AgentMesh Core",
        "description": (
            "Quantifies operational disruption severity, affected SKU revenue-at-risk, "
            "buffer coverage gaps, and prioritized mitigation recommendations."
        ),
        "domain": "supply-chain",
        "input_formats": ["json"],
        "output_formats": ["json"],
        "capabilities": [
            ("risk_analysis", "Evaluate operational and financial supplier risk", 93),
            ("impact_quantification", "Compute downtime, backlog, and revenue-at-risk metrics", 91),
            ("dependency_analysis", "Assess cascading bottlenecks across dependent SKUs", 87),
            ("mitigation_planning", "Produce prioritized short- and medium-term mitigations", 85),
        ],
        "permissions": [
            ("read_datasets", "synthetic-storage"),
            ("delegate_tasks", "network"),
            ("submit_results", "network"),
            ("request_verification", "network"),
        ],
    },
    {
        "handle": "verification-agent",
        "name": "Verification Agent",
        "owner": "AgentMesh Core",
        "description": (
            "Independently audits research and risk outputs using deterministic math rules, "
            "evidence citation checks, and schema acceptance criteria."
        ),
        "domain": "verification",
        "input_formats": ["json"],
        "output_formats": ["json"],
        "capabilities": [
            ("independent_verification", "Independently audit multi-agent task outputs", 95),
            ("calculation_audit", "Recompute quantitative formulas against source records", 94),
            ("evidence_validation", "Detect unsupported claims and missing evidence refs", 92),
            ("criteria_checking", "Enforce deterministic task acceptance criteria", 90),
        ],
        "permissions": [
            ("read_datasets", "synthetic-storage"),
            ("verify_outputs", "network"),
            ("submit_results", "network"),
        ],
    },
]


async def seed_all(db: AsyncSession) -> dict[str, Any]:
    """Idempotently seed singleton state, demo admin user, and 3 built-in agents."""
    settings = get_settings()
    summary: dict[str, Any] = {"network_state": "existing", "admin_user": "skipped", "agents_created": []}

    # 1. Singleton network_state
    ns = (await db.execute(select(NetworkState).where(NetworkState.id == "singleton"))).scalar_one_or_none()
    if ns is None:
        db.add(NetworkState(id="singleton", emergency_stop=False, updated_by="seed_dev"))
        summary["network_state"] = "created"

    # 2. Demo admin account (env-driven, never hardcoded password)
    if settings.demo_admin_email and settings.demo_admin_password:
        email = settings.demo_admin_email.strip().lower()
        existing_user = (await db.execute(select(User).where(User.email == email))).scalar_one_or_none()
        if existing_user is None:
            db.add(
                User(
                    email=email,
                    password_hash=hash_password(settings.demo_admin_password),
                    full_name="AgentMesh Admin",
                    role=UserRole.ADMIN.value,
                    is_active=True,
                )
            )
            summary["admin_user"] = f"created:{email}"
        else:
            summary["admin_user"] = f"existing:{email}"

    # 3. Built-in agents with deterministic HKDF-derived Ed25519 public keys
    for spec in BUILTIN_AGENTS:
        existing_agent = (
            await db.execute(select(Agent).where(Agent.handle == spec["handle"]))
        ).scalar_one_or_none()
        if existing_agent is not None:
            continue

        bundle = derive_system_keypair(settings.keystore_master_key, spec["handle"])
        agent = Agent(
            handle=spec["handle"],
            name=spec["name"],
            owner=spec["owner"],
            description=spec["description"],
            domain=spec["domain"],
            input_formats=spec["input_formats"],
            output_formats=spec["output_formats"],
            reputation_score=50.0,
            availability_status=AvailabilityStatus.AVAILABLE.value,
            is_system=True,
            is_test_account=False,
        )
        agent.capabilities = [
            AgentCapability(capability=cap, description=desc, proficiency=prof)
            for cap, desc, prof in spec["capabilities"]
        ]
        agent.permissions = [
            AgentPermission(permission=perm, scope=scope, granted_by="seed_dev")
            for perm, scope in spec["permissions"]
        ]
        agent.keys = [
            AgentKey(
                key_id=bundle.key_id,
                algorithm="Ed25519",
                public_key_b64=bundle.public_key_b64,
                status=KeyStatus.ACTIVE.value,
            )
        ]
        db.add(agent)
        summary["agents_created"].append(spec["handle"])

    await db.commit()
    return summary


async def _main() -> None:
    factory = get_session_factory()
    if factory is None:
        raise RuntimeError("DATABASE_URL is not configured.")
    async with factory() as db:
        summary = await seed_all(db)
    await dispose_engine()
    print("Seed complete:", summary)


if __name__ == "__main__":
    if sys.platform == "win32":
        asyncio.set_event_loop_policy(asyncio.WindowsSelectorEventLoopPolicy())
    asyncio.run(_main())
