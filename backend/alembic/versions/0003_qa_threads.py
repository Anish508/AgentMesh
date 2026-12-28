"""Add qa_threads and qa_messages tables for persistent Ask Data Q&A.

Revision ID: 0003_qa_threads
Revises: 0002_dynamic_datasets
Create Date: 2026-12-28
"""

import sqlalchemy as sa

from alembic import op

revision = "0003_qa_threads"
down_revision = "0002_dynamic_datasets"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "qa_threads",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("dataset_id", sa.Uuid(), nullable=False),
        sa.Column("title", sa.String(length=200), nullable=False),
        sa.Column("created_by", sa.String(length=120), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["dataset_id"], ["datasets.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_qa_threads_dataset_id", "qa_threads", ["dataset_id"], unique=False)
    op.create_index("ix_qa_threads_dataset_created", "qa_threads", ["dataset_id", "created_at"], unique=False)

    op.create_table(
        "qa_messages",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("thread_id", sa.Uuid(), nullable=False),
        sa.Column("role", sa.String(length=16), nullable=False),
        sa.Column("mode", sa.String(length=24), nullable=False, server_default="fast_qa"),
        sa.Column("question_text", sa.Text(), nullable=True),
        sa.Column("answer_payload", sa.JSON(), nullable=False),
        sa.Column("verification_flags", sa.JSON(), nullable=False),
        sa.Column("evidence_refs", sa.JSON(), nullable=False),
        sa.Column("linked_task_id", sa.Uuid(), nullable=True),
        sa.Column("provider", sa.String(length=32), nullable=True),
        sa.Column("model", sa.String(length=80), nullable=True),
        sa.Column("input_tokens", sa.Integer(), nullable=True),
        sa.Column("output_tokens", sa.Integer(), nullable=True),
        sa.Column("latency_ms", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("cache_hit", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["linked_task_id"], ["tasks.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["thread_id"], ["qa_threads.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_qa_messages_thread_id", "qa_messages", ["thread_id"], unique=False)
    op.create_index("ix_qa_messages_thread_created", "qa_messages", ["thread_id", "created_at"], unique=False)


def downgrade() -> None:
    op.drop_index("ix_qa_messages_thread_created", table_name="qa_messages")
    op.drop_index("ix_qa_messages_thread_id", table_name="qa_messages")
    op.drop_table("qa_messages")
    op.drop_index("ix_qa_threads_dataset_created", table_name="qa_threads")
    op.drop_index("ix_qa_threads_dataset_id", table_name="qa_threads")
    op.drop_table("qa_threads")
