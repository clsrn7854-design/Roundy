from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request

from app.core.config import get_settings
from app.schemas.conditions import ConditionsOut
from app.services.condition_parsers import KST
from app.services.conditions import ConditionService
from app.services.public_data import PublicDataClient

router = APIRouter()


def current_time() -> datetime:
    return datetime.now(KST)


@router.get("/conditions")
async def get_conditions(
    request: Request,
    # 한국을 넉넉히 감싸는 범위
    lat: Annotated[float, Query(ge=33, le=39)],
    lng: Annotated[float, Query(ge=124, le=132)],
    now: Annotated[datetime, Depends(current_time)],
) -> ConditionsOut:
    conns = request.app.state.connections
    client = PublicDataClient(conns.http, get_settings().data_go_kr_service_key)
    return await ConditionService(conns.redis, client).get(lat, lng, now)
