"""Common LLM provider abstraction for Gemini and Groq.

All model calls go through ``LLMProvider`` implementations and ``LLMRouter`` so
provider credentials, timeouts, retries, fallbacks, caching, and usage logging
remain centralized outside agent business logic.
"""

from abc import ABC, abstractmethod
from dataclasses import dataclass
from typing import Any, TypeVar

from pydantic import BaseModel

T = TypeVar("T", bound=BaseModel)


class LLMProviderError(Exception):
    """Structured LLM error classifying whether fallback/retry is appropriate."""

    def __init__(
        self,
        message: str,
        *,
        provider: str,
        status_code: int | None = None,
        retryable: bool = False,
        fallback_eligible: bool = False,
    ) -> None:
        super().__init__(message)
        self.provider = provider
        self.status_code = status_code
        self.retryable = retryable
        self.fallback_eligible = fallback_eligible


@dataclass(frozen=True)
class LLMResult:
    text: str
    provider: str
    model: str
    input_tokens: int | None
    output_tokens: int | None
    latency_ms: int
    retry_count: int = 0
    cache_hit: bool = False


class LLMProvider(ABC):
    name: str
    model: str

    @abstractmethod
    async def generate(
        self,
        *,
        system_prompt: str,
        user_prompt: str,
        max_tokens: int = 1024,
        temperature: float = 0.2,
        json_mode: bool = False,
    ) -> LLMResult:
        """Execute a single completion request."""

    @abstractmethod
    async def generate_structured(
        self,
        *,
        system_prompt: str,
        user_prompt: str,
        schema: type[T],
        max_tokens: int = 1500,
        temperature: float = 0.1,
    ) -> tuple[T, LLMResult]:
        """Execute a completion request parsed and validated into ``schema``."""

    @abstractmethod
    async def health_check(self) -> dict[str, Any]:
        """Check provider configuration and model endpoint reachability."""
