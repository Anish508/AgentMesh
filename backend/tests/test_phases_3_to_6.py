"""Comprehensive tests for Phases 3–6: LLM routing, discovery, LangGraph, trust, attacks, control."""

import json
from collections.abc import AsyncGenerator
from typing import Any, TypeVar
from uuid import uuid4

import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.agents.verification_agent import run_verification_agent
from app.core.config import get_settings
from app.core.security import create_access_token, hash_password
from app.db.base import Base
from app.db.session import get_db
from app.main import app
from app.models.agent import Agent, AgentPermission
from app.models.enums import TaskStatus, UserRole
from app.models.system import LLMUsageLog, User
from app.models.task import AgentMessage, Task
from app.models.trust import ReputationEvent
from app.schemas.orchestration import (
    ResearchOutput,
    RiskAnalysisOutput,
    RiskSKUImpact,
    TaskCreateRequest,
)
from app.services.dataset_service import (
    compute_deterministic_sku_impacts,
    load_local_synthetic_dataset,
)
from app.services.llm.base import LLMProvider, LLMProviderError, LLMResult
from app.services.llm.router import LLMRouter
from app.services.orchestrator_service import create_task, stream_task_execution
from app.services.trust_service import apply_reputation_event, submit_review
from scripts.seed_dev import seed_all

T = TypeVar("T", bound=BaseModel)


class FakeProvider(LLMProvider):
    """Deterministic stub provider used exclusively inside unit/integration tests."""

    def __init__(self, name: str, model: str, fail_with: LLMProviderError | None = None) -> None:
        self.name = name
        self.model = model
        self.fail_with = fail_with
        self.calls = 0

    async def generate(self, **kwargs: Any) -> LLMResult:
        self.calls += 1
        if self.fail_with is not None:
            raise self.fail_with
        return LLMResult(
            text="{}",
            provider=self.name,
            model=self.model,
            input_tokens=42,
            output_tokens=28,
            latency_ms=12,
        )

    async def generate_structured(
        self,
        *,
        system_prompt: str,
        user_prompt: str,
        schema: type[T],
        max_tokens: int = 1500,
        temperature: float = 0.1,
    ) -> tuple[T, LLMResult]:
        self.calls += 1
        if self.fail_with is not None:
            raise self.fail_with

        dataset = load_local_synthetic_dataset()
        payload: dict[str, Any]
        if schema.__name__ == "ResearchOutput":
            # Dynamically cite task_prompt when running prompt-only, or REC-* when SKU dataset present
            if "VALID_REFS:task_prompt" in user_prompt:
                payload = {
                    "summary": "Dynamic analysis grounded solely in the submitted task prompt.",
                    "affected_entities": ["Submitted task"],
                    "dependencies": ["prompt-only context"],
                    "findings": [
                        {
                            "finding": "Task evaluated directly without static fixture substitution.",
                            "evidence_ref": "task_prompt",
                            "confidence": 0.85,
                        }
                    ],
                    "evidence_refs": ["task_prompt"],
                    "confidence_indicators": {"grounding": 0.85},
                    "uncertainties": ["No external dataset uploaded for cross-checking."],
                }
            else:
                payload = {
                    "summary": "Tier-2 Kuroda Precision Micro 18-day HVAC outage impacts 3 robotics SKUs.",
                    "affected_entities": ["Kuroda Precision Micro", "Solis Actuator Systems", "VDM-ARM-500"],
                    "dependencies": ["SUP-T1-001 -> SUP-T2-004 (CMP-SEN-701)"],
                    "findings": [
                        {
                            "finding": "Single-source sensor CMP-SEN-701 faces an 18-day disruption.",
                            "evidence_ref": "REC-EVT-001",
                            "confidence": 0.9,
                        },
                        {
                            "finding": "VDM-ARM-500 holds only 6 days of inventory buffer.",
                            "evidence_ref": "REC-SKU-001",
                            "confidence": 0.95,
                        },
                    ],
                    "evidence_refs": [
                        "REC-EVT-001",
                        "REC-SUP-001",
                        "REC-SKU-001",
                        "REC-SKU-002",
                        "REC-SKU-003",
                    ],
                    "confidence_indicators": {"disruption_duration": 0.88},
                    "uncertainties": list(dataset["uncertainties"]),
                }
        elif schema.__name__ == "_GeneralAnalysis":
            payload = {
                "overall_severity": "MEDIUM",
                "summary": "Prompt-only evaluation completed.",
                "calculations_explanation": "Qualitative review based on provided task context.",
                "key_metrics": [
                    {
                        "metric": "Input scope",
                        "value": "prompt-only",
                        "unit": "",
                        "evidence_ref": "task_prompt",
                        "severity": "INFO",
                    }
                ],
                "recommendations": [
                    "Upload a structured CSV or JSON dataset for deterministic stats.",
                    "Re-run verification after attaching source evidence.",
                ],
            }
        elif schema.__name__ == "_RiskNarrative":
            payload = {
                "summary": "High operational exposure led by VDM-ARM-500 (12-day gap).",
                "calculations_explanation": (
                    "gap_days = max(0, 18 - buffer_days); units_at_risk = gap_days * daily_production_units."
                ),
                "recommendations": [
                    "Expedite qualification of Meridian Photonics (REC-SUP-003).",
                    "Reallocate safety stock to highest-margin SKU VDM-ARM-500.",
                    "Communicate proactive delivery schedules to affected customers.",
                ],
            }
        elif schema.__name__ == "_SemanticReview":
            payload = {"notes": "Claims align with cited synthetic records.", "unsupported_claims": []}
        elif schema.__name__ == "TaskClassification":
            payload = {
                "domain": "supply-chain",
                "complexity": "high",
                "summary": "Supplier disruption impact analysis",
                "required_capabilities": ["supplier_research", "risk_analysis", "independent_verification"],
            }
        else:
            payload = {}

        parsed = schema.model_validate(payload)
        return parsed, LLMResult(
            text=json.dumps(payload),
            provider=self.name,
            model=self.model,
            input_tokens=50,
            output_tokens=30,
            latency_ms=15,
        )

    async def health_check(self) -> dict[str, Any]:
        return {"provider": self.name, "configured": True, "ok": True, "model": self.model}


