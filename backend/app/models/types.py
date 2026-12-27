"""Cross-database JSON column helper (JSONB on PostgreSQL, JSON on SQLite tests)."""

from sqlalchemy import JSON
from sqlalchemy.dialects.postgresql import JSONB

JSONType = JSON().with_variant(JSONB(), "postgresql")
