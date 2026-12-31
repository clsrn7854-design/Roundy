"""docs/specs/courses.md의 "요청과 응답", "저장과 실패". 작은 길 그래프와 실제 pgRouting을 쓴다."""

import asyncio
import json
from dataclasses import replace
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.ext.asyncio import create_async_engine
from sqlalchemy.pool import NullPool

from app.api import courses as api
from app.db.connections import LimitedDb
from app.db.courses import save_courses
from app.main import app
from tests.conftest import FakeConnections
from tests.helpers import fetch, run_sql
from tests.road_map import at, city, save_roads, town
from tests.test_courses import course

START = at(-12.3, 4.56)
KEYS = {
    "id", "place", "kind", "laps", "direction", "distance_m", "elevation_gain_m",
    "unverified_ratio", "toilet_count", "toilets", "access_m", "score", "reason", "path",
}  # fmt: skip


@pytest.fixture(scope="module")
def roads(road_db):
    save_roads(road_db, town(), city())
    return road_db


@pytest.fixture
def client(roads, redis):
    with TestClient(app) as client:
        app.state.connections = FakeConnections(roads, redis)
        yield client
    asyncio.run(run_sql(roads, "TRUNCATE courses, generation_logs CASCADE"))


def generate(client, **change):
    return client.post("/courses/generate", json={"start": START, "distance_km": 5} | change)


def saved(target, table="courses"):
    return fetch(target, f"SELECT * FROM {table} ORDER BY created_at")


def test_코스를_점수순으로_최대_3개_보낸다(client):
    res = generate(client)
    assert res.status_code == 200
    body = res.json()
    assert body["suggestion"] is None
    courses = body["courses"]
    assert {c["place"] for c in courses} == {"석촌호수", "탄천", "오금공원"}
    assert all(set(c) == KEYS for c in courses)
    scores = [c["score"] for c in courses]
    assert scores == sorted(scores, reverse=True)

    lake = next(c for c in courses if c["place"] == "석촌호수")
    assert (lake["kind"], lake["laps"], lake["distance_m"]) == ("loop", 4, 5200)
    assert lake["reason"] == "석촌호수에서 네 바퀴 도는 5.2km 코스예요. 오르막이 거의 없어요."
    assert lake["path"]["type"] == "LineString"
    directions = {c["place"]: c["direction"] for c in courses}
    assert directions == {"석촌호수": None, "탄천": "n", "오금공원": "s"}
    assert lake["path"]["coordinates"][0] == pytest.approx([127.1028, at(0, 300)["lat"]], abs=1e-5)
    assert lake["toilet_count"] == len(lake["toilets"]) == 2
    assert set(lake["toilets"][0]) == {"lat", "lng"}


@pytest.mark.parametrize(
    "change",
    [
        {"distance_km": 1.9},
        {"distance_km": 10.1},
        {"distance_km": 5.55},
        {"distance_km": None},
        {"flat": None},
        {"toilet": None},
        {"start": None},
        {"start": {"lat": 37.5}},
    ],
)
def test_형식이_틀리면_422다(client, roads, change):
    assert generate(client, **change).status_code == 422
    assert saved(roads, "generation_logs") == []


def test_송파구_밖에서는_400이다(client, roads):
    res = generate(client, start={"lat": 37.5404, "lng": 127.0692})
    assert res.status_code == 400
    assert res.json()["detail"]["code"] == "OUT_OF_SERVICE_AREA"
    assert saved(roads, "generation_logs") == []


def test_1분에_10번까지_받는다(client):
    outside = {"lat": 37.5404, "lng": 127.0692}
    assert {generate(client, start=outside).status_code for _ in range(10)} == {400}
    res = generate(client)
    assert res.status_code == 429
    assert int(res.headers["Retry-After"]) > 0


def test_추천한_코스만_저장하고_다시_추천하면_같은_번호를_쓴다(client, roads):
    first = generate(client).json()
    rows = saved(roads)
    assert {str(r["id"]) for r in rows} == {c["id"] for c in first["courses"]}
    assert len(rows) == 3
    assert generate(client).json() == first
    again = saved(roads)
    assert len(again) == 3
    assert all(r["last_recommended_at"] > r["created_at"] for r in again)


