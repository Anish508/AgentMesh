"""Application settings loaded from environment variables."""

from functools import lru_cache
from urllib.parse import urlparse

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


def normalize_psycopg_url(url: str) -> str:
    """Normalize a Postgres URI to SQLAlchemy's psycopg v3 dialect."""
    cleaned = url.strip()
    if not cleaned:
        return ""
    if cleaned.startswith("postgresql+psycopg://"):
        return cleaned
    if cleaned.startswith("postgresql://"):
        return "postgresql+psycopg://" + cleaned[len("postgresql://") :]
    if cleaned.startswith("postgres://"):
        return "postgresql+psycopg://" + cleaned[len("postgres://") :]
    return cleaned


class Settings(BaseSettings):
    """Typed environment settings shared by local dev and Vercel serverless."""

    model_config = SettingsConfigDict(
        # Lowest -> highest priority so backend/.env always wins over root .env.local
        env_file=("../.env", "../.env.local", ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    app_env: str = "development"
    app_name: str = "AgentMesh API"
    log_level: str = "INFO"
    cors_origins: str = "http://localhost:3000,http://127.0.0.1:3000"

    # Neon PostgreSQL
    database_url: str = ""
    database_url_unpooled: str = ""
    direct_url: str = ""

    # Neon Object Storage (supports common S3/Neon env var naming conventions)
    object_storage_endpoint: str = ""
    object_storage_region: str = "auto"
    object_storage_bucket: str = ""
    object_storage_access_key_id: str = ""
    object_storage_secret_access_key: str = ""

    # Generic S3 fallback vars (populated by some storage provisioning CLIs)
    s3_endpoint: str = ""
    s3_region: str = ""
    s3_bucket: str = ""
    s3_access_key_id: str = ""
    s3_secret_access_key: str = ""
    aws_endpoint_url_s3: str = ""
    aws_region: str = ""
    aws_access_key_id: str = ""
    aws_secret_access_key: str = ""

    # Redis (least-privilege appuser only at runtime)
    redis_url: str = ""
    redis_key_prefix: str = "agentmesh"
    redis_socket_timeout_seconds: float = Field(default=3.0, gt=0.1, le=30.0)

    # Auth & stateless Ed25519 keystore
    jwt_secret_key: str = ""
    jwt_algorithm: str = "HS256"
    jwt_access_token_expire_minutes: int = 60
    keystore_master_key: str = ""
    demo_admin_email: str = ""
    demo_admin_password: str = ""

    # LLM providers
    gemini_api_key: str = ""
    gemini_model: str = "gemini-3.5-flash-lite"
    groq_api_key: str = ""
    groq_model: str = "openai/gpt-oss-20b"
    default_llm_provider: str = "groq"

    @property
    def cors_origin_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]

    @property
    def async_database_url(self) -> str:
        return normalize_psycopg_url(self.database_url)

    @property
    def migration_database_url(self) -> str:
        raw = self.database_url_unpooled or self.direct_url or self.database_url
        return normalize_psycopg_url(raw)

    @property
    def effective_storage_endpoint(self) -> str:
        return (self.object_storage_endpoint or self.s3_endpoint or self.aws_endpoint_url_s3).strip()

    @property
    def effective_storage_region(self) -> str:
        return (self.object_storage_region or self.s3_region or self.aws_region or "auto").strip()

    @property
    def effective_storage_bucket(self) -> str:
        return (self.object_storage_bucket or self.s3_bucket).strip()

    @property
    def effective_storage_access_key(self) -> str:
        return (self.object_storage_access_key_id or self.s3_access_key_id or self.aws_access_key_id).strip()

    @property
    def effective_storage_secret_key(self) -> str:
        return (
            self.object_storage_secret_access_key or self.s3_secret_access_key or self.aws_secret_access_key
        ).strip()

    @property
    def redis_configured(self) -> bool:
        return bool(self.redis_url.strip())

    @property
    def database_configured(self) -> bool:
        return bool(self.async_database_url)

    @property
    def storage_configured(self) -> bool:
        return all(
            [
                self.effective_storage_endpoint,
                self.effective_storage_bucket,
                self.effective_storage_access_key,
                self.effective_storage_secret_key,
            ]
        )

    @property
    def safe_database_host(self) -> str | None:
        if not self.database_url:
            return None
        return urlparse(self.database_url).hostname

    @property
    def safe_redis_host(self) -> str | None:
        if not self.redis_url:
            return None
        return urlparse(self.redis_url).hostname


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """Return cached settings instance."""
    return Settings()
