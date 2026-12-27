"""Structured AgentMesh signed communication protocol schemas."""

from datetime import datetime
from typing import Any
from uuid import UUID

from pydantic import BaseModel, Field

from app.models.enums import MessageType


class SignedMessageRequest(BaseModel):
    message_id: str = Field(..., min_length=4, max_length=64)
    sender_agent_id: UUID
    receiver_agent_id: UUID | None = None
    task_id: UUID | None = None
    message_type: MessageType
    payload: dict[str, Any] = Field(default_factory=dict)
    timestamp: datetime
    correlation_id: str = Field(..., min_length=4, max_length=64)
    idempotency_key: str | None = Field(default=None, max_length=128)
    signature: str = Field(..., min_length=16, max_length=256)
    signing_key_id: str | None = Field(default=None, max_length=64)


class AgentMessageResponse(BaseModel):
    id: UUID
    message_id: str
    sender_agent_id: UUID
    receiver_agent_id: UUID | None
    task_id: UUID | None
    message_type: str
    payload: dict[str, Any]
    timestamp: datetime
    correlation_id: str
    signing_key_id: str | None
    signature_verified: bool
    rejected_reason: str | None
    created_at: datetime