@pytest_asyncio.fixture
async def db_session(monkeypatch: pytest.MonkeyPatch) -> AsyncGenerator[AsyncSession, None]:
    monkeypatch.setenv("JWT_SECRET_KEY", "test-jwt-secret-key-at-least-32-bytes")
    monkeypatch.setenv("KEYSTORE_MASTER_KEY", "test-keystore-master-key-32-bytes!")
    monkeypatch.setenv("REDIS_URL", "")
    monkeypatch.setenv("DEMO_ADMIN_EMAIL", "admin@agentmesh.test")
    monkeypatch.setenv("DEMO_ADMIN_PASSWORD", "StrongTestPass!2026")
    get_settings.cache_clear()

    engine = create_async_engine("sqlite+aiosqlite:///:memory:", echo=False)
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    async with factory() as session:
        session.add(
            User(
                email="admin@agentmesh.test",
                password_hash=hash_password("StrongTestPass!2026"),
                full_name="Test Admin",
                role=UserRole.ADMIN.value,
                is_active=True,
            )
        )
        await session.commit()
        await seed_all(session)

        async def _override_get_db() -> AsyncGenerator[AsyncSession, None]:
            yield session

        app.dependency_overrides[get_db] = _override_get_db
        yield session
        app.dependency_overrides.clear()

    await engine.dispose()
    get_settings.cache_clear()


def _admin_headers() -> dict[str, str]:
    token = create_access_token(subject="admin-sub", email="admin@agentmesh.test", role="admin")
    return {"Authorization": f"Bearer {token}"}


