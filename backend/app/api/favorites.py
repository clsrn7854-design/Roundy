from collections.abc import Mapping
from typing import Annotated

from fastapi import APIRouter, Path, Request
from sqlalchemy.exc import IntegrityError

from app.api.courses import course_not_found, summary_values
from app.api.deps import CurrentUser, token_invalid
from app.core.config import get_settings
from app.core.errors import ApiError
from app.db import favorites
from app.schemas.favorites import FavoriteIn, FavoriteOut, FavoritesOut
from app.services.condition_parsers import KST

MAX_BIGINT = 2**63 - 1

router = APIRouter(prefix="/favorites")


def _favorite(row: Mapping) -> FavoriteOut:
    return FavoriteOut(
        id=row["favorite_id"],
        name=row["name"],
        created_at=row["created_at"].astimezone(KST),
        course=summary_values(row),
    )


@router.post("", status_code=201)
async def add_favorite(request: Request, user: CurrentUser, body: FavoriteIn) -> FavoriteOut:
    engine = request.app.state.connections.postgres
    region = get_settings().service_region
    try:
        row = await favorites.add(engine, region, user.id, body.course_id, body.name)
    except LookupError:
        raise course_not_found() from None
    except IntegrityError:
        # 로그인을 확인한 다음 저장하기 전에 탈퇴했다.
        raise token_invalid() from None
    if row is None:
        raise ApiError(409, "ALREADY_FAVORITE", "이미 저장한 코스예요.")
    return _favorite(row)


@router.get("")
async def list_favorites(request: Request, user: CurrentUser) -> FavoritesOut:
    rows = await favorites.list_all(request.app.state.connections.postgres, user.id)
    return FavoritesOut(items=[_favorite(row) for row in rows])


@router.delete("/{id}", status_code=204)
async def remove_favorite(
    request: Request, user: CurrentUser, id: Annotated[int, Path(ge=1, le=MAX_BIGINT)]
) -> None:
    if not await favorites.remove(request.app.state.connections.postgres, user.id, id):
        raise ApiError(404, "NOT_FOUND", "없거나 이미 지운 즐겨찾기예요.")
