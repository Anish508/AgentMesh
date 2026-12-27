"""Gemini REST provider with pooled AsyncClient and structured JSON parsing."""

import json
import re
import time
from typing import Any, TypeVar

import httpx
from pydantic import BaseModel, ValidationError

from app.services.llm.base import LLMProvider, LLMProviderError, LLMResult

T = TypeVar("T", bound=BaseModel)

_CODE_FENCE_RE = re.compile(r"^```(?:json)?\s*|\s*```$", re.IGNORECASE)


def extract_json_object(raw_text: str) -> dict[str, Any]:
    """Strip optional Markdown fences and extract a JSON object from model text."""
    cleaned = _CODE_FENCE_RE.sub("", raw_text.strip()).strip()
    try:
        parsed = json.loads(cleaned)
        if isinstance(parsed, dict):
            return parsed
    except json.JSONDecodeError:
        pass
    start = cleaned.find("{")
    end = cleaned.rfind("}")
    if start >= 0 and end > start:
        parsed = json.loads(cleaned[start : end + 1])
        if isinstance(parsed, dict):
            return parsed
    raise ValueError("Model output did not contain a valid JSON object.")


class GeminiProvider(LLMProvider):
    name = "gemini"

    def __init__(
        self,
        *,
        api_key: str,
        model: str,
        timeout_seconds: float = 30.0,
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
                "GEMINI_API_KEY is not configured.",
                provider=self.name,
                retryable=False,
                fallback_eligible=True,
            )
        if not self.model:
            raise LLMProviderError(
                "GEMINI_MODEL is not configured.",
                provider=self.name,
                retryable=False,
                fallback_eligible=True,
            )

        url = f"https://generativelanguage.googleapis.com/v1beta/models/{self.model}:generateContent"
        generation_config: dict[str, Any] = {
            "temperature": temperature,
            "maxOutputTokens": max_tokens,
        }
        if json_mode:
            generation_config["responseMimeType"] = "application/json"

        body: dict[str, Any] = {
            "systemInstruction": {"parts": [{"text": system_prompt}]},
            "contents": [{"role": "user", "parts": [{"text": user_prompt}]}],
            "generationConfig": generation_config,
        }

        t0 = time.perf_counter()
        try:
            resp = await self._get_client().post(
                url,
                headers={"x-goog-api-key": self._api_key, "Content-Type": "application/json"},
                json=body,
            )
        except httpx.TimeoutException as exc:
            raise LLMProviderError(
                f"Gemini request timed out: {exc}",
                provider=self.name,
                retryable=True,
                fallback_eligible=True,
            ) from exc
        except httpx.RequestError as exc:
            raise LLMProviderError(
                f"Gemini network error: {type(exc).__name__}",
                provider=self.name,
                retryable=True,
                fallback_eligible=True,
            ) from exc

        latency_ms = int((time.perf_counter() - t0) * 1000)

        if resp.status_code != 200:
            transient = resp.status_code == 429 or resp.status_code >= 500
            raise LLMProviderError(
                f"Gemini HTTP {resp.status_code}: {resp.text[:240]}",
                provider=self.name,
                status_code=resp.status_code,
                retryable=transient,
                fallback_eligible=transient,
            )

        data = resp.json()
        candidates = data.get("candidates") or []
        if not candidates:
            raise LLMProviderError(
                "Gemini returned no candidates.",
                provider=self.name,
                retryable=False,
                fallback_eligible=True,
            )
        parts = candidates[0].get("content", {}).get("parts") or []
        text = "".join(str(p.get("text", "")) for p in parts if isinstance(p, dict)).strip()
        usage = data.get("usageMetadata") or {}
        in_tok = usage.get("promptTokenCount")
        out_tok = usage.get("candidatesTokenCount")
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
        max_tokens: int = 1800,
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
                f"Gemini structured output validation failed: {exc}",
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
                "https://generativelanguage.googleapis.com/v1beta/models?pageSize=20",
                headers={"x-goog-api-key": self._api_key},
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
