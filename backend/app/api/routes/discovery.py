"""Capability-based agent discovery API."""

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import get_current_user
from app.db.session import get_db
from app.models.system import User
from app.schemas.orchestration import DiscoverySearchRequest, DiscoverySearchResponse
from app.services.discovery_service import discover_agents

router = APIRouter(prefix="/api/discovery", tags=["Discovery"])


@router.post("/search", response_model=DiscoverySearchResponse)
async def search_agents(
    payload: DiscoverySearchRequest,
    db: AsyncSession = Depends(get_db),
    _current_user: User = Depends(get_current_user),
) -> DiscoverySearchResponse:
    return await discover_agents(db, payload)
