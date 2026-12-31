"""docs/specs/ai.md의 "API: 추천 이유". 작은 길 그래프에서 만든 코스를 쓰고, AI는 가짜다."""

import asyncio
import json
import uuid
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from app.api import ai as api
from app.main import app
from app.services.llm import Answer
from app.services.reasons import Reasons
from tests.conftest import FakeConnections
from tests.helpers import fetch, run_sql
from tests.road_map import at, save_roads, town
from tests.test_ai import ERRORS, FakeLlm, wants

START = at(-12.3, 4.56)
WANTED = {"distance_km": 5, "flat": False, "toilet": True}


@pytest.fixture(scope="module")
def roads(road_db):
    save_roads(road_db, town())
    return road_db


@pytest.fixture
def llm():
    return FakeLlm()


@pytest.fixture
def client(roads, redis, llm):
    with TestClient(app) as client:
        app.state.connections = FakeConnections(roads, redis)
        app.state.connections.llm = llm
        yield client
    asyncio.run(run_sql(roads, "TRUNCATE courses, generation_logs, llm_logs CASCADE"))


@pytest.fixture
def courses(client):
    res = client.post("/courses/generate", json={"start": START, "distance_km": 5})
    return res.json()["courses"]


def written(*texts):
    """번호 순서대로 쓴 AI의 답."""
    raw = {"reasons": [{"course": i, "text": text} for i, text in enumerate(texts, 1)]}
    return Answer(value=Reasons(**raw), raw=raw, input_tokens=1200, output_tokens=300, latency_ms=9)


def explain(client, ids, conditions=WANTED):
    return client.post("/ai/explain", json={"course_ids": ids, "conditions": conditions})


def ids_of(courses):
    return [course["id"] for course in courses]


def test_한_번만_부르고_번호를_코스와_맞춘다(client, llm, courses):
    assert len(courses) == 3
    llm.answer = written(*(f"{course['place']}에서 달려요." for course in courses))
    # 보낸 순서가 달라도 섞이지 않는다.
    llm.answer.value.reasons.reverse()
    res = explain(client, ids_of(courses))
    assert res.status_code == 200
    assert sorted(res.json()["items"], key=lambda item: item["course_id"]) == sorted(
        ({"course_id": c["id"], "reason": f"{c['place']}에서 달려요."} for c in courses),
        key=lambda item: item["course_id"],
    )
    assert len(llm.asked) == 1


def test_근거는_DB의_값이다(client, llm, courses):
    llm.answer = written("좋아요.", "좋아요.", "좋아요.")
    explain(client, ids_of(courses))
    sent = json.loads(llm.asked[0])
    assert sent["고른_조건"] == {"거리_km": 5, "평지": False, "화장실": True}
    for course, facts in zip(courses, sent["코스"], strict=True):
        assert facts["장소"] == course["place"]
        assert facts["거리_km"] == round(course["distance_m"] / 1000, 1)
        assert facts["오르막_m"] == course["elevation_gain_m"]
        assert facts.get("화장실_곳", 0) == course["toilet_count"]


def test_검사에_걸린_코스만_빠지고_이유가_기록된다(client, llm, courses, roads):
    llm.answer = written("달리기 좋아요.", "화장실이 99곳 있어요.", "안전한 길이에요.")
    items = explain(client, ids_of(courses)).json()["items"]
    assert [item["course_id"] for item in items] == [courses[0]["id"]]
    [row] = fetch(
        roads, "SELECT kind, success, parsed_conditions, response, request_masked FROM llm_logs"
    )
    assert (row["kind"], row["success"]) == ("explain", True)
    assert json.loads(row["parsed_conditions"]) == WANTED
    assert json.loads(row["request_masked"])["코스"][0]["장소"] == courses[0]["place"]
    response = json.loads(row["response"])
    assert response["dropped"] == {"2": "number", "3": "word"}
    assert len(response["reasons"]) == 3


def test_없는_번호와_두_번_쓴_번호는_버린다(client, llm, courses):
    raw = {
        "reasons": [
            {"course": 0, "text": "영번이에요."},
            {"course": 4, "text": "없는 코스예요."},
            {"course": 1, "text": "처음 글이에요."},
            {"course": 1, "text": "두 번째 글이에요."},
        ]
    }
    llm.answer = Answer(value=Reasons(**raw), raw=raw)
    items = explain(client, ids_of(courses)).json()["items"]
    assert items == [{"course_id": courses[0]["id"], "reason": "처음 글이에요."}]


def test_없는_코스는_빼고_번호를_맞춘다(client, llm, courses):
    llm.answer = written("달리기 좋아요.")
    ids = [str(uuid.uuid4()), courses[1]["id"]]
    items = explain(client, ids).json()["items"]
    assert items == [{"course_id": courses[1]["id"], "reason": "달리기 좋아요."}]


def test_코스가_모두_없으면_부르지_않는다(client, llm):
    res = explain(client, [str(uuid.uuid4())])
    assert (res.status_code, res.json(), llm.asked) == (200, {"items": []}, [])


def test_다른_지역의_코스는_없는_것과_같다(client, llm, courses, monkeypatch):
    monkeypatch.setattr(api, "get_settings", lambda: SimpleNamespace(service_region="gwangju"))
    assert explain(client, ids_of(courses)).json() == {"items": []}
    assert llm.asked == []


@pytest.mark.parametrize("error", ERRORS)
def test_AI가_실패하면_빈_목록이다(client, llm, courses, roads, error):
    llm.answer = Answer(error=error)
    res = explain(client, ids_of(courses))
    assert (res.status_code, res.json()) == (200, {"items": []})
    assert [row["error_code"] for row in fetch(roads, "SELECT error_code FROM llm_logs")] == [error]


def test_키가_없으면_부르지_않는다(client, llm, courses, roads):
    llm.ready = False
    assert explain(client, ids_of(courses)).json() == {"items": []}
    assert (llm.asked, fetch(roads, "SELECT id FROM llm_logs")) == ([], [])


def test_요청_모양이_틀리면_422다(client, llm):
    one = str(uuid.uuid4())
    four = [str(uuid.uuid4()) for _ in range(4)]
    for ids in ([], four, [one, one], ["lake"]):
        assert explain(client, ids).status_code == 422
    for part in ({"distance_km": 11}, {"flat": None}):
        assert explain(client, [one], WANTED | part).status_code == 422


def test_문장으로_찾기를_10번_해도_막히지_않는다(client, llm):
    llm.answer = wants(5)
    for _ in range(10):
        client.post("/ai/parse", json={"text": "5km"})
    one = [str(uuid.uuid4())]
    assert [explain(client, one).status_code for _ in range(11)] == [200] * 10 + [429]
