"""docs/specs/ai.md의 "API: 문장으로 찾기"와 "기록과 개인정보". AI는 가짜다."""

import asyncio
import json
import logging

import pytest
from fastapi.testclient import TestClient

from app.api import ai as api
from app.main import app
from app.services.llm import Answer
from app.services.sentence import Wanted
from tests.conftest import FakeConnections
from tests.helpers import fetch, run_sql

ERRORS = ["timeout", "api_error", "refusal", "max_tokens", "bad_output"]


class FakeLlm:
    """정해 둔 답을 보내는 AI. 받은 글을 남긴다."""

    model = "fake-model"

    def __init__(self):
        self.ready = True
        self.answer = None
        self.asked = []

    async def ask(self, schema, system, user, max_tokens):
        self.asked.append(user)
        return self.answer


def wants(distance_km=None, flat=None, toilet=None):
    value = Wanted(distance_km=distance_km, flat=flat, toilet=toilet)
    return Answer(
        value=value, raw=value.model_dump(), input_tokens=612, output_tokens=48, latency_ms=830
    )


@pytest.fixture
def llm():
    return FakeLlm()


@pytest.fixture
def client(temp_db, redis, llm):
    with TestClient(app) as client:
        app.state.connections = FakeConnections(temp_db[1], redis)
        app.state.connections.llm = llm
        yield client
    asyncio.run(run_sql(temp_db[1], "TRUNCATE llm_logs"))


def parse(client, text="퇴근 후 5km 평지 화장실"):
    return client.post("/ai/parse", json={"text": text})


def logs(temp_db, columns="*"):
    return [dict(row) for row in fetch(temp_db[1], f"SELECT {columns} FROM llm_logs ORDER BY id")]


def test_찾은_조건을_보내고_말하지_않은_것은_null이다(client, llm):
    llm.answer = wants(5, True, None)
    res = parse(client)
    assert res.status_code == 200
    assert res.json() == {
        "status": "ok",
        "conditions": {"distance_km": 5, "flat": True, "toilet": None},
    }


@pytest.mark.parametrize("answer", [wants(), wants(15, True), wants(1.9)])
def test_찾지_못하거나_거리가_범위_밖이면_알아듣지_못한_것이다(client, llm, answer):
    llm.answer = answer
    assert parse(client).json() == {"status": "not_understood", "conditions": None}


@pytest.mark.parametrize("error", ERRORS)
def test_AI가_실패해도_200이다(client, llm, error):
    llm.answer = Answer(error=error)
    res = parse(client)
    assert (res.status_code, res.json()) == (200, {"status": "unavailable", "conditions": None})


def test_키가_없으면_부르지_않고_기록하지_않는다(client, llm, temp_db):
    llm.ready = False
    assert parse(client).json()["status"] == "unavailable"
    assert (llm.asked, logs(temp_db)) == ([], [])


@pytest.mark.parametrize("text", ["", "   ", "가" * 201, "5km\x00", None])
def test_빈칸과_201자와_제어_문자는_422다(client, llm, text):
    assert parse(client, text).status_code == 422
    assert llm.asked == []


def test_앞뒤_빈칸을_빼고_200자까지_받는다(client, llm):
    llm.answer = wants(5)
    assert parse(client, f"  {'가' * 200}  ").status_code == 200
    assert llm.asked == ["가" * 200]


def test_1분에_10번까지다(client, llm):
    llm.answer = wants(5)
    assert [parse(client).status_code for _ in range(10)] == [200] * 10
    res = parse(client)
    assert (res.status_code, res.json()["detail"]["code"]) == (429, "TOO_MANY_REQUESTS")
    assert len(llm.asked) == 10


def test_연락처를_가린_문장을_보내고_그대로_기록한다(client, llm, temp_db):
    llm.answer = wants(5)
    parse(client, "010-1234-5678 runner@example.com 5km")
    assert llm.asked == ["(가림) (가림) 5km"]
    assert [row["request_masked"] for row in logs(temp_db)] == llm.asked


def test_성공과_실패를_토큰_수와_시간까지_기록한다(client, llm, temp_db):
    llm.answer = wants(5, True)
    parse(client)
    llm.answer = Answer(raw="미안해요", error="bad_output", output_tokens=9, latency_ms=70)
    parse(client)
    columns = (
        "kind, model, success, error_code, input_tokens, output_tokens, latency_ms,"
        " parsed_conditions, response"
    )
    first, second = logs(temp_db, columns)
    for row in (first, second):
        row["parsed_conditions"] = json.loads(row["parsed_conditions"] or "null")
        row["response"] = json.loads(row["response"] or "null")
    conditions = {"distance_km": 5, "flat": True, "toilet": None}
    assert first == {
        "kind": "parse",
        "model": "fake-model",
        "success": True,
        "error_code": None,
        "input_tokens": 612,
        "output_tokens": 48,
        "latency_ms": 830,
        "parsed_conditions": conditions,
        "response": conditions,
    }
    assert second == {
        "kind": "parse",
        "model": "fake-model",
        "success": False,
        "error_code": "bad_output",
        "input_tokens": None,
        "output_tokens": 9,
        "latency_ms": 70,
        "parsed_conditions": None,
        "response": "미안해요",
    }


def test_새_기록을_남기면_30일_지난_기록만_지운다(client, llm, temp_db):
    old = (
        "INSERT INTO llm_logs (kind, model, request_masked, success, latency_ms, created_at)"
        " VALUES ('parse', 'm', '{0}', true, 1, now() - interval '{0}')"
    )
    asyncio.run(run_sql(temp_db[1], old.format("31 days"), old.format("29 days")))
    llm.answer = wants(5)
    parse(client, "새 문장")
    kept = [row["request_masked"] for row in logs(temp_db)]
    assert kept == ["29 days", "새 문장"]


def test_기록하지_못해도_답은_그대로다(client, llm, monkeypatch, caplog):
    async def broken(*args, **kwargs):
        raise RuntimeError("비밀-문장")

    monkeypatch.setattr(api, "save_log", broken)
    llm.answer = wants(5)
    assert parse(client).json()["status"] == "ok"
    assert "비밀-문장" not in caplog.text


def test_로그에_문장과_답이_없다(client, llm, caplog):
    llm.answer = Answer(raw="비밀-답", error="bad_output")
    with caplog.at_level(logging.DEBUG, logger="app"):
        parse(client, "비밀-문장 5km")
    assert "비밀" not in caplog.text