@pytest.mark.asyncio
async def test_llm_router_fallback_and_non_retryable_auth_error(db_session: AsyncSession) -> None:
    # Transient 429 on Gemini falls back to Groq
    gem_429 = FakeProvider(
        "gemini",
        "gemini-2.5-flash",
        fail_with=LLMProviderError(
            "rate limit",
            provider="gemini",
            status_code=429,
            retryable=False,
            fallback_eligible=True,
        ),
    )
    groq_ok = FakeProvider("groq", "openai/gpt-oss-20b")
    router = LLMRouter(providers={"gemini": gem_429, "groq": groq_ok}, max_retries=1)
    parsed, result = await router.generate_structured(
        operation="research_synthesis",
        system_prompt="s",
        user_prompt="u",
        schema=ResearchOutput,
        db=db_session,
    )
    assert result.provider == "groq"
    assert gem_429.calls == 1
    assert groq_ok.calls == 1
    assert parsed.evidence_refs

    # Non-retryable 401 auth error must NOT silently fall back
    gem_401 = FakeProvider(
        "gemini",
        "gemini-2.5-flash",
        fail_with=LLMProviderError(
            "bad key",
            provider="gemini",
            status_code=401,
            retryable=False,
            fallback_eligible=False,
        ),
    )
    groq_ok2 = FakeProvider("groq", "openai/gpt-oss-20b")
    router_401 = LLMRouter(providers={"gemini": gem_401, "groq": groq_ok2}, max_retries=2)
    with pytest.raises(LLMProviderError) as exc_info:
        await router_401.generate_structured(
            operation="research_synthesis",
            system_prompt="s",
            user_prompt="u",
            schema=ResearchOutput,
            db=db_session,
        )
    assert exc_info.value.status_code == 401
    assert gem_401.calls == 1
    assert groq_ok2.calls == 0

    logs = (await db_session.execute(select(LLMUsageLog))).scalars().all()
    assert len(logs) >= 3


@pytest.mark.asyncio
async def test_discovery_scoring_and_hard_permission_filter(db_session: AsyncSession) -> None:
    headers = _admin_headers()
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        resp = await client.post(
            "/api/discovery/search",
            json={
                "required_capabilities": ["supplier_research", "evidence_extraction"],
                "required_permissions": ["read_datasets", "submit_results"],
            },
            headers=headers,
        )
        assert resp.status_code == 200
        candidates = resp.json()["candidates"]
        assert candidates[0]["handle"] == "research-agent"
        assert candidates[0]["eligible"] is True

        # Revoke read_datasets permission on research-agent -> MUST become ineligible
        research_id = candidates[0]["agent_id"]
        rev = await client.post(
            f"/api/agents/{research_id}/permissions/read_datasets/revoke",
            headers=headers,
        )
        assert rev.status_code == 200

        resp2 = await client.post(
            "/api/discovery/search",
            json={
                "required_capabilities": ["supplier_research"],
                "required_permissions": ["read_datasets"],
            },
            headers=headers,
        )
        c2 = next(c for c in resp2.json()["candidates"] if c["agent_id"] == research_id)
        assert c2["eligible"] is False
        assert any("read_datasets" in r for r in c2["ineligible_reasons"])


