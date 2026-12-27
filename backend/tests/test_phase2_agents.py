"""Phase 2 integration tests: ORM schema, RBAC, Ed25519 registry, and signed messages."""

from collections.abc import AsyncGenerator
from datetime import UTC, datetime
from uuid import uuid4

import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import get_settings
from app.core.crypto import (
    canonical_message_bytes,
    derive_system_keypair,
    generate_ed25519_keypair,
    sign_message_bytes,
)
from app.core.security import create_access_token, hash_password
from app.db.base import Base
from app.db.session import get_db
from app.main import app
from app.models.agent import Agent
from app.models.enums import MessageType, UserRole
from app.models.system import User
from app.models.trust import AuditLog, SecurityEvent
from scripts.seed_dev import seed_all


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
        # Create admin and viewer users for RBAC tests
        admin = User(
            email="admin@agentmesh.test",
            password_hash=hash_password("StrongTestPass!2026"),
            full_name="Test Admin",
            role=UserRole.ADMIN.value,
            is_active=True,
        )
        viewer = User(
            email="viewer@agentmesh.test",
            password_hash=hash_password("ViewerTestPass!2026"),
            full_name="Test Viewer",
            role=UserRole.VIEWER.value,
            is_active=True,
        )
        session.add_all([admin, viewer])
        await session.commit()

        async def _override_get_db() -> AsyncGenerator[AsyncSession, None]:
            yield session

        app.dependency_overrides[get_db] = _override_get_db
        yield session
        app.dependency_overrides.clear()

    await engine.dispose()
    get_settings.cache_clear()


def _auth_header(email: str, role: str) -> dict[str, str]:
    token = create_access_token(subject="test-sub", email=email, role=role)
    return {"Authorization": f"Bearer {token}"}


def _sign_envelope(
    *,
    sender_agent_id: str,
    private_key_b64: str,
    message_type: str = MessageType.TASK_REQUEST.value,
    payload: dict | None = None,
    message_id: str | None = None,
    idempotency_key: str | None = None,
) -> dict:
    msg_id = message_id or f"msg-{uuid4().hex[:12]}"
    corr_id = f"corr-{uuid4().hex[:12]}"
    ts = datetime.now(UTC)
    body_payload = payload or {"action": "analyse"}
    canon = canonical_message_bytes(
        message_id=msg_id,
        sender_agent_id=sender_agent_id,
        receiver_agent_id=None,
        task_id=None,
        message_type=message_type,
        payload=body_payload,
        timestamp=ts,
        correlation_id=corr_id,
    )
    return {
        "message_id": msg_id,
        "sender_agent_id": sender_agent_id,
        "receiver_agent_id": None,
        "task_id": None,
        "message_type": message_type,
        "payload": body_payload,
        "timestamp": ts.isoformat(),
        "correlation_id": corr_id,
        "idempotency_key": idempotency_key,
        "signature": sign_message_bytes(private_key_b64, canon),
    }


def _agent_payload(handle: str = "alpha-researcher", permissions: list[dict] | None = None) -> dict:
    return {
        "handle": handle,
        "name": "Alpha Researcher",
        "owner": "Dumroo Test Team",
        "description": "Synthetic supply-chain test agent",
        "domain": "supply-chain",
        "capabilities": [
            {"capability": "supplier_research", "description": "Find supplier facts", "proficiency": 90}
        ],
        "permissions": permissions
        if permissions is not None
        else [
            {"permission": "delegate_tasks", "scope": "network"},
            {"permission": "submit_results", "scope": "network"},
        ],
        "input_formats": ["json"],
        "output_formats": ["json"],
    }


@pytest.mark.asyncio
async def test_auth_login_and_rbac(db_session: AsyncSession) -> None:
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # Unauthenticated rejected
        assert (await client.get("/api/agents")).status_code == 401

        # Wrong password rejected
        bad = await client.post(
            "/api/auth/login",
            json={"email": "admin@agentmesh.test", "password": "wrong"},
        )
        assert bad.status_code == 401

        # Valid admin login
        ok = await client.post(
            "/api/auth/login",
            json={"email": "admin@agentmesh.test", "password": "StrongTestPass!2026"},
        )
        assert ok.status_code == 200
        token = ok.json()["access_token"]
        me = await client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})
        assert me.status_code == 200
        assert me.json()["role"] == "admin"

        # Viewer cannot register agents
        viewer_headers = _auth_header("viewer@agentmesh.test", "viewer")
        forbidden = await client.post("/api/agents/register", json=_agent_payload(), headers=viewer_headers)
        assert forbidden.status_code == 403


@pytest.mark.asyncio
async def test_agent_registration_duplicate_and_validation(db_session: AsyncSession) -> None:
    headers = _auth_header("admin@agentmesh.test", "admin")
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        created = await client.post("/api/agents/register", json=_agent_payload(), headers=headers)
        assert created.status_code == 201
        data = created.json()
        assert data["agent"]["reputation_score"] == 50.0
        assert data["agent"]["public_key"]
        assert data["private_key_b64"]

        # Subsequent GET must NEVER leak private_key_b64
        fetched = await client.get(f"/api/agents/{data['agent']['id']}", headers=headers)
        assert fetched.status_code == 200
        assert "private_key_b64" not in fetched.json()
        assert fetched.json()["public_key"] == data["agent"]["public_key"]

        # Duplicate handle rejected
        dup = await client.post("/api/agents/register", json=_agent_payload(), headers=headers)
        assert dup.status_code == 409

        # Invalid capability definition rejected
        bad = _agent_payload(handle="bad-cap-agent")
        bad["capabilities"] = [{"capability": "INVALID CAP!!", "proficiency": 150}]
        assert (await client.post("/api/agents/register", json=bad, headers=headers)).status_code == 422


