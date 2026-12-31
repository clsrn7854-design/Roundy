from collections.abc import Mapping
from typing import Annotated

from fastapi import APIRouter, Depends, Path, Request

from app.api.deps import CurrentUser, limit_search, token_invalid
from app.core.config import get_settings
from app.core.errors import ApiError
from app.db import saved_places
from app.schemas.places import PlaceSearchIn
from app.schemas.region import Location
from app.schemas.saved_places import (
    AddressCode,
    AddressesOut,
    SavedPlaceIn,
    SavedPlaceOut,
    SavedPlacePatch,
    SavedPlacesOut,
)
from app.services.addresses import (
    AddressesUnavailable,
    AddressNotLocated,
    JusoClient,
    safe_query,
)
from app.services.region import service_region

MAX_BIGINT = 2**63 - 1
PlaceId = Annotated[int, Path(ge=1, le=MAX_BIGINT)]

router = APIRouter()


def _juso(request: Request) -> JusoClient:
    settings = get_settings()
    return JusoClient(
        request.app.state.connections.http, settings.juso_search_key, settings.juso_coord_key
    )


def _place(row: Mapping) -> SavedPlaceOut:
    location = Location(lat=row["lat"], lng=row["lng"])
    return SavedPlaceOut(
        id=row["id"], label=row["label"], address=row["address"], location=location
    )


def _label_taken() -> ApiError:
    return ApiError(409, "PLACE_LABEL_TAKEN", "이미 있는 이름이에요. 다른 이름을 써 주세요.")


def _not_found() -> ApiError:
    return ApiError(404, "NOT_FOUND", "없거나 이미 지운 장소예요.")


async def _locate(request: Request, code: AddressCode) -> Location:
    """주소 코드의 위치. 화면이 보낸 좌표는 받지 않는다(카카오 좌표를 저장할 수 없다)."""
    try:
        x, y = await _juso(request).locate(code)
    except AddressNotLocated:
        raise ApiError(
            400,
            "ADDRESS_NOT_LOCATED",
            "이 주소의 위치를 찾지 못했어요. 가까운 다른 주소를 골라 주세요.",
        ) from None
    except AddressesUnavailable:
        raise ApiError(
            503,
            "EXTERNAL_UNAVAILABLE",
            "지금은 주소의 위치를 확인할 수 없어요. 잠시 후 다시 시도해 주세요.",
        ) from None
    location = await saved_places.to_wgs84(request.app.state.connections.postgres, x, y)
    region = service_region()
    if not region.contains(location.lat, location.lng):
        raise ApiError(
            400, "OUT_OF_SERVICE_AREA", f"지금은 {region.name} 안의 주소만 저장할 수 있어요."
        )
    return location


@router.post("/addresses/search", dependencies=[Depends(limit_search)])
async def search_addresses(
    request: Request, user: CurrentUser, body: PlaceSearchIn
) -> AddressesOut:
    query = safe_query(body.query)
    if query is None:
        return AddressesOut(items=[], has_more=False)
    try:
        # 지역 이름을 붙이지 않으면 다른 도시의 같은 도로명이 섞인다.
        return await _juso(request).search(f"{service_region().name} {query}")
    except AddressesUnavailable:
        raise ApiError(
            503,
            "EXTERNAL_UNAVAILABLE",
            "지금은 주소를 찾을 수 없어요. 잠시 후 다시 시도해 주세요.",
        ) from None


@router.get("/users/me/places")
async def list_places(request: Request, user: CurrentUser) -> SavedPlacesOut:
    rows = await saved_places.list_all(request.app.state.connections.postgres, user.id)
    return SavedPlacesOut(items=[_place(row) for row in rows])


@router.post("/users/me/places", status_code=201, dependencies=[Depends(limit_search)])
async def add_place(request: Request, user: CurrentUser, body: SavedPlaceIn) -> SavedPlaceOut:
    # 밖의 API를 기다리는 동안 DB를 잠그지 않도록 좌표를 먼저 받는다.
    location = await _locate(request, body.code)
    engine = request.app.state.connections.postgres
    try:
        row = await saved_places.add(engine, user.id, body.label, body.address, location)
    except saved_places.PlaceLimit:
        raise ApiError(
            409, "PLACE_LIMIT", f"{saved_places.MAX_PLACES}곳까지 저장할 수 있어요."
        ) from None
    except saved_places.LabelTaken:
        raise _label_taken() from None
    except LookupError:
        # 로그인을 확인한 다음 저장하기 전에 탈퇴했다.
        raise token_invalid() from None
    return _place(row)


@router.patch("/users/me/places/{id}")
async def change_place(
    request: Request, user: CurrentUser, id: PlaceId, body: SavedPlacePatch
) -> SavedPlaceOut:
    location = None
    if body.code:
        await limit_search(request)
        location = await _locate(request, body.code)
    engine = request.app.state.connections.postgres
    try:
        row = await saved_places.change(engine, user.id, id, body.label, body.address, location)
    except saved_places.LabelTaken:
        raise _label_taken() from None
    if row is None:
        raise _not_found()
    return _place(row)


@router.delete("/users/me/places/{id}", status_code=204)
async def remove_place(request: Request, user: CurrentUser, id: PlaceId) -> None:
    if not await saved_places.remove(request.app.state.connections.postgres, user.id, id):
        raise _not_found()
