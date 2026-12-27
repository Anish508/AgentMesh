"""Agent registration, profile, capability, permission, and key schemas."""

import re
from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator

HANDLE_PATTERN = re.compile(r"^[a-z0-9][a-z0-9_-]{2,79}$")
CAPABILITY_PATTERN = re.compile(r"^[a-z][a-z0-9_.-]{1,79}$")


class CapabilityInput(BaseModel):
    capability: str = Field(..., min_length=2, max_length=80)
    description: str = Field(default="", max_length=300)
    proficiency: int = Field(default=80, ge=1, le=100)

    @field_validator("capability")
    @classmethod
    def validate_capability(cls, value: str) -> str:
        normalized = value.strip().lower()
        if not CAPABILITY_PATTERN.match(normalized):
            raise ValueError("Capability must be lowercase alphanumeric with '_', '-', or '.' (2-80 chars).")
        return normalized


class PermissionInput(BaseModel):
    permission: str = Field(..., min_length=2, max_length=80)
    scope: str = Field(default="network", min_length=2, max_length=80)

    @field_validator("permission")
    @classmethod
    def validate_permission(cls, value: str) -> str:
        normalized = value.strip().lower()
        if not CAPABILITY_PATTERN.match(normalized):
            raise ValueError("Permission must be lowercase identifier (2-80 chars).")
        return normalized


class AgentRegisterRequest(BaseModel):
    handle: str = Field(..., min_length=3, max_length=80)
    name: str = Field(..., min_length=2, max_length=120)
    owner: str = Field(..., min_length=2, max_length=120)
    description: str = Field(default="", max_length=1000)
    domain: str = Field(..., min_length=2, max_length=80)
    capabilities: list[CapabilityInput] = Field(..., min_length=1, max_length=30)
    permissions: list[PermissionInput] = Field(default_factory=list, max_length=30)
    input_formats: list[str] = Field(default_factory=lambda: ["json"], max_length=15)
    output_formats: list[str] = Field(default_factory=lambda: ["json"], max_length=15)
    is_test_account: bool = False

    @field_validator("handle")
    @classmethod
    def validate_handle(cls, value: str) -> str:
        normalized = value.strip().lower()
        if not HANDLE_PATTERN.match(normalized):
            raise ValueError("Handle must match ^[a-z0-9][a-z0-9_-]{2,79}$.")
        return normalized

    @field_validator("capabilities")
    @classmethod
    def deduplicate_capabilities(cls, items: list[CapabilityInput]) -> list[CapabilityInput]:
        seen: set[str] = set()
        for item in items:
            if item.capability in seen:
                raise ValueError(f"Duplicate capability '{item.capability}' in registration payload.")
            seen.add(item.capability)
        return items


class CapabilityResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    capability: str
    description: str
    proficiency: int


class PermissionResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    permission: str
    scope: str
    granted_by: str
    revoked_at: datetime | None


class AgentKeyResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    key_id: str
    algorithm: str
    public_key_b64: str
    status: str
    created_at: datetime
    revoked_at: datetime | None
    revoked_reason: str | None


class AgentResponse(BaseModel):
    id: UUID
    handle: str
    name: str
    owner: str
    description: str
    domain: str
    input_formats: list[str]
    output_formats: list[str]
    reputation_score: float
    availability_status: str
    is_system: bool
    is_test_account: bool
    public_key: str | None
    active_key_id: str | None
    capabilities: list[CapabilityResponse]
    permissions: list[PermissionResponse]
    keys: list[AgentKeyResponse]
    created_at: datetime
    updated_at: datetime


class AgentRegisterResponse(BaseModel):
    agent: AgentResponse
    private_key_b64: str = Field(
        ...,
        description="Ed25519 private key returned ONCE at registration. Never stored by AgentMesh.",
    )
    key_warning: str = (
        "Store this private_key_b64 securely now. AgentMesh does not store private keys "
        "and cannot recover it."
    )


class SuspendAgentRequest(BaseModel):
    reason: str = Field(default="Manual administrative suspension", min_length=3, max_length=500)


class RevokeKeyRequest(BaseModel):
    reason: str = Field(default="Key compromised or rotated", min_length=3, max_length=500)