@pytest.mark.asyncio
async def test_signed_message_verification_and_impersonation_rejection(db_session: AsyncSession) -> None:
    headers = _auth_header("admin@agentmesh.test", "admin")
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        reg = await client.post("/api/agents/register", json=_agent_payload("trusted-agent"), headers=headers)
        assert reg.status_code == 201
        agent_id = reg.json()["agent"]["id"]
        legit_priv = reg.json()["private_key_b64"]

        # Valid signature accepted; untrusted claimed reputation stripped
        valid_msg = _sign_envelope(
            sender_agent_id=agent_id,
            private_key_b64=legit_priv,
            payload={"note": "legit", "reputation_score": 99.9},
            idempotency_key="idem-msg-001",
        )
        ok_resp = await client.post("/api/messages/submit", json=valid_msg)
        assert ok_resp.status_code == 201
        assert ok_resp.json()["signature_verified"] is True
        assert "reputation_score" not in ok_resp.json()["payload"]

        # Duplicate idempotency key rejected
        dup_resp = await client.post("/api/messages/submit", json=valid_msg)
        assert dup_resp.status_code == 409

        # Forged impersonation signature using attacker's Ed25519 key rejected
        attacker_key = generate_ed25519_keypair()
        forged_msg = _sign_envelope(
            sender_agent_id=agent_id,
            private_key_b64=attacker_key.private_key_b64,
            payload={"note": "forged"},
        )
        forged_resp = await client.post("/api/messages/submit", json=forged_msg)
        assert forged_resp.status_code == 401

        # Unknown sender ID rejected
        unknown_msg = _sign_envelope(
            sender_agent_id=str(uuid4()),
            private_key_b64=attacker_key.private_key_b64,
        )
        assert (await client.post("/api/messages/submit", json=unknown_msg)).status_code == 401

        # Verify security event and victim reputation unchanged
        events = (await db_session.execute(select(SecurityEvent))).scalars().all()
        event_types = {e.event_type for e in events}
        assert "IMPERSONATION_ATTEMPT" in event_types
        assert "UNKNOWN_SENDER_IDENTITY" in event_types
        trusted_row = (
            await db_session.execute(select(Agent).where(Agent.handle == "trusted-agent"))
        ).scalar_one()
        assert trusted_row.reputation_score == 50.0

        audits = (await db_session.execute(select(AuditLog))).scalars().all()
        assert any(a.action == "AUTH_FAILURE_SIGNATURE" for a in audits)


@pytest.mark.asyncio
async def test_revoked_key_suspended_agent_and_permission_enforcement(db_session: AsyncSession) -> None:
    headers = _auth_header("admin@agentmesh.test", "admin")
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # Agent without delegate_tasks permission
        limited = await client.post(
            "/api/agents/register",
            json=_agent_payload("limited-agent", permissions=[{"permission": "read_datasets"}]),
            headers=headers,
        )
        assert limited.status_code == 201
        lim_id = limited.json()["agent"]["id"]
        lim_priv = limited.json()["private_key_b64"]
        denied_perm = await client.post(
            "/api/messages/submit",
            json=_sign_envelope(sender_agent_id=lim_id, private_key_b64=lim_priv),
        )
        assert denied_perm.status_code == 403

        # Suspend agent -> signed messages blocked with 403
        susp = await client.post(
            f"/api/agents/{lim_id}/suspend",
            json={"reason": "Testing suspension enforcement"},
            headers=headers,
        )
        assert susp.status_code == 200
        assert susp.json()["availability_status"] == "suspended"
        susp_msg = await client.post(
            "/api/messages/submit",
            json=_sign_envelope(
                sender_agent_id=lim_id,
                private_key_b64=lim_priv,
                message_type=MessageType.TASK_UPDATE.value,
            ),
        )
        assert susp_msg.status_code == 403

        # Revoke key -> signed messages rejected with 401
        rev = await client.post(
            f"/api/agents/{lim_id}/keys/revoke",
            json={"reason": "Key compromise drill"},
            headers=headers,
        )
        assert rev.status_code == 200
        assert rev.json()["active_key_id"] is None
        rev_msg = await client.post(
            "/api/messages/submit",
            json=_sign_envelope(
                sender_agent_id=lim_id,
                private_key_b64=lim_priv,
                message_type=MessageType.TASK_UPDATE.value,
            ),
        )
        assert rev_msg.status_code == 401


@pytest.mark.asyncio
async def test_hkdf_stateless_keypair_and_seed_idempotency(db_session: AsyncSession) -> None:
    k1 = derive_system_keypair("test-keystore-master-key-32-bytes!", "research-agent")
    k2 = derive_system_keypair("test-keystore-master-key-32-bytes!", "research-agent")
    k3 = derive_system_keypair("test-keystore-master-key-32-bytes!", "risk-analysis-agent")
    assert k1.public_key_b64 == k2.public_key_b64
    assert k1.key_id != k3.key_id

    first = await seed_all(db_session)
    assert len(first["agents_created"]) == 3
    second = await seed_all(db_session)
    assert second["agents_created"] == []
