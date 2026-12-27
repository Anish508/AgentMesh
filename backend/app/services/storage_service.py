"""Neon Object Storage (S3-compatible) client using boto3.

Used to store synthetic manufacturing datasets, generated final task reports,
and exported audit snapshots while PostgreSQL tracks object keys and checksums.
"""

import asyncio
import hashlib
import json
from typing import Any

import boto3
from botocore.config import Config
from botocore.exceptions import BotoCoreError, ClientError

from app.core.config import get_settings


class ObjectStorageService:
    """Thin S3-compatible wrapper around Neon Object Storage."""

    def __init__(self) -> None:
        self._client: Any | None = None

    def _get_client(self) -> Any | None:
        settings = get_settings()
        if not settings.storage_configured:
            return None
        if self._client is None:
            self._client = boto3.client(
                "s3",
                endpoint_url=settings.effective_storage_endpoint,
                region_name=settings.effective_storage_region,
                aws_access_key_id=settings.effective_storage_access_key,
                aws_secret_access_key=settings.effective_storage_secret_key,
                config=Config(
                    signature_version="s3v4",
                    s3={"addressing_style": "path"},
                    connect_timeout=5,
                    read_timeout=10,
                    retries={"max_attempts": 2, "mode": "standard"},
                ),
            )
        return self._client

    @property
    def bucket(self) -> str:
        return get_settings().effective_storage_bucket

    async def put_json(self, key: str, payload: dict[str, Any] | list[Any]) -> dict[str, Any]:
        """Serialize JSON and upload to Object Storage; returns key and SHA-256."""
        client = self._get_client()
        if client is None:
            raise RuntimeError("Neon Object Storage is not configured.")
        body = json.dumps(payload, indent=2, default=str).encode("utf-8")
        digest = hashlib.sha256(body).hexdigest()

        def _upload() -> None:
            client.put_object(
                Bucket=self.bucket,
                Key=key,
                Body=body,
                ContentType="application/json",
                Metadata={"sha256": digest},
            )

        await asyncio.to_thread(_upload)
        return {"bucket": self.bucket, "key": key, "sha256": digest, "bytes": len(body)}

    async def get_json(self, key: str) -> Any:
        """Download and parse a JSON object by key."""
        client = self._get_client()
        if client is None:
            raise RuntimeError("Neon Object Storage is not configured.")

        def _download() -> bytes:
            response = client.get_object(Bucket=self.bucket, Key=key)
            return response["Body"].read()

        raw = await asyncio.to_thread(_download)
        return json.loads(raw.decode("utf-8"))

    async def delete_object(self, key: str) -> None:
        client = self._get_client()
        if client is None:
            raise RuntimeError("Neon Object Storage is not configured.")

        def _delete() -> None:
            client.delete_object(Bucket=self.bucket, Key=key)

        await asyncio.to_thread(_delete)

    async def health_check(self) -> dict[str, Any]:
        """Check bucket connectivity with head_bucket (no stray objects left behind)."""
        settings = get_settings()
        if not settings.storage_configured:
            return {
                "status": "unconfigured",
                "ok": False,
                "error": "Neon Object Storage env vars are missing",
            }
        client = self._get_client()
        assert client is not None

        def _probe() -> None:
            client.head_bucket(Bucket=self.bucket)

        try:
            await asyncio.to_thread(_probe)
            return {
                "status": "ok",
                "ok": True,
                "bucket": self.bucket,
                "region": settings.effective_storage_region,
            }
        except (BotoCoreError, ClientError) as exc:
            return {
                "status": "error",
                "ok": False,
                "bucket": self.bucket,
                "error": f"{type(exc).__name__}: {exc}",
            }


_storage_service: ObjectStorageService | None = None


def get_storage_service() -> ObjectStorageService:
    global _storage_service
    if _storage_service is None:
        _storage_service = ObjectStorageService()
    return _storage_service
