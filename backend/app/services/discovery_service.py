"""Deterministic capability-based agent discovery engine with Redis caching.

Scoring formula (normalized 0-100):
    Discovery Score =
        w_cap * Capability Match
      + w_rep * Reputation
      + w_avail * Availability
      + w_perm * Permission Compatibility

Permission compatibility, non-suspended status, and an active Ed25519 key are
HARD eligibility constraints — a high score can NEVER override missing permissions.
No agent IDs are hardcoded anywhere in this module.
"""

import hashlib
import json

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.agent import Agent
from app.models.enums import AvailabilityStatus, KeyStatus
from app.schemas.orchestration import (
    DiscoveryCandidate,
    DiscoverySearchRequest,
    DiscoverySearchResponse,
    DiscoveryWeights,
)
from app.services.redis_service import get_redis_service

# Live-call tunable rule: adjust status scores here or default weights in
# app/schemas/orchestration.py (`DiscoveryWeights`: 0.40 cap, 0.30 rep, 0.15 avail, 0.15 perm).
AVAILABILITY_SCORES: dict[str, float] = {
    AvailabilityStatus.AVAILABLE.value: 100.0,
    AvailabilityStatus.BUSY.value: 45.0,
    AvailabilityStatus.OFFLINE.value: 0.0,
    AvailabilityStatus.SUSPENDED.value: 0.0,
}


def _normalize_weights(weights: DiscoveryWeights) -> DiscoveryWeights:
    total = weights.capability + weights.reputation + weights.availability + weights.permission
    if total <= 0:
        return DiscoveryWeights()
    return DiscoveryWeights(
        capability=weights.capability / total,
        reputation=weights.reputation / total,
        availability=weights.availability / total,
        permission=weights.permission / total,
    )


def _evaluate_candidate(
    agent: Agent,
    required_caps: list[str],
    required_perms: list[str],
    weights: DiscoveryWeights,
) -> DiscoveryCandidate:
    agent_caps = {c.capability.lower(): c.proficiency for c in agent.capabilities}
    active_perms = {p.permission.lower() for p in agent.permissions if p.revoked_at is None}
    has_active_key = any(k.status == KeyStatus.ACTIVE.value for k in agent.keys)

    matched_caps = [cap for cap in required_caps if cap in agent_caps]
    missing_caps = [cap for cap in required_caps if cap not in agent_caps]
    if required_caps:
        cap_ratio = len(matched_caps) / len(required_caps)
        avg_prof = sum(agent_caps[cap] for cap in matched_caps) / len(matched_caps) if matched_caps else 0.0
        capability_score = round((cap_ratio * 0.7 + (avg_prof / 100.0) * cap_ratio * 0.3) * 100.0, 2)
    else:
        capability_score = 100.0

    missing_perms = [perm for perm in required_perms if perm not in active_perms]
    permission_score = (
        100.0
        if not required_perms
        else round(((len(required_perms) - len(missing_perms)) / len(required_perms)) * 100.0, 2)
    )

    reputation_score = round(max(0.0, min(100.0, float(agent.reputation_score))), 2)
    availability_score = AVAILABILITY_SCORES.get(agent.availability_status, 0.0)

    ineligible_reasons: list[str] = []
    if agent.availability_status == AvailabilityStatus.SUSPENDED.value:
        ineligible_reasons.append("Agent is suspended.")
    if agent.availability_status == AvailabilityStatus.OFFLINE.value:
        ineligible_reasons.append("Agent is offline.")
    if not has_active_key:
        ineligible_reasons.append("Agent has no active Ed25519 identity key.")
    if missing_perms:
        ineligible_reasons.append(f"Missing required permission(s): {', '.join(missing_perms)}.")
    if required_caps and not matched_caps:
        ineligible_reasons.append("No required capabilities matched.")

    eligible = len(ineligible_reasons) == 0
    total_score = round(
        weights.capability * capability_score
        + weights.reputation * reputation_score
        + weights.availability * availability_score
        + weights.permission * permission_score,
        2,
    )

    if eligible:
        matched_str = ", ".join(matched_caps) if matched_caps else "general network capabilities"
        reason = (
            f"{agent.name} selected because it matches {matched_str}, holds all required permissions, "
            f"is {agent.availability_status}, and carries reputation {reputation_score:.1f}/100."
        )
    else:
        reason = f"{agent.name} excluded: {' '.join(ineligible_reasons)}"

    return DiscoveryCandidate(
        agent_id=agent.id,
        handle=agent.handle,
        name=agent.name,
        domain=agent.domain,
        availability_status=agent.availability_status,
        reputation_score=reputation_score,
        eligible=eligible,
        ineligible_reasons=ineligible_reasons,
        matched_capabilities=matched_caps,
        missing_capabilities=missing_caps,
        capability_match_score=capability_score,
        reputation_component=reputation_score,
        availability_component=availability_score,
        permission_component=permission_score,
        discovery_score=total_score,
        selection_reason=reason,
    )