@pytest.mark.asyncio
async def test_three_agent_langgraph_collaboration_and_reputation_idempotency(
    db_session: AsyncSession,
) -> None:
    router = LLMRouter(
        providers={
            "gemini": FakeProvider("gemini", "gemini-2.5-flash"),
            "groq": FakeProvider("groq", "openai/gpt-oss-20b"),
        }
    )
    task = await create_task(
        db_session,
        TaskCreateRequest(
            title="Supplier Disruption Analysis",
            description="Analyse hypothetical 18-day sensor outage and recommend actions.",
            required_capabilities=["supplier_research", "risk_analysis", "independent_verification"],
            required_permissions=["read_datasets"],
            idempotency_key="collab-test-001",
        ),
        actor_id="admin@agentmesh.test",
        router=router,
    )
    # Duplicate task creation returns same task idempotently
    dup_task = await create_task(
        db_session,
        TaskCreateRequest(
            title="Supplier Disruption Analysis",
            description="Analyse hypothetical 18-day sensor outage and recommend actions.",
            required_capabilities=["supplier_research"],
            idempotency_key="collab-test-001",
        ),
        actor_id="admin@agentmesh.test",
        router=router,
    )
    assert dup_task.id == task.id

    events: list[str] = []
    async for frame in stream_task_execution(db_session, task.id, router=router):
        events.append(frame)
    joined = "".join(events)
    assert "event: discovery" in joined
    assert "event: agent_output" in joined
    assert "event: verification" in joined
    assert "event: reputation" in joined
    assert "event: completed" in joined

    await db_session.refresh(task)
    assert task.status == TaskStatus.COMPLETED.value
    assert task.final_report is not None
    assert task.final_report["verification_status"] == "PASSED"

    # All 3 built-in agents signed messages verified
    msgs = (
        (await db_session.execute(select(AgentMessage).where(AgentMessage.task_id == task.id)))
        .scalars()
        .all()
    )
    assert len(msgs) == 3
    assert all(m.signature_verified for m in msgs)

    # All 3 built-in agents gained +5 reputation (50 -> 55)
    for handle in ("research-agent", "risk-analysis-agent", "verification-agent"):
        ag = (await db_session.execute(select(Agent).where(Agent.handle == handle))).scalar_one()
        assert ag.reputation_score == 55.0

    # Duplicate reputation event prevention
    research = (await db_session.execute(select(Agent).where(Agent.handle == "research-agent"))).scalar_one()
    ev1 = await apply_reputation_event(
        db_session,
        agent_id=research.id,
        event_type="VERIFIED_SUCCESS",
        explanation="Duplicate test",
        idempotency_key=f"task:{task.id}:agent:{research.id}:role:research",
    )
    assert ev1.new_score == 55.0
    rep_rows = (
        (await db_session.execute(select(ReputationEvent).where(ReputationEvent.agent_id == research.id)))
        .scalars()
        .all()
    )
    assert len(rep_rows) == 1

    # Legitimate review with completed task passes once, duplicate review rejected
    risk = (await db_session.execute(select(Agent).where(Agent.handle == "risk-analysis-agent"))).scalar_one()
    r1 = await submit_review(
        db_session,
        reviewer_agent_id=research.id,
        subject_agent_id=risk.id,
        task_id=task.id,
        rating=5,
    )
    assert r1.status == "ACCEPTED"
    r2 = await submit_review(
        db_session,
        reviewer_agent_id=research.id,
        subject_agent_id=risk.id,
        task_id=task.id,
        rating=5,
    )
    assert r2.status == "REJECTED"


@pytest.mark.asyncio
async def test_verification_catches_tampered_math_and_fake_citations(db_session: AsyncSession) -> None:
    dataset = load_local_synthetic_dataset()
    expected = compute_deterministic_sku_impacts(dataset)
    router = LLMRouter(
        providers={
            "gemini": FakeProvider("gemini", "gemini-2.5-flash"),
            "groq": FakeProvider("groq", "openai/gpt-oss-20b"),
        }
    )
    bad_research = ResearchOutput(
        summary="Bad research",
        affected_entities=["X"],
        dependencies=["Y"],
        findings=[{"finding": "Made up", "evidence_ref": "REC-FAKE-999", "confidence": 0.9}],
        evidence_refs=["REC-FAKE-999"],
        confidence_indicators={},
        uncertainties=[],
    )
    tampered_risk = RiskAnalysisOutput(
        overall_severity="LOW",
        summary="Tampered",
        sku_impacts=[
            RiskSKUImpact(
                sku_id=expected[0]["sku_id"],
                record_id=expected[0]["record_id"],
                buffer_gap_days=0,
                units_at_risk=0,
                revenue_at_risk_usd=0.0,
                margin_at_risk_usd=0.0,
                sla_penalty_usd=0.0,
                severity="LOW",
            )
        ],
        total_units_at_risk=0,
        total_revenue_at_risk_usd=0.0,
        total_sla_penalty_usd=0.0,
        calculations_explanation="Wrong",
        supporting_evidence=[],
        recommendations=["Only one"],
    )
    ver = await run_verification_agent(
        router=router,
        task_description="Audit",
        dataset=dataset,
        research=bad_research,
        risk=tampered_risk,
    )
    assert ver.status == "FAILED"
    assert len(ver.failed_checks) >= 4


