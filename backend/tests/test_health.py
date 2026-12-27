"""Phase 1 foundation tests for FastAPI health endpoints and Redis ACL wrapper."""

import pytest
from httpx import ASGITransport, AsyncClient

from app.main import app
from app.services.redis_service import RedisService


@pytest.mark.asyncio
async def test_liveness_endpoint() -> None:
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        resp = await client.get("/api/health/live")
    assert resp.status_code == 200
    body = resp.json()
    assert body["status"] == "ok"
    assert body["service"] == "agentmesh-api"


@pytest.mark.asyncio
async def test_root_endpoint() -> None:
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        resp = await client.get("/")
    assert resp.status_code == 200
    assert resp.json()["tagline"] == "Discover. Collaborate. Trust."


def test_redis_key_namespaces_follow_appuser_acl() -> None:
    svc = RedisService(redis_url="", key_prefix="agentmesh")
    assert svc.cache_key("discovery", "abc").startswith("cache:agentmesh:")
    assert svc.app_key("ratelimit", "ip:1").startswith("app:agentmesh:")


@pytest.mark.asyncio
async def test_redis_graceful_fallback_when_unconfigured() -> None:
    svc = RedisService(redis_url="", key_prefix="agentmesh")
    assert await svc.get_json(svc.cache_key("k", "1")) is None
    assert await svc.set_json(svc.cache_key("k", "1"), {"a": 1}, 60) is False
    assert await svc.claim_idempotency("task", "1") is None
    allowed, remaining = await svc.check_rate_limit("bucket", 10, 60)
    assert allowed is True
    assert remaining is None
    assert await svc.get_emergency_stop() is None