async def discover_agents(
    db: AsyncSession,
    request: DiscoverySearchRequest,
    *,
    use_cache: bool = True,
) -> DiscoverySearchResponse:
    req_caps = sorted({c.strip().lower() for c in request.required_capabilities if c.strip()})
    req_perms = sorted({p.strip().lower() for p in request.required_permissions if p.strip()})
    norm_weights = _normalize_weights(request.weights)

    redis = get_redis_service()
    ver_key = redis.cache_key("discovery", "ver")
    cache_ver = await redis.get_json(ver_key) if use_cache else None
    cache_payload = json.dumps(
        {
            "ver": cache_ver if cache_ver is not None else "0",
            "caps": req_caps,
            "perms": req_perms,
            "domain": request.domain,
            "include_ineligible": request.include_ineligible,
            "include_test": request.include_test_accounts,
            "limit": request.limit,
            "weights": norm_weights.model_dump(),
        },
        sort_keys=True,
    )
    ckey = redis.cache_key("discovery", hashlib.sha256(cache_payload.encode()).hexdigest()[:24])

    if use_cache:
        cached = await redis.get_json(ckey)
        if isinstance(cached, dict):
            resp = DiscoverySearchResponse.model_validate(cached)
            return resp.model_copy(update={"cache_hit": True})

    stmt = select(Agent)
    if not request.include_test_accounts:
        stmt = stmt.where(Agent.is_test_account.is_(False))
    if request.domain:
        stmt = stmt.where(Agent.domain == request.domain.strip().lower())
    agents = list((await db.execute(stmt)).scalars().unique().all())

    evaluated = [_evaluate_candidate(a, req_caps, req_perms, norm_weights) for a in agents]
    if not request.include_ineligible:
        evaluated = [c for c in evaluated if c.eligible]

    # Eligible candidates always rank ahead of ineligible candidates.
    evaluated.sort(key=lambda c: (c.eligible, c.discovery_score, c.reputation_score), reverse=True)
    evaluated = evaluated[: request.limit]

    response = DiscoverySearchResponse(
        required_capabilities=req_caps,
        required_permissions=req_perms,
        weights=norm_weights,
        candidates=evaluated,
        cache_hit=False,
    )
    if use_cache:
        await redis.set_json(ckey, response.model_dump(mode="json"), ttl_seconds=60)
    return response


async def select_best_agent_for_role(
    db: AsyncSession,
    *,
    required_capabilities: list[str],
    required_permissions: list[str],
    exclude_agent_ids: set | None = None,
) -> tuple[DiscoveryCandidate | None, DiscoverySearchResponse]:
    """Select highest-ranked eligible collaborator for a required role without hardcoding IDs."""
    search = await discover_agents(
        db,
        DiscoverySearchRequest(
            required_capabilities=required_capabilities,
            required_permissions=required_permissions,
            include_ineligible=True,
            include_test_accounts=False,
            limit=25,
        ),
        use_cache=False,
    )
    excluded = exclude_agent_ids or set()
    chosen = next((c for c in search.candidates if c.eligible and c.agent_id not in excluded), None)
    return chosen, search
