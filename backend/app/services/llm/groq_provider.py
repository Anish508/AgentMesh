"""Groq OpenAI-compatible REST provider with pooled AsyncClient."""

import json
import time
from typing import Any, TypeVar

import httpx
from pydantic import BaseModel, ValidationError

from app.services.llm.base import LLMProvider, LLMProviderError, LLMResult
from app.services.llm.gemini_provider import extract_json_object

T = TypeVar("T", bound=BaseModel)


class GroqProvider(LLMProvider):
    name = "groq"

    def __init__(
        self,
        *,
        api_key: str,
        model: str,
        timeout_seconds: float = 25.0,
        client: httpx.AsyncClient | None = None,
    ) -> None:
        self._api_key = api_key.strip()
        self.model = model.strip()
        self._timeout = timeout_seconds
        self._client = client
        self._owns_client = client is None

    def _get_client(self) -> httpx.AsyncClient:
        if self._client is None:
            self._client = httpx.AsyncClient(timeout=self._timeout)
        return self._client

    async def aclose(self) -> None:
        if self._owns_client and self._client is not None:
            await self._client.aclose()
            self._client = None

    async def generate(
        self,
        *,
        system_prompt: str,
        user_prompt: str,
        max_tokens: int = 1024,
        temperature: float = 0.2,
        json_mode: bool = False,
    ) -> LLMResult:
        if not self._api_key:
            raise LLMProviderError(
                "GROQ_API_KEY is not configured.",
                provider=self.name,
                retryable=False,
                fallback_eligible=True,
            )
        if not self.model:
            raise LLMProviderError(
                "GROQ_MODEL is not configured.",
                provider=self.name,
                retryable=False,
                fallback_eligible=True,
            )

        body: dict[str, Any] = {
            "model": self.model,
            "messages": [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
            "temperature": temperature,
            "max_tokens": max_tokens,
        }
        if json_mode:
            body["response_format"] = {"type": "json_object"}
        if "gpt-oss" in self.model.lower():
            # Cuts hidden reasoning tokens ~85%, speeds up replies ~6x, and prevents HTTP 400 truncation.
            body["reasoning_effort"] = "low"

        t0 = time.perf_counter()
        try:
            resp = await self._get_client().post(
                "https://api.groq.com/openai/v1/chat/completions",
                headers={
                    "Authorization": f"Bearer {self._api_key}",
                    "Content-Type": "application/json",
                    "User-Agent": "AgentMesh/1.0",
                },
                json=body,
            )
        except httpx.TimeoutException as exc:
            raise LLMProviderError(
                f"Groq request timed out: {exc}",
                provider=self.name,
                retryable=True,
                fallback_eligible=True,
            ) from exc
        except httpx.RequestError as exc:
            raise LLMProviderError(
                f"Groq network error: {type(exc).__name__}",
                provider=self.name,
                retryable=True,
                fallback_eligible=True,
            ) from exc

        latency_ms = int((time.perf_counter() - t0) * 1000)

        if resp.status_code != 200:
            transient = resp.status_code == 429 or resp.status_code >= 500
            raise LLMProviderError(
                f"Groq HTTP {resp.status_code}: {resp.text[:240]}",
                provider=self.name,
                status_code=resp.status_code,
                retryable=transient,
                fallback_eligible=transient,
            )

        data = resp.json()
        choices = data.get("choices") or []
        if not choices:
            raise LLMProviderError(
                "Groq returned no choices.",
                provider=self.name,
                retryable=False,
                fallback_eligible=True,
            )
        text = str(choices[0].get("message", {}).get("content", "")).strip()
        usage = data.get("usage") or {}
        in_tok = usage.get("prompt_tokens")
        out_tok = usage.get("completion_tokens")
        return LLMResult(
            text=text,
            provider=self.name,
            model=self.model,
            input_tokens=int(in_tok) if isinstance(in_tok, int) else None,
            output_tokens=int(out_tok) if isinstance(out_tok, int) else None,
            latency_ms=latency_ms,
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
        schema_hint = json.dumps(schema.model_json_schema(), separators=(",", ":"))
        full_system = (
            f"{system_prompt}\nRespond ONLY with a single JSON object matching this schema:\n{schema_hint}"
        )
        result = await self.generate(
            system_prompt=full_system,
            user_prompt=user_prompt,
            max_tokens=max_tokens,
            temperature=temperature,
            json_mode=True,
        )
        try:
            obj = extract_json_object(result.text)
            parsed = schema.model_validate(obj)
        except (ValueError, ValidationError, json.JSONDecodeError) as exc:
            raise LLMProviderError(
                f"Groq structured output validation failed: {exc}",
                provider=self.name,
                retryable=False,
                fallback_eligible=True,
            ) from exc
        return parsed, result

    async def health_check(self) -> dict[str, Any]:
        if not self._api_key or not self.model:
            return {"provider": self.name, "configured": False, "ok": False, "model": self.model}
        try:
            resp = await self._get_client().get(
                "https://api.groq.com/openai/v1/models",
                headers={
                    "Authorization": f"Bearer {self._api_key}",
                    "User-Agent": "AgentMesh/1.0",
                },
            )
            return {
                "provider": self.name,
                "configured": True,
                "ok": resp.status_code == 200,
                "status_code": resp.status_code,
                "model": self.model,
            }
        except httpx.RequestError as exc:
            return {
                "provider": self.name,
                "configured": True,
                "ok": False,
                "model": self.model,
                "error": type(exc).__name__,
            }
