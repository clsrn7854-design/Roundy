"""DB 구조 테스트. 임시 DB를 만들어 적용하고 끝나면 지운다. PostgreSQL이 꺼져 있으면 건너뛴다."""

import asyncio
import uuid
from pathlib import Path

import asyncpg
import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy.engine import make_url

from app.core.config import get_settings

BACKEND = Path(__file__).resolve().parents[1]
TABLES = {
    "users",
    "saved_places",
    "courses",
    "favorites",
    "toilets",
    "generation_logs",
    "llm_logs",
}
POINT = "ST_SetSRID(ST_MakePoint(127.1, 37.5), 4326)"
LINE = "ST_GeomFromText('LINESTRING(127.1 37.5, 127.11 37.51)', 4326)"


def dsn(url) -> str:
    return url.set(drivername="postgresql").render_as_string(hide_password=False)


async def run_sql(target: str, *statements: str) -> None:
    conn = await asyncpg.connect(target, timeout=3)
    try:
        for statement in statements:
            await conn.execute(statement)
    finally:
        await conn.close()


async def table_names(target: str) -> set[str]:
    conn = await asyncpg.connect(target)
    try:
        rows = await conn.fetch("SELECT tablename FROM pg_tables WHERE schemaname = 'public'")
        return {r["tablename"] for r in rows} & TABLES
    finally:
        await conn.close()


@pytest.fixture(scope="module")
def temp_db():
    """(alembic 설정, 접속 주소). 이름에 무작위 값을 넣어 개발 DB와 절대 겹치지 않게 한다."""
    main = make_url(get_settings().database_url)
    name = f"roundy_test_{uuid.uuid4().hex}"
    temp = main.set(database=name)
    try:
        asyncio.run(run_sql(dsn(main), f'CREATE DATABASE "{name}"'))
    except (OSError, TimeoutError):
        pytest.skip("PostgreSQL에 연결할 수 없음")
    try:
        asyncio.run(run_sql(dsn(temp), "CREATE EXTENSION postgis"))
        config = Config(BACKEND / "alembic.ini")
        config.attributes["database_url"] = temp.render_as_string(hide_password=False)
        command.upgrade(config, "head")
        yield config, dsn(temp)
    finally:
        asyncio.run(run_sql(dsn(main), f'DROP DATABASE "{name}" WITH (FORCE)'))


@pytest.fixture
async def db(temp_db):
    """테스트마다 되돌려서 서로 영향을 주지 않는다."""
    conn = await asyncpg.connect(temp_db[1])
    transaction = conn.transaction()
    await transaction.start()
    yield conn
    await transaction.rollback()
    await conn.close()


async def add_user(db, email="runner@example.com") -> int:
    return await db.fetchval(
        "INSERT INTO users (email, password_hash, nickname) VALUES ($1, 'hash', '러너')"
        " RETURNING id",
        email,
    )


async def add_course(db, route_hash="a" * 64):
    return await db.fetchval(
        "INSERT INTO courses (region, route_hash, place, kind, distance_m, elevation_gain_m,"
        f" unverified_ratio, geometry) VALUES ('songpa', $1, '한강', 'loop', 5000, 3, 0, {LINE})"
        " RETURNING id",
        route_hash,
    )


async def add_favorite(db, user_id, course_id) -> None:
    await db.execute(
        "INSERT INTO favorites (user_id, course_id, name) VALUES ($1, $2, '아침 코스')",
        user_id,
        course_id,
    )


async def add_place(db, user_id, label="집") -> None:
    await db.execute(
        "INSERT INTO saved_places (user_id, label, address, location)"
        f" VALUES ($1, $2, '서울특별시 송파구 올림픽로 300', {POINT})",
        user_id,
        label,
    )


async def test_user_defaults(db):
    row = await db.fetchrow("SELECT * FROM users WHERE id = $1", await add_user(db))

    assert (row["pace_sec_per_km"], row["pref_flat"], row["pref_distance_km"]) == (390, False, None)


async def test_email_must_be_lowercase(db):
    with pytest.raises(asyncpg.CheckViolationError):
        await add_user(db, "Runner@example.com")


async def test_email_is_unique(db):
    await add_user(db)
    with pytest.raises(asyncpg.UniqueViolationError):
        await add_user(db)


async def test_place_label_is_unique_per_user(db):
    first, second = await add_user(db), await add_user(db, "other@example.com")
    await add_place(db, first)
    await add_place(db, second)
    with pytest.raises(asyncpg.UniqueViolationError):
        await add_place(db, first)


async def test_same_route_is_stored_once(db):
    await add_course(db)
    with pytest.raises(asyncpg.UniqueViolationError):
        await add_course(db)


async def test_favorite_is_unique_per_user(db):
    user_id, course_id = await add_user(db), await add_course(db)
    await add_favorite(db, user_id, course_id)
    with pytest.raises(asyncpg.UniqueViolationError):
        await add_favorite(db, user_id, course_id)


async def test_deleting_user_keeps_course(db):
    user_id, course_id = await add_user(db), await add_course(db)
    await add_place(db, user_id)
    await add_favorite(db, user_id, course_id)

    await db.execute("DELETE FROM users WHERE id = $1", user_id)

    assert await db.fetchval("SELECT count(*) FROM saved_places") == 0
    assert await db.fetchval("SELECT count(*) FROM favorites") == 0
    assert await db.fetchval("SELECT count(*) FROM courses") == 1


async def test_favorited_course_cannot_be_deleted(db):
    user_id, course_id = await add_user(db), await add_course(db)
    await add_favorite(db, user_id, course_id)
    with pytest.raises(asyncpg.ForeignKeyViolationError):
        await db.execute("DELETE FROM courses WHERE id = $1", course_id)


async def test_toilet_needs_location_or_address(db):
    insert = "INSERT INTO toilets (region, source, source_id, address, location) VALUES "
    await db.execute(insert + f"('songpa', 'osm', 'node/1', NULL, {POINT})")
    await db.execute(insert + "('songpa', 'public', '1', '서울특별시 송파구 올림픽로 424', NULL)")
    with pytest.raises(asyncpg.CheckViolationError):
        await db.execute(insert + "('songpa', 'public', '2', NULL, NULL)")


def test_upgrade_and_downgrade(temp_db):
    config, target = temp_db

    assert asyncio.run(table_names(target)) == TABLES
    command.downgrade(config, "base")
    assert asyncio.run(table_names(target)) == set()
    command.upgrade(config, "head")
    assert asyncio.run(table_names(target)) == TABLES