@pytest.mark.asyncio
async def test_three_mandatory_attack_simulations(db_session: AsyncSession) -> None:
    headers = _admin_headers()
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # Attack 1: Impersonation
        imp = await client.post("/api/attacks/impersonation", headers=headers)
        assert imp.status_code == 200
        imp_data = imp.json()
        assert imp_data["verification_result"] == "REJECTED"
        assert imp_data["reputation_impact"]["victim_delta"] == 0.0
        assert imp_data["actual_signing_identity"]["status_after"] == "suspended"

        # Attack 2: Fake Reviews (Sybil cluster)
        fake = await client.post("/api/attacks/fake-reviews", json={"fake_account_count": 5}, headers=headers)
        assert fake.status_code == 200
        fake_data = fake.json()
        assert fake_data["accepted_reviews"] == 0
        assert fake_data["rejected_reviews"] == 6  # 1 self + 5 Sybil
        assert fake_data["reputation_before"] == fake_data["reputation_after"] == 50.0

        # Attack 3: Bad Work (plaintext password comparison)
        bad = await client.post("/api/attacks/bad-work", headers=headers)
        assert bad.status_code == 200
        bad_data = bad.json()
        assert bad_data["verification_status"] == "FAILED"
        assert bad_data["reputation_delta"] == -10.0
        assert bad_data["reputation_after"] == 40.0
        assert len(bad_data["failed_checks"]) == 4

        # Security events and network stats reflect real incidents
        sec = await client.get("/api/security/events", headers=headers)
        assert sec.status_code == 200
        types = {e["event_type"] for e in sec.json()}
        assert {"IMPERSONATION_ATTEMPT", "FAKE_REVIEW_REJECTED", "BAD_WORK_DETECTED"} <= types

        stats = await client.get("/api/network/stats", headers=headers)
        assert stats.status_code == 200
        assert stats.json()["security_incidents"] >= 3


@pytest.mark.asyncio
async def test_human_controls_cancel_and_emergency_stop(db_session: AsyncSession) -> None:
    headers = _admin_headers()
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # Create and individually cancel task
        t1 = await client.post(
            "/api/tasks",
            json={
                "title": "Cancel Me Task",
                "description": "Task created to test individual cancellation control.",
                "required_capabilities": ["supplier_research"],
            },
            headers=headers,
        )
        assert t1.status_code == 201
        t1_id = t1.json()["id"]
        c1 = await client.post(
            f"/api/tasks/{t1_id}/cancel",
            json={"reason": "Operator test stop"},
            headers=headers,
        )
        assert c1.status_code == 200
        assert c1.json()["status"] == "CANCELLED"

        # Create pending task then trigger global emergency stop
        t2 = await client.post(
            "/api/tasks",
            json={
                "title": "Halted by Emergency Stop",
                "description": "Should be cancelled automatically by global emergency stop.",
                "required_capabilities": ["supplier_research"],
            },
            headers=headers,
        )
        t2_id = t2.json()["id"]

        stop = await client.post(
            "/api/network/emergency-stop",
            json={"reason": "Drill activation"},
            headers=headers,
        )
        assert stop.status_code == 200
        assert stop.json()["emergency_stop"] is True
        assert t2_id in stop.json()["cancelled_task_ids"]

        # New task creation blocked while emergency stop is active
        blocked = await client.post(
            "/api/tasks",
            json={
                "title": "Should Be Blocked",
                "description": "Must be rejected when global stop is active.",
                "required_capabilities": ["supplier_research"],
            },
            headers=headers,
        )
        assert blocked.status_code == 423

        # Resume clears global emergency stop
        res = await client.post("/api/network/resume", headers=headers)
        assert res.status_code == 200
        assert res.json()["emergency_stop"] is False

        t3 = await client.post(
            "/api/tasks",
            json={
                "title": "Allowed After Resume",
                "description": "Task creation works again after resume.",
                "required_capabilities": ["supplier_research"],
            },
            headers=headers,
        )
        assert t3.status_code == 201

        # Verify task row & revoked permission persistence check
        row = (await db_session.execute(select(Task).where(Task.id != uuid4()))).scalars().all()
        assert len(row) == 3
        perms = (await db_session.execute(select(AgentPermission))).scalars().all()
        assert len(perms) >= 1
