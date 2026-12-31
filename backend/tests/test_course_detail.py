"""docs/specs/course-detail.md의 "코스 조회". 작은 길 그래프에서 만든 코스를 다시 읽는다."""

import asyncio
import json
import uuid
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from app.api import courses as api
from app.main import app
from tests.conftest import FakeConnections
from tests.helpers import fetch, run_sql
from tests.road_map import at, save_roads, town

START = at(-12.3, 4.56)
SHAPE = {
    "id", "place", "kind", "laps", "direction", "distance_m", "elevation_gain_m",
    "unverified_ratio", "toilet_count", "toilets", "path",
}  # fmt: skip


@pytest.fixture(scope="module")
def roads(road_db):
    save_roads(road_db, town())
    return road_db


@pytest.fixture
def client(roads, redis):
    with TestClient(app) as client:
        app.state.connections = FakeConnections(roads, redis)
        yield client
    asyncio.run(run_sql(roads, "TRUNCATE courses, generation_logs, parks CASCADE"))


@pytest.fixture
def courses(client):
    """추천받은 코스. 장소 이름으로 찾는다."""
    res = client.post("/courses/generate", json={"start": START, "distance_km": 5})
    return {course["place"]: course for course in res.json()["courses"]}


def add_park(target, name, left, bottom, right, top, area=20_000, region="songpa"):
    corners = [(left, bottom), (right, bottom), (right, top), (left, top), (left, bottom)]
    ring = [[at(*corner)["lng"], at(*corner)["lat"]] for corner in corners]
    shape = json.dumps({"type": "MultiPolygon", "coordinates": [[ring]]})
    quoted = "NULL" if name is None else f"'{name}'"
    asyncio.run(
        run_sql(
            target,
            "INSERT INTO parks (region, name, location, boundary, area_m2, source)"
            f" SELECT '{region}', {quoted}, ST_Centroid(g), g, {area}, 'osm'"
            f" FROM (SELECT ST_SetSRID(ST_GeomFromGeoJSON('{shape}'), 4326)) AS t(g)",
        )
    )


def read(client, course):
    res = client.get(f"/courses/{course['id']}")
    assert res.status_code == 200, res.text
    return res.json()


def test_생성한_코스와_값이_같다(client, courses):
    assert set(courses) == {"석촌호수", "탄천", "오금공원"}
    for course in courses.values():
        body = read(client, course)
        # 출발지마다 다른 값은 보내지 않는다.
        assert set(body) == SHAPE | {"parks"}
        assert body.pop("parks") == []
        assert body == {key: course[key] for key in SHAPE}
    assert courses["석촌호수"]["toilet_count"] == 2


def test_조회해도_추천한_시각은_그대로다(client, roads, courses):
    times = "SELECT id, last_recommended_at FROM courses ORDER BY id"
    before = fetch(roads, times)
    for course in courses.values():
        read(client, course)
    assert fetch(roads, times) == before


def test_코스가_지나는_공원을_많이_지나는_순서로_보낸다(client, roads, courses):
    # 호수는 (0, 300)에서 위로 약 414m인 원이고 둘레가 1.3km다.
    add_park(roads, None, -300, 650, 300, 800)
    add_park(roads, "송파나루공원", -300, 200, -100, 650)
    add_park(roads, "송파나루공원", 100, 200, 300, 650)
    add_park(roads, "작은공원", -300, 200, 300, 800, area=9_999)
    add_park(roads, "스치는공원", -20, 100, 20, 310)
    add_park(roads, "먼공원", 800, 200, 900, 800)
    add_park(roads, "광주공원", -300, 200, 300, 800, region="gwangju")

    parks = read(client, courses["석촌호수"])["parks"]

    assert [park["name"] for park in parks] == ["송파나루공원", None]
    pieces = [len(park["boundary"]["coordinates"]) for park in parks]
    assert pieces == [2, 1]
    assert {park["boundary"]["type"] for park in parks} == {"MultiPolygon"}


def test_나뉜_조각을_합쳐서_50m를_넘으면_보낸다(client, roads, courses):
    for left in (-40, 0):
        add_park(roads, "나뉜공원", left, 200, left + 38, 320)
    [park] = read(client, courses["석촌호수"])["parks"]
    assert park["name"] == "나뉜공원"


def test_이름_없는_공원은_서로_묶지_않는다(client, roads, courses):
    add_park(roads, None, -300, 200, -50, 800)
    add_park(roads, None, 50, 200, 300, 800)
    assert len(read(client, courses["석촌호수"])["parks"]) == 2


def test_없는_코스는_404고_번호_모양이_아니면_422다(client):
    res = client.get(f"/courses/{uuid.uuid4()}")
    assert res.status_code == 404
    assert res.json()["detail"]["code"] == "NOT_FOUND"
    assert client.get("/courses/lake").status_code == 422


def test_다른_지역의_코스는_404다(client, courses, monkeypatch):
    monkeypatch.setattr(api, "get_settings", lambda: SimpleNamespace(service_region="gwangju"))
    res = client.get(f"/courses/{courses['탄천']['id']}")
    assert res.status_code == 404
    assert res.json()["detail"]["code"] == "NOT_FOUND"
