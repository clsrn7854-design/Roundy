"""docs/specs/saved-places.md의 "주소 찾기". 도로명주소 API는 tests/juso.py로 대신한다."""

import asyncio
import logging

import httpx
import pytest

from app.core.config import get_settings
from app.main import app
from app.services.addresses import safe_query
from tests.helpers import signup
from tests.juso import ADDRESS, CODE, COORD_KEY, SEARCH_KEY, FakeJuso, juso, results


@pytest.fixture
def fake(members, monkeypatch):
    monkeypatch.setattr(get_settings(), "juso_search_key", SEARCH_KEY)
    monkeypatch.setattr(get_settings(), "juso_coord_key", COORD_KEY)
    fake = FakeJuso()
    app.state.connections.http = fake.client()
    return fake


def search(client, headers, query="올림픽로 300"):
    return client.post("/addresses/search", json={"query": query}, headers=headers)


def test_주소와_코드를_보낸다(members, fake):
    res = search(members, signup(members))

    assert res.status_code == 200, res.text
    assert res.json() == {"items": [{"address": ADDRESS, "code": CODE}], "has_more": False}


def test_10개까지_부르고_더_있으면_알린다(members, fake):
    fake.search = results([juso(f"주소 {i}") for i in range(10)], total=11)
    body = search(members, signup(members)).json()

    assert len(body["items"]) == 10
    assert body["has_more"] is True
    assert fake.requests[0][2]["countPerPage"] == "10"


def test_지역_이름을_붙이고_키와_검색어를_본문으로_보낸다(members, fake):
    search(members, signup(members), "  올림픽로 300 ")

    [(name, request, form)] = fake.requests
    assert (name, request.method, request.url.query) == ("addrLinkApi.do", "POST", b"")
    assert form["keyword"] == "송파구 올림픽로 300"
    assert form["confmKey"] == SEARCH_KEY
    assert form["resultType"] == "json"


@pytest.mark.parametrize(
    ("text", "sent"),
    [
        ("올림픽로 300", "올림픽로 300"),
        ("백제고분로 45-1 (잠실동), A.B", "백제고분로 45-1 (잠실동), A.B"),
        ("올림픽로%300';[x]", "올림픽로 300 x"),
        ("올림픽로 300 -- x", "올림픽로 300 x"),
        ("\u1109\u1169\u11bc\u1111\u1161", "송파"),
        ("select 1", None),
        ("한강 Or 공원", None),
        ("FORUM", None),
        ("%%%", None),
        ("- , .", None),
        ("🏃", None),
    ],
)
def test_검색어를_거른다(text, sent):
    assert safe_query(text) == sent


@pytest.mark.parametrize("query", ["UNION 빌딩", "%=<>"])
def test_보낼_수_없는_검색어는_부르지_않고_빈_목록이다(members, fake, query):
    res = search(members, signup(members), query)

    assert (res.status_code, res.json()) == (200, {"items": [], "has_more": False})
    assert fake.requests == []


@pytest.mark.parametrize(
    "code", ["E0006", "E0008", "E0009", "E0010", "E0011", "E0012", "E0013", "E0015"]
)
def test_검색어_문제는_빈_목록이다(members, fake, code):
    fake.search = results(None, total=0, code=code)
    res = search(members, signup(members))

    assert (res.status_code, res.json()) == (200, {"items": [], "has_more": False})


@pytest.mark.parametrize("items", [None, []])
def test_못_찾으면_빈_목록이다(members, fake, items):
    fake.search = results(items, total=0)
    assert search(members, signup(members)).json() == {"items": [], "has_more": False}


@pytest.mark.parametrize(
    "reply",
    [
        *(results(None, code=code) for code in ("E0001", "E0014", "E0007", "-999", "E9999")),
        httpx.ConnectError("끊김"),
        httpx.Response(500, text="<html>"),
        httpx.Response(200, text="<html>"),
        httpx.Response(200, json={"message": "모양이 다름"}),
        results([juso(admCd="모름")]),
        results([{}]),
    ],
)
def test_쓸_수_없으면_503이다(members, fake, reply):
    fake.search = reply
    res = search(members, signup(members))

    assert res.status_code == 503
    assert res.json()["detail"] == {
        "code": "EXTERNAL_UNAVAILABLE",
        "message": "지금은 주소를 찾을 수 없어요. 잠시 후 다시 시도해 주세요.",
    }


def test_키가_없으면_부르지_않고_503이다(members, fake, monkeypatch):
    monkeypatch.setattr(get_settings(), "juso_search_key", "")

    assert search(members, signup(members)).status_code == 503
    assert fake.requests == []


def test_느리면_기다리지_않는다(members, fake, monkeypatch):
    async def slow(request):
        await asyncio.sleep(5)

    monkeypatch.setattr("app.services.addresses.TIMEOUT_SEC", 0.05)
    app.state.connections.http = httpx.AsyncClient(transport=httpx.MockTransport(slow))

    assert search(members, signup(members)).status_code == 503


@pytest.mark.parametrize("query", ["", "   ", "가" * 51, None])
def test_검색어_길이가_맞지_않으면_422다(members, fake, query):
    assert search(members, signup(members), query).status_code == 422
    assert fake.requests == []


def test_로그인하지_않으면_401이다(members, fake):
    res = search(members, {})

    assert res.status_code == 401
    assert res.json()["detail"]["code"] == "TOKEN_INVALID"
    assert fake.requests == []


def test_출발지_검색과_합쳐서_1분에_60번이다(members, fake, redis):
    me = signup(members)
    redis.counts["rate:search:testclient"] = {"count": 59, "ttl": 60}

    assert search(members, me).status_code == 200
    assert search(members, me).status_code == 429
    assert len(fake.requests) == 1


@pytest.mark.parametrize(
    "reply", [None, httpx.ConnectError("올림픽로"), results(None, code="E0001")]
)
def test_검색어와_주소와_키를_남기지_않는다(members, fake, redis, caplog, reply):
    me = signup(members)
    fake.search = reply or fake.search

    with caplog.at_level(logging.DEBUG):
        search(members, me)

    for secret in ("올림픽로", "%EC%98%AC", "신천동", SEARCH_KEY):
        assert secret not in caplog.text
        assert secret not in str(redis.counts)
    if isinstance(reply, dict):
        assert "E0001" in caplog.text
