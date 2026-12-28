"""Pydantic schemas for capability discovery, tasks, and agent structured outputs."""

from datetime import datetime
from typing import Any
from uuid import UUID

from pydantic import BaseModel, Field


class DiscoveryWeights(BaseModel):
    capability: float = Field(default=0.40, ge=0.0, le=1.0)
    reputation: float = Field(default=0.30, ge=0.0, le=1.0)
    availability: float = Field(default=0.15, ge=0.0, le=1.0)
    permission: float = Field(default=0.15, ge=0.0, le=1.0)


class DiscoverySearchRequest(BaseModel):
    task_description: str = Field(default="", max_length=2000)
    required_capabilities: list[str] = Field(default_factory=list, max_length=20)
    required_permissions: list[str] = Field(default_factory=list, max_length=20)
    domain: str | None = Field(default=None, max_length=80)
    include_ineligible: bool = True
    include_test_accounts: bool = False
    limit: int = Field(default=10, ge=1, le=50)
    weights: DiscoveryWeights = Field(default_factory=DiscoveryWeights)


class DiscoveryCandidate(BaseModel):
    agent_id: UUID
    handle: str
    name: str
    domain: str
    availability_status: str
    reputation_score: float
    eligible: bool
    ineligible_reasons: list[str]
    matched_capabilities: list[str]
    missing_capabilities: list[str]
    capability_match_score: float
    reputation_component: float
    availability_component: float
    permission_component: float
    discovery_score: float
    selection_reason: str


class DiscoverySearchResponse(BaseModel):
    required_capabilities: list[str]
    required_permissions: list[str]
    weights: DiscoveryWeights
    candidates: list[DiscoveryCandidate]
    cache_hit: bool = False


class TaskClassification(BaseModel):
    domain: str
    complexity: str = Field(description="low | medium | high")
    summary: str
    required_capabilities: list[str]


class ResearchFinding(BaseModel):
    finding: str
    evidence_ref: str
    confidence: float = Field(ge=0.0, le=1.0)


class ResearchOutput(BaseModel):
    summary: str
    affected_entities: list[str]
    dependencies: list[str]
    findings: list[ResearchFinding]
    evidence_refs: list[str]
    confidence_indicators: dict[str, float]
    uncertainties: list[str]


class RiskSKUImpact(BaseModel):
    sku_id: str
    record_id: str
    buffer_gap_days: int
    units_at_risk: int
    revenue_at_risk_usd: float
    margin_at_risk_usd: float
    sla_penalty_usd: float
    severity: str


class KeyMetric(BaseModel):
    metric: str
    value: str
    unit: str = ""
    evidence_ref: str = ""
    severity: str = "INFO"


class RiskAnalysisOutput(BaseModel):
    overall_severity: str
    summary: str
    sku_impacts: list[RiskSKUImpact] = Field(default_factory=list)
    key_metrics: list[KeyMetric] = Field(default_factory=list)
    total_units_at_risk: int = 0
    total_revenue_at_risk_usd: float = 0.0
    total_sla_penalty_usd: float = 0.0
    calculations_explanation: str
    supporting_evidence: list[str]
    recommendations: list[str]


class VerificationCheck(BaseModel):
    check_name: str
    passed: bool
    expected: str
    actual: str
    detail: str


class VerificationOutput(BaseModel):
    status: str
    deterministic_score: float
    passed_checks: list[VerificationCheck]
    failed_checks: list[VerificationCheck]
    evidence_refs: list[str]
    required_corrections: list[str]
    llm_notes: str | None = None


class TaskCreateRequest(BaseModel):
    title: str = Field(..., min_length=4, max_length=200)
    description: str = Field(..., min_length=10, max_length=4000)
    domain: str = Field(default="general", max_length=80)
    dataset_id: UUID | None = Field(default=None)
    required_capabilities: list[str] = Field(default_factory=list, max_length=20)
    required_permissions: list[str] = Field(default_factory=lambda: ["read_datasets"], max_length=20)
    idempotency_key: str | None = Field(default=None, max_length=128)
    timeout_seconds: int = Field(default=120, ge=15, le=300)
    max_retries: int = Field(default=2, ge=0, le=5)


class TaskResponse(BaseModel):
    id: UUID
    title: str
    description: str
    domain: str
    status: str
    required_capabilities: list[str]
    required_permissions: list[str]
    dataset_object_key: str | None
    report_object_key: str | None
    final_report: dict[str, Any] | None
    failure_reason: str | None
    created_by: str | None
    created_at: datetime
    updated_at: datetime
    completed_at: datetime | None
