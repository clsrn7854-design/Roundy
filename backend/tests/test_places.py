"""docs/specs/map-screen.md의 출발지 검색. 카카오는 httpx.MockTransport로 대신한다."""

import asyncio
import logging

import httpx
import pytest
from fastapi.testclient import TestClient

from app.core.config import get_settings
from app.main import app

INSIDE = {"x": "127.1028", "y": "37.5096"}
# 감싸는 네모 안이지만 송파구가 아닌 곳 (천호역)
OUTSIDE = {"x": "127.1235", "y": "37.5386"}


def place(name="석촌호수", road="서울 송파구 잠실로 148", **location):
    return {
        "place_name": name,
        "road_address_name": road,
        "address_name": "서울 송파구 잠실동 47",
        **(location or INSIDE),
    }


def address(name="서울 송파구 가락동 100", **location):
    return {"address_name": name, "address_type": "REGION_ADDR", **(location or INSIDE)}


class FakeKakao:
    def __init__(self):
        self.replies = {"keyword.json": [], "address.json": []}
        self.requests = {}

    def handle(self, request):
        name = request.url.path.rsplit("/", 1)[1]
        self.requests[name] = request
        reply = self.replies[name]
        if isinstance(reply, Exception):
            raise reply
        if isinstance(reply, httpx.Response):
            return reply
        return httpx.Response(200, json={"documents": reply, "meta": {}})


class FakeConnections:
    def __init__(self, redis, handler):
        self.redis = redis
        self.http = httpx.AsyncClient(transport=httpx.MockTransport(handler))


@pytest.fixture
def kakao():
    return FakeKakao()


@pytest.fixture
def client(kakao, redis, monkeypatch):
    monkeypatch.setattr(get_settings(), "kakao_rest_api_key", "KAKAO-SECRET")
    with TestClient(app) as c:
        app.state.connections = FakeConnections(redis, kakao.handle)
        yield c


def search(client, query="석촌호수"):
    return client.post("/places/search", json={"query": query})


def names(res):
    assert res.status_code == 200, res.text
    return [item["name"] for item in res.json()["items"]]


def test_주소를_먼저_놓고_장소를_뒤에_놓는다(client, kakao):
    kakao.replies = {"keyword.json": [place()], "address.json": [address()]}

    location = {"lat": 37.5096, "lng": 127.1028}
    assert search(client).json() == {
        "items": [
            {"name": "서울 송파구 가락동 100", "address": None, "location": location},
            {"name": "석촌호수", "address": "서울 송파구 잠실로 148", "location": location},
        ]
    }


def test_도로명이_없는_장소는_지번을_쓴다(client, kakao):
    kakao.replies["keyword.json"] = [place(road="")]

    assert search(client).json()["items"][0]["address"] == "서울 송파구 잠실동 47"


def test_합쳐서_최대_10개를_보낸다(client, kakao):
    kakao.replies = {
        "keyword.json": [place(f"장소{i}") for i in range(15)],
        "address.json": [address(f"주소{i}") for i in range(3)],
    }

    assert names(search(client)) == ["주소0", "주소1", "주소2", *(f"장소{i}" for i in range(7))]


def test_다듬은_검색어와_키를_카카오에_보낸다(client, kakao):
    search(client, "  석촌호수 ")

    keyword, addresses = kakao.requests["keyword.json"], kakao.requests["address.json"]
    assert keyword.url.params["query"] == addresses.url.params["query"] == "석촌호수"
    assert keyword.headers["Authorization"] == "KakaoAK KAKAO-SECRET"
    # 네모는 서,남,동,북 순서다.
    west, south, east, north = map(float, keyword.url.params["rect"].split(","))
    assert 127.0 < west < 127.1028 < east < 127.2
    assert 37.4 < south < 37.5096 < north < 37.6


def test_서비스_지역_밖의_결과는_뺀다(client, kakao):
    kakao.replies = {
        "keyword.json": [place("천호역", **OUTSIDE), place()],
        "address.json": [address("서울 강동구 천호동", **OUTSIDE)],
    }
    assert names(search(client)) == ["석촌호수"]

    kakao.replies["keyword.json"] = [place("천호역", **OUTSIDE)]
    assert names(search(client)) == []


FAILURES = [
    httpx.ConnectError("끊김"),
    httpx.Response(500, text="<html>"),
    httpx.Response(200, text="<html>"),
    httpx.Response(200, json={"message": "모양이 다름"}),
    httpx.Response(200, json={"documents": [{"x": "?"}]}),
]


@pytest.mark.parametrize("failure", FAILURES)
def test_한쪽만_실패하면_다른_쪽_결과를_보낸다(client, kakao, failure):
    kakao.replies = {"keyword.json": failure, "address.json": [address()]}
    assert names(search(client)) == ["서울 송파구 가락동 100"]

    kakao.replies = {"keyword.json": [place()], "address.json": failure}
    assert names(search(client)) == ["석촌호수"]


@pytest.mark.parametrize(
    "replies",
    [
        {"keyword.json": FAILURES[0], "address.json": FAILURES[0]},
        {"keyword.json": FAILURES[0], "address.json": []},
        {"keyword.json": [place("천호역", **OUTSIDE)], "address.json": FAILURES[0]},
    ],
)
def test_둘_다_실패하거나_남은_결과가_없으면_503(client, kakao, replies):
    kakao.replies = replies

    res = search(client)

    assert res.status_code == 503
    assert res.json()["detail"]["code"] == "EXTERNAL_UNAVAILABLE"


@pytest.mark.parametrize("query", ["", "   ", "가" * 51])
def test_비었거나_51자면_422(client, kakao, query):
    assert search(client, query).status_code == 422
    assert kakao.requests == {}


def test_50자는_찾는다(client):
    assert names(search(client, "가" * 50)) == []


def test_1분에_61번째는_429(client):
    for _ in range(60):
        assert search(client).status_code == 200

    res = search(client)

    assert res.status_code == 429
    assert res.json()["detail"]["code"] == "TOO_MANY_REQUESTS"
    assert int(res.headers["Retry-After"]) > 0


def test_검색_횟수는_로그인_횟수와_따로_센다(client, redis):
    search(client)

    assert list(redis.counts) == ["rate:search:testclient"]


def test_느리면_기다리지_않고_실패로_본다(client, kakao, monkeypatch):
    async def slow_keyword(request):
        if request.url.path.endswith("keyword.json"):
            await asyncio.sleep(5)
        return kakao.handle(request)

    monkeypatch.setattr("app.services.places.TIMEOUT_SEC", 0.05)
    app.state.connections = FakeConnections(app.state.connections.redis, slow_keyword)
    kakao.replies["address.json"] = [address()]

    assert names(search(client)) == ["서울 송파구 가락동 100"]


def test_장소와_검색어와_키를_남기지_않는다(client, kakao, redis, caplog):
    kakao.replies = {"keyword.json": [place()], "address.json": httpx.ConnectError("석촌호수")}

    with caplog.at_level(logging.DEBUG):
        assert names(search(client)) == ["석촌호수"]

    assert "ConnectError" in caplog.text
    for secret in ("석촌호수", "%EC%84%9D", "KAKAO-SECRET"):
        assert secret not in caplog.text
        assert secret not in str(redis.counts)
