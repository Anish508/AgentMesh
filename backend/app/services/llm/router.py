"""Intelligent LLM router with routing policy, backoff, fallback, caching, and usage logs."""

import asyncio
import hashlib
import json
import logging
import random
from typing import Any, TypeVar
from uuid import UUID

from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.models.system import LLMUsageLog
from app.services.llm.base import LLMProvider, LLMProviderError, LLMResult
from app.services.llm.gemini_provider import GeminiProvider
from app.services.llm.groq_provider import GroqProvider
from app.services.redis_service import get_redis_service

logger = logging.getLogger(__name__)
T = TypeVar("T", bound=BaseModel)

DEFAULT_OPERATION_ROUTING: dict[str, str] = {
    "task_classification": "groq",
    "capability_extraction": "groq",
    "task_decomposition": "groq",
    "verification_assistance": "groq",
    "dataset_qa": "groq",
    "research_synthesis": "gemini",
    "risk_analysis": "gemini",
}

CACHEABLE_OPERATIONS: frozenset[str] = frozenset(
    {
        "task_classification",
        "capability_extraction",
        "task_decomposition",
        "verification_assistance",
        "dataset_qa",
        "research_synthesis",
        "risk_analysis",
    }
)


class LLMRouter:
    """Central entry point for all Gemini/Groq calls in AgentMesh."""

    def __init__(
        self,
        *,
        providers: dict[str, LLMProvider] | None = None,
        routing: dict[str, str] | None = None,
        max_retries: int = 2,
        max_concurrency: int = 4,
    ) -> None:
        settings = get_settings()
        self._default_provider = settings.default_llm_provider.strip().lower() or "groq"
        self._routing = routing or dict(DEFAULT_OPERATION_ROUTING)
        self._max_retries = max_retries
        self._semaphore = asyncio.Semaphore(max_concurrency)
        self._providers: dict[str, LLMProvider] = providers or {
            "gemini": GeminiProvider(api_key=settings.gemini_api_key, model=settings.gemini_model),
            "groq": GroqProvider(api_key=settings.groq_api_key, model=settings.groq_model),
        }

    def select_provider_order(self, operation: str) -> list[str]:
        primary = self._routing.get(operation, self._default_provider)
        if primary not in self._providers:
            primary = next(iter(self._providers))
        secondaries = [name for name in self._providers if name != primary]
        return [primary, *secondaries]

    def _cache_key(self, operation: str, schema_name: str, system_prompt: str, user_prompt: str) -> str:
        digest = hashlib.sha256(
            f"{operation}|{schema_name}|{system_prompt}|{user_prompt}".encode()
        ).hexdigest()[:24]
        return get_redis_service().cache_key(f"llm:{operation}", digest)

    async def _log_usage(
        self,
        db: AsyncSession | None,
        *,
        operation: str,
        provider: str,
        model: str,
        agent_id: UUID | None,
        task_id: UUID | None,
        input_tokens: int | None,
        output_tokens: int | None,
        latency_ms: int,
        retry_count: int,
        cache_hit: bool,
        error_status: str | None,
    ) -> None:
        logger.info(
            "llm_call",
            extra={
                "structured": {
                    "operation": operation,
                    "provider": provider,
                    "model": model,
                    "task_id": str(task_id) if task_id else None,
                    "input_tokens": input_tokens,
                    "output_tokens": output_tokens,
                    "latency_ms": latency_ms,
                    "retry_count": retry_count,
                    "cache_hit": cache_hit,
                    "error_status": error_status,
                }
            },
        )
        if db is None:
            return
        db.add(
            LLMUsageLog(
                provider=provider,
                model=model,
                operation=operation,
                agent_id=agent_id,
                task_id=task_id,
                input_tokens=input_tokens,
                output_tokens=output_tokens,
                latency_ms=latency_ms,
                retry_count=retry_count,
                cache_hit=cache_hit,
                error_status=error_status,
            )
        )
        await db.flush()

    async def generate_structured(
        self,
        *,
        operation: str,
        system_prompt: str,
        user_prompt: str,
        schema: type[T],
        db: AsyncSession | None = None,
        agent_id: UUID | None = None,
        task_id: UUID | None = None,
        max_tokens: int = 1600,
        temperature: float = 0.1,
    ) -> tuple[T, LLMResult]:
        """Run a routed structured LLM call with cache, retries, and transient fallback."""
        redis = get_redis_service()
        cache_enabled = operation in CACHEABLE_OPERATIONS
        ckey = self._cache_key(operation, schema.__name__, system_prompt, user_prompt)

        if cache_enabled:
            cached = await redis.get_json(ckey)
            if isinstance(cached, dict) and "data" in cached:
                parsed = schema.model_validate(cached["data"])
                meta = cached.get("meta", {})
                result = LLMResult(
                    text=json.dumps(cached["data"]),
                    provider=str(meta.get("provider", "cache")),
                    model=str(meta.get("model", "cached")),
                    input_tokens=0,
                    output_tokens=0,
                    latency_ms=0,
                    retry_count=0,
                    cache_hit=True,
                )
                await self._log_usage(
                    db,
                    operation=operation,
                    provider=result.provider,
                    model=result.model,
                    agent_id=agent_id,
                    task_id=task_id,
                    input_tokens=0,
                    output_tokens=0,
                    latency_ms=0,
                    retry_count=0,
                    cache_hit=True,
                    error_status=None,
                )
                return parsed, result

        order = self.select_provider_order(operation)
        last_error: LLMProviderError | None = None

        async with self._semaphore:
            for provider_index, provider_name in enumerate(order):
                provider = self._providers[provider_name]
                retries = 0
                while True:
                    try:
                        parsed, result = await provider.generate_structured(
                            system_prompt=system_prompt,
                            user_prompt=user_prompt,
                            schema=schema,
                            max_tokens=max_tokens,
                            temperature=temperature,
                        )
                        final_result = LLMResult(
                            text=result.text,
                            provider=result.provider,
                            model=result.model,
                            input_tokens=result.input_tokens,
                            output_tokens=result.output_tokens,
                            latency_ms=result.latency_ms,
                            retry_count=retries,
                            cache_hit=False,
                        )
                        await self._log_usage(
                            db,
                            operation=operation,
                            provider=final_result.provider,
                            model=final_result.model,
                            agent_id=agent_id,
                            task_id=task_id,
                            input_tokens=final_result.input_tokens,
                            output_tokens=final_result.output_tokens,
                            latency_ms=final_result.latency_ms,
                            retry_count=retries,
                            cache_hit=False,
                            error_status=None,
                        )
                        if cache_enabled:
                            await redis.set_json(
                                ckey,
                                {
                                    "data": parsed.model_dump(mode="json"),
                                    "meta": {
                                        "provider": final_result.provider,
                                        "model": final_result.model,
                                    },
                                },
                                ttl_seconds=3600,
                            )
                        return parsed, final_result
                    except LLMProviderError as exc:
                        last_error = exc
                        await self._log_usage(
                            db,
                            operation=operation,
                            provider=provider_name,
                            model=provider.model,
                            agent_id=agent_id,
                            task_id=task_id,
                            input_tokens=None,
                            output_tokens=None,
                            latency_ms=0,
                            retry_count=retries,
                            cache_hit=False,
                            error_status=f"HTTP_{exc.status_code}" if exc.status_code else "ERROR",
                        )
                        if exc.retryable and retries < self._max_retries:
                            retries += 1
                            backoff = (0.4 * (2 ** (retries - 1))) + random.uniform(0.05, 0.2)
                            await asyncio.sleep(backoff)
                            continue
                        if exc.fallback_eligible and provider_index < len(order) - 1:
                            break
                        raise

        assert last_error is not None
        raise last_error

    async def status(self) -> dict[str, Any]:
        checks = await asyncio.gather(*(p.health_check() for p in self._providers.values()))
        return {
            "routing": self._routing,
            "default_provider": self._default_provider,
            "providers": {item["provider"]: item for item in checks},
        }


_router: LLMRouter | None = None


def get_llm_router() -> LLMRouter:
    global _router
    if _router is None:
        _router = LLMRouter()
    return _router
