"""docs/specs/courses.md의 "코스 만들기". 작은 길 그래프에서 실제 pgRouting으로 찾는다."""

import asyncio
from itertools import pairwise

import pytest
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import create_async_engine
from sqlalchemy.pool import NullPool

from app.db.connections import LimitedDb
from app.services.course_math import TOLERANCE
from app.services.course_search import Spot, _plan, find_candidates
from tests.helpers import fetch
from tests.road_map import RoadMap, at, city, save_roads, town


def no_heights():
    roads = RoadMap("no_heights", first_node=20_000)
    roads.way([(x, 0, None) for x in range(0, 3001, 100)], green=True)
    return roads


@pytest.fixture(scope="module")
def roads(road_db):
    save_roads(road_db, town(), city(), no_heights())
    return road_db


def search(target, x=0, y=0, km=5, region="songpa"):
    async def run():
        engine = create_async_engine(
            target.replace("postgresql://", "postgresql+asyncpg://"), poolclass=NullPool
        )
        start = at(x, y)
        try:
            return await find_candidates(LimitedDb(engine), region, start["lat"], start["lng"], km)
        finally:
            await engine.dispose()

    return asyncio.run(run())


@pytest.fixture(scope="module")
def found(roads):
    return search(roads)


def by_place(candidates, place):
    return [c for c in candidates if c.place == place]


def test_모든_코스가_필수_조건을_지킨다(roads, found):
    edges = {}
    for e in fetch(roads, "SELECT source, target, length_m, type, riverside FROM road_edges"):
        edges[frozenset((e["source"], e["target"]))] = e
    assert found
    for course in found:
        assert course.nodes[0] == course.nodes[-1]
        assert course.line[0] == course.line[-1]
        # 이어지지 않은 두 지점이 있으면 여기서 KeyError가 난다.
        passed = [edges[frozenset(pair)] for pair in pairwise(course.nodes)]
        length = sum(e["length_m"] for e in passed)
        assert course.distance_m == pytest.approx(length * course.laps, abs=1)
        assert abs(course.distance_m - 5000) <= 5000 * TOLERANCE
        assert sum(e["length_m"] for e in passed if e["riverside"]) >= 0.9 * length
        assert {e["type"] for e in passed}.isdisjoint({"steps", "residential"})


def test_짧은_호수는_여러_바퀴_긴_강변은_왕복이다(found):
    assert {(c.kind, c.laps) for c in by_place(found, "석촌호수")} == {("loop", 4)}
    assert {(c.kind, c.laps) for c in by_place(found, "탄천")} == {("out_and_back", 1)}


def test_여러_바퀴여도_경로는_한_바퀴만_담는다(found):
    lake = by_place(found, "석촌호수")[0]
    assert lake.distance_m == pytest.approx(5200, abs=5)
    assert len(lake.line) == 27


def test_막다른_산책로에는_들어가지_않는다(found):
    top = at(0, 760)["lat"]
    assert all(lat < top - 0.0001 for c in by_place(found, "석촌호수") for _, lat in c.line)


def test_입구까지_거리는_길까지의_직선거리를_더하고_코스에는_넣지_않는다(roads):
    lake = by_place(search(roads, x=-30, y=-40), "석촌호수")[0]
    assert lake.access_m == pytest.approx(350, abs=2)
    assert lake.distance_m == pytest.approx(5200, abs=5)


def test_출발지가_산책로_위면_바로_시작한다(roads):
    lake = by_place(search(roads, y=300), "석촌호수")[0]
    assert lake.access_m == pytest.approx(0, abs=1)


def test_오르막과_평지를_구분한다(found):
    assert all(c.flat and c.gain_m == 0 for c in by_place(found, "탄천"))
    hills = by_place(found, "오금공원")
    assert hills
    assert all(not c.flat and c.gain_m > 60 for c in hills)


def test_100m_안의_화장실만_센다(found):
    # 막다른 길 끝의 화장실은 호수 산책로에서 85m, 가장 위의 화장실은 385m 떨어져 있다.
    lake = by_place(found, "석촌호수")[0]
    assert len(lake.toilets) == 2
    assert all(c.toilets == [] for c in by_place(found, "탄천"))


def test_보행_표시가_없는_자전거도로의_비율을_알려_준다(roads, found):
    assert all(c.unverified_ratio == 0 for c in by_place(found, "석촌호수"))
    south = by_place(search(roads, km=4), "탄천")
    assert {round(c.unverified_ratio) for c in south} == {0, 1}


def test_되돌아올_수밖에_없는_경유지는_시도하지_않는다():
    """한 줄로 뻗은 길과, 1.5km를 가야 갈라지는 길에는 순환 코스가 없다."""
    tree = {0: Spot(0, (0, 0), 0.0, True, -1, -1)}
    for i in range(1, 31):
        tree[i] = Spot(i, (0, i * 100), i * 100.0, True, i - 1, i)
    for i in range(31, 41):
        far = 1500.0 + (i - 30) * 100
        tree[i] = Spot(i, (far - 1500, 1500), far, True, 15 if i == 31 else i - 1, i)
    plans = _plan(tree, list(tree.values()), 5000)
    assert plans
    assert all(len(via) == 1 for _, via in plans)


def test_점수가_높은_순서다(found):
    scores = [c.score for c in found]
    assert scores == sorted(scores, reverse=True)


def test_같은_요청이면_같은_결과다(roads, found):
    assert search(roads) == found


@pytest.mark.parametrize("region", ["city", "nowhere"])
def test_가까운_강변과_공원이_없으면_빈_목록이다(roads, region):
    assert search(roads, region=region) == []


def test_이름과_고도가_없는_산책로에서도_만든다(roads):
    courses = search(roads, km=3, region="no_heights")
    assert courses
    assert {c.place for c in courses} == {"이름 없는 산책로"}
    assert all(c.gain_m == 0 for c in courses)


def test_탐색_하나가_실패하면_DB_오류를_그대로_알린다(roads, monkeypatch):
    monkeypatch.setattr("app.services.course_search.INSIDE_COST", "e.no_such_column")
    with pytest.raises(DBAPIError):
        search(roads)
