"""Ed25519 digital identity, canonical message serialization, and stateless keystore.

Security design notes:
- Private keys are NEVER persisted in PostgreSQL or returned to browser dashboards.
- For external agents registered via the API, a fresh random Ed25519 keypair is
  generated and the private key is returned exactly once in the registration response.
- For built-in system agents and isolated attack-simulation agents, seeds are derived
  deterministically via HKDF-SHA256 from ``KEYSTORE_MASTER_KEY`` so signing remains
  consistent across stateless Vercel serverless cold starts with zero filesystem state.
- Digital signatures prove key possession (identity), NOT correctness of agent output.
"""

import base64
import hashlib
import json
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import (
    Ed25519PrivateKey,
    Ed25519PublicKey,
)
from cryptography.hazmat.primitives.kdf.hkdf import HKDF


@dataclass(frozen=True)
class KeyPairBundle:
    """Raw base64 Ed25519 keypair plus deterministic key fingerprint."""

    key_id: str
    public_key_b64: str
    private_key_b64: str


def compute_key_id(public_key_bytes: bytes) -> str:
    """Compute a stable, human-readable Ed25519 public key fingerprint."""
    digest = hashlib.sha256(public_key_bytes).hexdigest()
    return f"ed25519:{digest[:16]}"


def _bundle_from_private_key(private_key: Ed25519PrivateKey) -> KeyPairBundle:
    public_bytes = private_key.public_key().public_bytes(
        encoding=serialization.Encoding.Raw,
        format=serialization.PublicFormat.Raw,
    )
    private_bytes = private_key.private_bytes(
        encoding=serialization.Encoding.Raw,
        format=serialization.PrivateFormat.Raw,
        encryption_algorithm=serialization.NoEncryption(),
    )
    return KeyPairBundle(
        key_id=compute_key_id(public_bytes),
        public_key_b64=base64.b64encode(public_bytes).decode("ascii"),
        private_key_b64=base64.b64encode(private_bytes).decode("ascii"),
    )


def generate_ed25519_keypair() -> KeyPairBundle:
    """Generate a fresh random Ed25519 keypair for an external agent."""
    return _bundle_from_private_key(Ed25519PrivateKey.generate())


def derive_system_keypair(master_key: str, agent_handle: str) -> KeyPairBundle:
    """Derive a deterministic Ed25519 keypair for built-in/simulation agents.

    Safe on Vercel serverless: no disk keystore required and identical across cold starts.
    """
    if not master_key or len(master_key) < 16:
        raise ValueError("KEYSTORE_MASTER_KEY must be configured with at least 16 characters.")
    hkdf = HKDF(
        algorithm=hashes.SHA256(),
        length=32,
        salt=b"agentmesh-ed25519-keystore-v1",
        info=f"agent:{agent_handle.strip().lower()}".encode(),
    )
    seed = hkdf.derive(master_key.encode("utf-8"))
    return _bundle_from_private_key(Ed25519PrivateKey.from_private_bytes(seed))


def normalize_timestamp(ts: datetime) -> str:
    """Normalize datetimes to canonical UTC ISO-8601 strings ending in 'Z'."""
    utc_ts = ts.replace(tzinfo=UTC) if ts.tzinfo is None else ts.astimezone(UTC)
    return utc_ts.isoformat().replace("+00:00", "Z")


def canonical_message_bytes(
    *,
    message_id: str,
    sender_agent_id: str,
    receiver_agent_id: str | None,
    task_id: str | None,
    message_type: str,
    payload: dict[str, Any],
    timestamp: datetime | str,
    correlation_id: str,
) -> bytes:
    """Produce unambiguous canonical UTF-8 JSON bytes for signing & verification."""
    ts_str = normalize_timestamp(timestamp) if isinstance(timestamp, datetime) else timestamp
    envelope = {
        "correlation_id": str(correlation_id),
        "message_id": str(message_id),
        "message_type": str(message_type),
        "payload": payload,
        "receiver_agent_id": str(receiver_agent_id) if receiver_agent_id else None,
        "sender_agent_id": str(sender_agent_id),
        "task_id": str(task_id) if task_id else None,
        "timestamp": ts_str,
    }
    return json.dumps(envelope, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode("utf-8")


def sign_message_bytes(private_key_b64: str, message_bytes: bytes) -> str:
    """Sign canonical bytes using a base64 raw Ed25519 private key."""
    raw_private = base64.b64decode(private_key_b64, validate=True)
    if len(raw_private) != 32:
        raise ValueError("Ed25519 raw private key must be 32 bytes.")
    private_key = Ed25519PrivateKey.from_private_bytes(raw_private)
    signature = private_key.sign(message_bytes)
    return base64.b64encode(signature).decode("ascii")


def verify_message_signature(public_key_b64: str, message_bytes: bytes, signature_b64: str) -> bool:
    """Verify a base64 Ed25519 signature against a base64 raw public key."""
    try:
        raw_public = base64.b64decode(public_key_b64, validate=True)
        raw_sig = base64.b64decode(signature_b64, validate=True)
        if len(raw_public) != 32 or len(raw_sig) != 64:
            return False
        public_key = Ed25519PublicKey.from_public_bytes(raw_public)
        public_key.verify(raw_sig, message_bytes)
        return True
    except (InvalidSignature, ValueError, TypeError):
        return False
