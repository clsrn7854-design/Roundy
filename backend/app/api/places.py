from fastapi import APIRouter, Depends, Request

from app.api.deps import limit_search
from app.core.config import get_settings
from app.core.errors import ApiError
from app.schemas.places import PlaceSearchIn, PlacesOut
from app.services.places import KakaoClient, PlacesUnavailable, search_places
from app.services.region import service_region

router = APIRouter(prefix="/places")


@router.post("/search", dependencies=[Depends(limit_search)])
async def search(request: Request, body: PlaceSearchIn) -> PlacesOut:
    client = KakaoClient(request.app.state.connections.http, get_settings().kakao_rest_api_key)
    try:
        return PlacesOut(items=await search_places(client, service_region(), body.query))
    except PlacesUnavailable:
        raise ApiError(
            503, "EXTERNAL_UNAVAILABLE", "지금은 검색할 수 없어요. 잠시 후 다시 시도해 주세요."
        ) from None
