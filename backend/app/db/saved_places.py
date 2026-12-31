"""saved_places 테이블 SQL. 구조는 docs/specs/db-schema.md에 있다."""

from collections.abc import Sequence

from sqlalchemy import RowMapping, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncEngine

from app.schemas.region import Location

MAX_PLACES = 5
COLUMNS = "id, label, address, ST_Y(location) AS lat, ST_X(location) AS lng"
POINT = "ST_SetSRID(ST_MakePoint(:lng, :lat), 4326)"


class PlaceLimit(Exception):
    """이미 다섯 곳을 저장했다."""


class LabelTaken(Exception):
    """같은 이름의 장소가 있다."""


async def to_wgs84(engine: AsyncEngine, x: float, y: float) -> Location:
    """도로명주소의 좌표(UTM-K, EPSG:5179)를 지도에서 쓰는 위도와 경도로 바꾼다."""
    query = """
        SELECT ST_Y(p) AS lat, ST_X(p) AS lng
        FROM ST_Transform(ST_SetSRID(ST_MakePoint(:x, :y), 5179), 4326) AS p
    """
    async with engine.connect() as conn:
        row = (await conn.execute(text(query), {"x": x, "y": y})).mappings().one()
    return Location(**row)


async def add(
    engine: AsyncEngine, user_id: int, label: str, address: str, location: Location
) -> RowMapping:
    """저장한 장소. 그 사이 탈퇴한 회원이면 LookupError."""
    async with engine.begin() as conn:
        # 동시에 저장해도 한 요청씩 세게 한다.
        user = await conn.scalar(
            text("SELECT id FROM users WHERE id = :id FOR UPDATE"), {"id": user_id}
        )
        if user is None:
            raise LookupError(user_id)
        count = await conn.scalar(
            text("SELECT count(*) FROM saved_places WHERE user_id = :id"), {"id": user_id}
        )
        if count >= MAX_PLACES:
            raise PlaceLimit
        result = await conn.execute(
            text(
                "INSERT INTO saved_places (user_id, label, address, location)"
                f" VALUES (:user_id, :label, :address, {POINT})"
                f" ON CONFLICT (user_id, label) DO NOTHING RETURNING {COLUMNS}"
            ),
            {"user_id": user_id, "label": label, "address": address, **location.model_dump()},
        )
        row = result.mappings().one_or_none()
        if row is None:
            raise LabelTaken
        return row


async def list_all(engine: AsyncEngine, user_id: int) -> Sequence[RowMapping]:
    """저장한 순서."""
    query = f"SELECT {COLUMNS} FROM saved_places WHERE user_id = :user_id ORDER BY created_at, id"
    async with engine.connect() as conn:
        return (await conn.execute(text(query), {"user_id": user_id})).mappings().all()


async def change(
    engine: AsyncEngine,
    user_id: int,
    id: int,
    label: str | None,
    address: str | None,
    location: Location | None,
) -> RowMapping | None:
    """None이 아닌 것만 고친다. 없거나 다른 회원의 것이면 None."""
    sets, values = [], {"id": id, "user_id": user_id}
    if label is not None:
        sets.append("label = :label")
        values["label"] = label
    if location is not None:
        sets.append(f"address = :address, location = {POINT}")
        values |= {"address": address, **location.model_dump()}
    query = (
        f"UPDATE saved_places SET {', '.join(sets)}"
        f" WHERE id = :id AND user_id = :user_id RETURNING {COLUMNS}"
    )
    try:
        async with engine.begin() as conn:
            return (await conn.execute(text(query), values)).mappings().one_or_none()
    except IntegrityError:
        # 이 고치기가 어길 수 있는 제약은 이름이 겹치지 않는 것뿐이다.
        raise LabelTaken from None


async def remove(engine: AsyncEngine, user_id: int, id: int) -> bool:
    """지웠으면 True. 없거나 다른 회원의 것이면 지우지 않고 False."""
    async with engine.begin() as conn:
        result = await conn.execute(
            text("DELETE FROM saved_places WHERE id = :id AND user_id = :user_id"),
            {"id": id, "user_id": user_id},
        )
    return result.rowcount == 1
