"""data/의 적재 스크립트가 쓰는 SQL. 실제 원본 파일 없이 임시 DB로 확인한다."""

import asyncio
from datetime import date

import asyncpg
import pytest

from tests.helpers import fetch, run_sql
from tests.road_map import RoadMap, at

pytest.importorskip("osmium")

import load_graph  # noqa: E402
import load_toilets  # noqa: E402


@pytest.fixture
def db(road_db):
    yield road_db
    asyncio.run(run_sql(road_db, "TRUNCATE road_nodes, road_edges, parks, toilets CASCADE"))


def box(x1, y1, x2, y2):
    corners = [at(*p) for p in ((x1, y1), (x2, y1), (x2, y2), (x1, y2), (x1, y1))]
    points = ", ".join(f"{p['lng']} {p['lat']}" for p in corners)
    return f"ST_GeomFromText('MULTIPOLYGON((({points})))', 4326)"


def shore(y):
    a, b = at(-500, y), at(500, y)
    return f"ST_GeomFromText('LINESTRING({a['lng']} {a['lat']}, {b['lng']} {b['lat']})', 4326)"


def places(target, *, parks=(), waters=(), region="songpa"):
    """동서로 100m인 길 하나(y=0)에 붙는 이름."""

    async def run():
        conn = await asyncpg.connect(target)
        try:
            roads = RoadMap(region)
            roads.way([(0, 0), (100, 0)], green=bool(waters))
            await roads.save(conn)
            await conn.execute("UPDATE road_edges SET in_park = $1", bool(parks))
            for name, shape, area in parks:
                await conn.execute(
                    "INSERT INTO parks (region, name, location, boundary, area_m2, source)"
                    f" SELECT 'songpa', $1, ST_PointOnSurface(g), g, $2, 'test' FROM {shape} g",
                    name, area,
                )  # fmt: skip
            await conn.execute("CREATE TEMP TABLE water (name text, geometry geometry)")
            for name, shape in waters:
                await conn.execute(f"INSERT INTO water VALUES ($1, {shape})", name)
            await conn.execute(load_graph.SET_PLACE, "songpa", 100, 10_000)
            return await conn.fetchval("SELECT place FROM road_edges")
        finally:
            await conn.close()

    return asyncio.run(run())


BIG = ("올림픽공원", box(-500, -500, 500, 500), 1_000_000)
SMALL = ("장미광장", box(-50, -50, 150, 50), 20_000)


def test_강변_길에는_가장_가까운_강_이름이_붙는다(db):
    assert places(db, waters=[("한강", shore(90)), ("탄천", shore(-40))]) == "탄천"


def test_이름_없는_물이_더_가까워도_이름_있는_강을_쓴다(db):
    assert places(db, waters=[(None, shore(10)), ("한강", shore(80))]) == "한강"


def test_100m보다_먼_강의_이름은_쓰지_않는다(db):
    assert places(db, waters=[("한강", shore(120))]) is None


def test_공원이_겹치면_넓은_공원_이름을_쓴다(db):
    assert places(db, parks=[SMALL, BIG]) == "올림픽공원"


def test_강변이면서_공원이면_강_이름을_쓴다(db):
    assert places(db, parks=[BIG], waters=[("성내천", shore(30))]) == "성내천"


def test_이름_없는_공원뿐이면_비워_둔다(db):
    assert places(db, parks=[(None, BIG[1], BIG[2])]) is None


def test_다른_지역의_길은_바꾸지_않는다(db):
    assert places(db, parks=[BIG], region="gwangju") is None


def toilet_rows(target):
    query = "SELECT region, source, source_id, name, base_date FROM toilets ORDER BY id"
    return [tuple(r.values()) for r in fetch(target, query)]


def test_화장실을_다시_넣으면_그_지역의_OSM_화장실만_바뀐다(db):
    asyncio.run(
        run_sql(
            db,
            "INSERT INTO toilets (region, source, source_id, address) VALUES"
            " ('songpa', 'public', 'p1', '올림픽로 424'), ('gwangju', 'osm', 'n1', '상무대로')",
        )
    )

    async def load(rows):
        conn = await asyncpg.connect(db)
        try:
            await load_toilets.replace_toilets(conn, "songpa", rows, date(2026, 12, 27))
        finally:
            await conn.close()

    rows = [("n1", None, None, 127.1, 37.5), ("w2", "수변화장실", "24/7", 127.11, 37.51)]
    asyncio.run(load(rows))
    asyncio.run(load(rows))
    assert toilet_rows(db) == [
        ("songpa", "public", "p1", None, None),
        ("gwangju", "osm", "n1", None, None),
        ("songpa", "osm", "n1", None, date(2026, 12, 27)),
        ("songpa", "osm", "w2", "수변화장실", date(2026, 12, 27)),
    ]
    located = fetch(db, "SELECT ST_X(location) x, open_hours FROM toilets WHERE source_id = 'w2'")
    assert located == [{"x": 127.11, "open_hours": "24/7"}]
