"""Redis client strictly compatible with the least-privilege appuser ACL.

Verified server ACL for ``appuser`` on Redis 8.10.1:
- Allowed key patterns: ``~cache:*`` and ``~app:*``
- Allowed commands/categories: ``-@all +@read +@write -@admin -@dangerous -@connection +select +ping``
- Pub/Sub is NOT enabled for ``appuser``, so this module avoids PUBLISH/SUBSCRIBE
  and relies exclusively on key/value, TTL, atomic counter, and stream/list operations
  under ``cache:<prefix>:*`` and ``app:<prefix>:*``.

All operations degrade gracefully without returning fake/static domain answers when
Redis is unavailable; PostgreSQL remains the authoritative source of truth.
"""

import json
import logging
from typing import Any

from redis.asyncio import Redis
from redis.exceptions import RedisError

from app.core.config import get_settings

logger = logging.getLogger(__name__)


class RedisService:
    """Async Redis wrapper enforcing ACL-safe key namespaces and error isolation."""

    def __init__(self, redis_url: str, key_prefix: str = "agentmesh", socket_timeout: float = 3.0) -> None:
        self._redis_url = redis_url.strip()
        self._prefix = key_prefix.strip(":") or "agentmesh"
        self._socket_timeout = socket_timeout
        self._client: Redis | None = None

    def _get_client(self) -> Redis | None:
        if not self._redis_url:
            return None
        if self._client is None:
            self._client = Redis.from_url(
                self._redis_url,
                decode_responses=True,
                socket_connect_timeout=self._socket_timeout,
                socket_timeout=self._socket_timeout,
                health_check_interval=30,
            )
        return self._client

    def cache_key(self, namespace: str, identifier: str) -> str:
        """Build a key under ``cache:<prefix>:<namespace>:<identifier>``."""
        return f"cache:{self._prefix}:{namespace.strip(':')}:{identifier.strip(':')}"

    def app_key(self, namespace: str, identifier: str) -> str:
        """Build a key under ``app:<prefix>:<namespace>:<identifier>``."""
        return f"app:{self._prefix}:{namespace.strip(':')}:{identifier.strip(':')}"

    async def get_json(self, key: str) -> Any | None:
        """Return cached JSON value or None on miss/outage."""
        client = self._get_client()
        if client is None:
            return None
        try:
            raw = await client.get(key)
            return json.loads(raw) if raw is not None else None
        except (RedisError, json.JSONDecodeError, OSError) as exc:
            logger.warning(
                "Redis get_json failed", extra={"structured": {"key": key, "error": type(exc).__name__}}
            )
            return None

    async def set_json(self, key: str, value: Any, ttl_seconds: int) -> bool:
        """Store JSON value with mandatory positive TTL."""
        client = self._get_client()
        if client is None or ttl_seconds <= 0:
            return False
        try:
            await client.set(key, json.dumps(value, default=str), ex=ttl_seconds)
            return True
        except (RedisError, TypeError, OSError) as exc:
            logger.warning(
                "Redis set_json failed", extra={"structured": {"key": key, "error": type(exc).__name__}}
            )
            return False

    async def delete(self, *keys: str) -> int:
        """Delete one or more namespaced keys."""
        client = self._get_client()
        if client is None or not keys:
            return 0
        try:
            return int(await client.delete(*keys))
        except (RedisError, OSError) as exc:
            logger.warning("Redis delete failed", extra={"structured": {"error": type(exc).__name__}})
            return 0

    async def claim_idempotency(
        self, scope: str, idempotency_key: str, ttl_seconds: int = 3600
    ) -> bool | None:
        """Atomically claim an idempotency key.

        Returns True if newly claimed, False if duplicate, or None if Redis is unavailable
        so callers can fall back to PostgreSQL unique constraints.
        """
        client = self._get_client()
        if client is None:
            return None
        key = self.app_key(f"idem:{scope}", idempotency_key)
        try:
            result = await client.set(key, "1", ex=ttl_seconds, nx=True)
            return bool(result)
        except (RedisError, OSError) as exc:
            logger.warning(
                "Redis idempotency check failed", extra={"structured": {"error": type(exc).__name__}}
            )
            return None

    async def check_rate_limit(
        self, bucket: str, max_requests: int, window_seconds: int
    ) -> tuple[bool, int | None]:
        """Fixed-window counter under ``app:*``. Fails open if Redis is down."""
        client = self._get_client()
        if client is None:
            return True, None
        key = self.app_key("ratelimit", bucket)
        try:
            count = await client.incr(key)
            if count == 1:
                await client.expire(key, window_seconds)
            remaining = max(0, max_requests - int(count))
            return int(count) <= max_requests, remaining
        except (RedisError, OSError) as exc:
            logger.warning("Redis rate limit failed", extra={"structured": {"error": type(exc).__name__}})
            return True, None

    async def set_emergency_stop(self, active: bool) -> bool:
        """Mirror global emergency-stop state under ``app:*`` (DB remains authoritative)."""
        client = self._get_client()
        if client is None:
            return False
        key = self.app_key("control", "emergency_stop")
        try:
            await client.set(key, "1" if active else "0")
            return True
        except (RedisError, OSError) as exc:
            logger.warning(
                "Redis emergency_stop write failed", extra={"structured": {"error": type(exc).__name__}}
            )
            return False

    async def enqueue_job(self, queue_name: str, payload: dict[str, Any]) -> bool:
        """Push a JSON job envelope onto an ACL-safe list under ``app:*`` (FIFO via LPUSH/RPOP)."""
        client = self._get_client()
        if client is None:
            return False
        key = self.app_key("queue", queue_name)
        try:
            await client.lpush(key, json.dumps(payload, default=str))
            return True
        except (RedisError, TypeError, OSError) as exc:
            logger.warning(
                "Redis enqueue_job failed",
                extra={"structured": {"queue": queue_name, "error": type(exc).__name__}},
            )
            return False

    async def dequeue_job(self, queue_name: str) -> dict[str, Any] | None:
        """Pop the oldest job envelope from an ACL-safe list under ``app:*``."""
        client = self._get_client()
        if client is None:
            return None
        key = self.app_key("queue", queue_name)
        try:
            raw = await client.rpop(key)
            if raw is None:
                return None
            data = json.loads(raw)
            return data if isinstance(data, dict) else None
        except (RedisError, json.JSONDecodeError, OSError) as exc:
            logger.warning(
                "Redis dequeue_job failed",
                extra={"structured": {"queue": queue_name, "error": type(exc).__name__}},
            )
            return None

    async def queue_length(self, queue_name: str) -> int | None:
        """Return current Redis list length, or None if Redis is unavailable."""
        client = self._get_client()
        if client is None:
            return None
        key = self.app_key("queue", queue_name)
        try:
            return int(await client.llen(key))
        except (RedisError, OSError) as exc:
            logger.warning(
                "Redis queue_length failed",
                extra={"structured": {"queue": queue_name, "error": type(exc).__name__}},
            )
            return None

    async def get_emergency_stop(self) -> bool | None:
        """Read cached emergency-stop flag; None means caller must query PostgreSQL."""
        client = self._get_client()
        if client is None:
            return None
        key = self.app_key("control", "emergency_stop")
        try:
            val = await client.get(key)
            if val is None:
                return None
            return val == "1"
        except (RedisError, OSError) as exc:
            logger.warning(
                "Redis emergency_stop read failed", extra={"structured": {"error": type(exc).__name__}}
            )
            return None

    async def health_check(self) -> dict[str, Any]:
        """Verify connectivity and ACL-compliant read/write/delete round-trip."""
        settings = get_settings()
        if not self._redis_url:
            return {"status": "unconfigured", "ok": False, "error": "REDIS_URL is missing"}
        client = self._get_client()
        assert client is not None
        probe_key = self.cache_key("health", "probe")
        try:
            pong = await client.ping()
            await client.set(probe_key, "ok", ex=15)
            read_back = await client.get(probe_key)
            await client.delete(probe_key)
            ok = bool(pong) and read_back == "ok"
            return {
                "status": "ok" if ok else "degraded",
                "ok": ok,
                "host": settings.safe_redis_host,
                "namespace_cache": f"cache:{self._prefix}:*",
                "namespace_app": f"app:{self._prefix}:*",
            }
        except (RedisError, OSError) as exc:
            return {
                "status": "error",
                "ok": False,
                "host": settings.safe_redis_host,
                "error": f"{type(exc).__name__}: {exc}",
            }

    async def close(self) -> None:
        if self._client is not None:
            await self._client.aclose()
            self._client = None


_redis_service: RedisService | None = None


def get_redis_service() -> RedisService:
    global _redis_service
    if _redis_service is None:
        settings = get_settings()
        _redis_service = RedisService(
            redis_url=settings.redis_url,
            key_prefix=settings.redis_key_prefix,
            socket_timeout=settings.redis_socket_timeout_seconds,
        )
    return _redis_service


async def close_redis_service() -> None:
    global _redis_service
    if _redis_service is not None:
        await _redis_service.close()
        _redis_service = None