def test_조건에_맞는_코스가_없으면_저장하지_않고_제안한다(client, roads):
    asyncio.run(run_sql(roads, "UPDATE toilets SET region = 'hidden'"))
    try:
        body = generate(client, flat=True, toilet=True).json()
    finally:
        asyncio.run(run_sql(roads, "UPDATE toilets SET region = 'songpa'"))
    assert body == {
        "courses": [],
        "suggestion": {
            "message": "화장실 조건을 빼면 코스가 있어요.",
            "conditions": {"distance_km": 5, "flat": True, "toilet": False},
        },
    }
    assert saved(roads) == []
    [log] = saved(roads, "generation_logs")
    assert log["result_count"] == 0


def test_가까운_강변이나_공원이_없으면_빈_목록이다(client, roads, monkeypatch):
    monkeypatch.setattr(api, "get_settings", lambda: SimpleNamespace(service_region="city"))
    res = generate(client)
    assert res.status_code == 200
    assert res.json() == {"courses": [], "suggestion": None}
    [log] = saved(roads, "generation_logs")
    assert log["result_count"] == 0


def test_요청마다_기록을_하나_남기고_출발지는_남기지_않는다(client, roads, caplog):
    caplog.set_level("DEBUG")
    generate(client, distance_km=4.8, toilet=True)
    [log] = saved(roads, "generation_logs")
    assert log.pop("id")
    assert log.pop("created_at")
    assert log.pop("duration_ms") > 0
    assert log.pop("distance_km") == pytest.approx(4.8)
    assert log.pop("result_count") >= 1
    assert log == {"region": "songpa", "flat": False, "toilet": True}

    places = fetch(roads, "SELECT to_jsonb(c)::text AS row FROM courses c")
    kept = caplog.text + json.dumps(places, default=str)
    # 소수 넷째 자리(약 10m)까지 같은 값이 없어야 한다.
    assert f"{START['lat']:.4f}" not in kept
    assert f"{START['lng']:.4f}" not in kept


def test_기록에_실패해도_코스를_보낸다(client, roads):
    asyncio.run(run_sql(roads, "ALTER TABLE generation_logs RENAME TO hidden_logs"))
    try:
        res = generate(client)
    finally:
        asyncio.run(run_sql(roads, "ALTER TABLE hidden_logs RENAME TO generation_logs"))
    assert res.status_code == 200
    assert res.json()["courses"]


def test_시간이_넘으면_503이고_그_뒤의_요청은_정상이다(client, roads, monkeypatch):
    with monkeypatch.context() as patch:
        patch.setattr(api, "TIME_LIMIT_SEC", 0.1)
        for _ in range(5):
            res = generate(client)
            assert res.status_code == 503
            assert res.json()["detail"]["code"] == "COURSES_UNAVAILABLE"
    assert saved(roads, "generation_logs") == []
    assert generate(client).status_code == 200


def test_DB_오류는_500이다(client, roads):
    asyncio.run(run_sql(roads, "ALTER TABLE road_edges RENAME TO hidden_edges"))
    try:
        res = generate(client)
    finally:
        asyncio.run(run_sql(roads, "ALTER TABLE hidden_edges RENAME TO road_edges"))
    assert res.status_code == 500
    assert res.json()["detail"]["code"] == "INTERNAL_ERROR"


def test_같은_코스들을_동시에_저장해도_하나씩만_남는다(client, roads):
    line = [(127.1, 37.5), (127.11, 37.5), (127.1, 37.5)]
    courses = [replace(course(f"장소{i}"), line=line) for i in range(3)]

    async def run():
        engine = create_async_engine(
            roads.replace("postgresql://", "postgresql+asyncpg://"), poolclass=NullPool
        )
        db = LimitedDb(engine)
        try:
            jobs = (save_courses(db, "songpa", courses[:: (-1) ** i]) for i in range(8))
            return await asyncio.gather(*jobs)
        finally:
            await engine.dispose()

    ids = asyncio.run(run())
    assert len(saved(roads)) == 3
    # 보낸 순서대로 번호를 돌려준다.
    assert all(got == ids[0][:: (-1) ** i] for i, got in enumerate(ids))
