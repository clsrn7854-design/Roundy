"""docs/specs/conditions.md ③의 완료 조건.

외부 API는 httpx.MockTransport로, Redis는 dict로 대신한다. 나머지는 실제 코드가 돈다.
"""

import asyncio
import json
import logging
from datetime import datetime, timedelta

import httpx
import pytest
from fastapi.testclient import TestClient

from app.api.conditions import current_time
from app.core.config import get_settings
from app.main import app
from app.services.condition_parsers import KST
from app.services.region import service_region

NOW = datetime(2026, 12, 30, 14, 20, tzinfo=KST)
URL = "/conditions?lat=37.51&lng=127.10"


class FakeRedis:
    def __init__(self):
        self.data = {}
        self.broken = False

    async def get(self, key):
        if self.broken:
            raise ConnectionError("redis")
        return self.data.get(key)

    async def set(self, key, value):
        if self.broken:
            raise ConnectionError("redis")
        self.data[key] = value.encode()


class FakePublicData:
    """실제로 받은 응답의 모양을 줄여서 돌려준다."""

    def __init__(self):
        self.now = NOW
        self.requests = []
        self.failing = set()
        self.rain_type = "0"
        self.alert_text = "o 건조주의보 : 강원도(동해평지)"
        self.air_time = None

    def _kma(self, items):
        body = {"items": {"item": items}}
        return {"response": {"header": {"resultCode": "00"}, "body": body}}

    def _payload(self, name, params):
        if name == "getUltraSrtNcst":
            values = {"T1H": "30", "REH": "55", "PTY": self.rain_type, "RN1": "0", "WSD": "2"}
            base = {"baseDate": params["base_date"], "baseTime": params["base_time"]}
            return self._kma([base | {"category": k, "obsrValue": v} for k, v in values.items()])
        if name == "getVilageFcst":
            hours = [("1400", "20"), ("1500", "60"), ("1800", "20")]
            return self._kma(
                [
                    {"category": "POP", "fcstDate": "20261230", "fcstTime": t, "fcstValue": v}
                    for t, v in hours
                ]
            )
        if name == "getPwnStatus":
            return self._kma([{"t6": self.alert_text, "tmFc": 202612301000}])
        time = (self.air_time or self.now).strftime("%Y-%m-%d %H:00")
        items = [{"dataTime": time, "pm10Value": "60", "pm25Value": "50"}]
        return {"response": {"header": {"resultCode": "00"}, "body": {"items": items}}}

    def handle(self, request):
        name = request.url.path.rsplit("/", 1)[1]
        self.requests.append((name, dict(request.url.params)))
        if name in self.failing:
            raise httpx.ReadTimeout("느림", request=request)
        return httpx.Response(200, json=self._payload(name, dict(request.url.params)))

    def names(self):
        return sorted(name for name, _ in self.requests)


ALL = ["getMsrstnAcctoRltmMesureDnsty", "getPwnStatus", "getUltraSrtNcst", "getVilageFcst"]


class FakeConnections:
    def __init__(self, redis, public_data):
        self.redis = redis
        self.http = httpx.AsyncClient(transport=httpx.MockTransport(public_data.handle))


@pytest.fixture
def api():
    return FakePublicData()


@pytest.fixture
def redis():
    return FakeRedis()


@pytest.fixture
def client(api, redis):
    app.dependency_overrides[current_time] = lambda: api.now
    with TestClient(app) as c:
        c.app.state.connections = FakeConnections(redis, api)
        yield c
    app.dependency_overrides.clear()


def test_정상이면_명세의_모양으로_보낸다(client):
    res = client.get(URL)

    assert res.status_code == 200
    assert res.json() == {
        "index": {
            "status": "scored",
            "score": 40.5,
            "grade": "caution",
            "reasons": [],
            "low_factors": ["temperature", "air"],
        },
        "weather": {
            "temperature_c": 30,
            "precipitation": "none",
            "precipitation_mm": 0,
            "precipitation_probability": 20,
            "humidity": 55,
            "wind_speed_ms": 2,
            "observed_at": "2026-12-30T14:00:00+09:00",
            "stale": False,
        },
        "air": {
            "station": "송파구",
            "pm10": 60,
            "pm10_grade": "normal",
            "pm25": 50,
            "pm25_grade": "bad",
            "observed_at": "2026-12-30T14:00:00+09:00",
            "stale": False,
        },
        "alerts": [],
        "missing": [],
    }


def test_출발지의_격자와_측정소로_조회한다(client, api):
    client.get(URL)

    params = dict(api.requests)
    assert (params["getUltraSrtNcst"]["nx"], params["getUltraSrtNcst"]["ny"]) == ("62", "126")
    assert (params["getVilageFcst"]["nx"], params["getVilageFcst"]["ny"]) == ("62", "126")
    assert params["getVilageFcst"]["base_time"] == "1400"
    assert params["getMsrstnAcctoRltmMesureDnsty"]["stationName"] == "송파구"


def test_한파_특보면_실내_운동을_권한다(client, api):
    api.alert_text = "o 한파주의보 : 서울(동남권)"

    body = client.get(URL).json()

    assert body["index"] == {
        "status": "indoor",
        "score": None,
        "grade": None,
        "reasons": ["cold_alert"],
        "low_factors": [],
    }
    assert body["alerts"] == [
        {"type": "cold", "level": "주의보", "issued_at": "2026-12-30T10:00:00+09:00"}
    ]


def test_한_시간_안의_두_번째_요청은_외부_API를_부르지_않는다(client, api):
    first = client.get(URL).json()
    assert api.names() == ALL

    # 특보는 30분마다 새로 받으므로 그 안에서 확인한다.
    api.now += timedelta(minutes=29)
    assert client.get(URL).json() == first
    assert api.names() == ALL


def test_특보만_30분_뒤에_새로_받는다(client, api):
    client.get(URL)
    api.requests.clear()

    api.now += timedelta(minutes=31)
    client.get(URL)

    assert api.names() == ["getPwnStatus"]


def test_한_시간이_지나면_모두_새로_받는다(client, api):
    client.get(URL)
    api.requests.clear()

    api.now += timedelta(minutes=61)
    body = client.get(URL).json()

    assert api.names() == ALL
    assert body["weather"]["observed_at"] == "2026-12-30T15:00:00+09:00"


def test_저장한_예보에서_지금_시각의_강수확률을_고른다(client, api):
    api.now = NOW.replace(minute=30)
    assert client.get(URL).json()["weather"]["precipitation_probability"] == 20

    api.now = NOW.replace(hour=15, minute=10)
    assert client.get(URL).json()["weather"]["precipitation_probability"] == 60


def test_외부_API가_실패하면_저장된_값과_기준_시각을_보낸다(client, api):
    first = client.get(URL).json()

    api.failing = set(ALL)
    api.now += timedelta(hours=2)
    body = client.get(URL).json()

    assert body["weather"]["temperature_c"] == 30
    assert body["weather"]["observed_at"] == first["weather"]["observed_at"]
    assert body["weather"]["stale"] is False
    assert body["air"] == first["air"]


def test_3시간이_넘게_지난_값은_보여주되_점수에는_쓰지_않는다(client, api):
    client.get(URL)

    api.failing = set(ALL)
    api.now += timedelta(hours=3)
    body = client.get(URL).json()

    assert body["weather"]["stale"] is True
    assert body["weather"]["temperature_c"] == 30
    assert body["air"]["stale"] is True
    assert body["index"]["status"] == "unavailable"


def test_대기질만_오래됐으면_대기질을_빼고_점수를_낸다(client, api):
    api.air_time = NOW - timedelta(hours=4)

    body = client.get(URL).json()

    assert body["air"]["stale"] is True
    # 기온 0점, 강수 100점, 바람 100점: (20 + 10) / 0.65
    assert body["index"]["score"] == 46.2


def test_받은_지_3시간이_넘은_특보는_확인하지_못한_것으로_본다(client, api):
    api.alert_text = "o 한파주의보 : 서울(동남권)"
    client.get(URL)
    api.failing = {"getPwnStatus"}

    api.now += timedelta(hours=3)
    assert client.get(URL).json()["alerts"] != []

    api.now += timedelta(minutes=1)
    body = client.get(URL).json()
    assert body["alerts"] == []
    assert body["missing"] == ["alerts"]


def test_모두_실패하고_저장된_값도_없으면_unavailable로_200을_보낸다(client, api):
    api.failing = set(ALL)

    res = client.get(URL)

    assert res.status_code == 200
    assert res.json() == {
        "index": {
            "status": "unavailable",
            "score": None,
            "grade": None,
            "reasons": [],
            "low_factors": [],
        },
        "weather": None,
        "air": None,
        "alerts": [],
        "missing": ["weather", "forecast", "air", "alerts"],
    }


def test_예보만_실패하면_강수확률만_비운다(client, api):
    api.failing = {"getVilageFcst"}

    body = client.get(URL).json()

    assert body["weather"]["temperature_c"] == 30
    assert body["weather"]["precipitation_probability"] is None
    assert body["missing"] == ["forecast"]
    assert body["index"]["status"] == "scored"


def test_해석할_수_없는_응답은_저장된_값을_덮어쓰지_않는다(client, api, redis):
    client.get(URL)
    saved = dict(redis.data)

    api._payload = lambda name, params: {"response": {"header": {"resultCode": "22"}}}
    api.now += timedelta(hours=2)
    body = client.get(URL).json()

    assert body["weather"]["temperature_c"] == 30
    assert redis.data == saved


def test_상태_코드가_오류면_실패로_본다(client):
    client.app.state.connections.http = httpx.AsyncClient(
        transport=httpx.MockTransport(lambda request: httpx.Response(500, text="<xml/>"))
    )
    assert client.get(URL).json()["missing"] == ["weather", "forecast", "air", "alerts"]


def test_Redis가_꺼져_있어도_외부_API로_응답한다(client, redis):
    redis.broken = True

    res = client.get(URL)

    assert res.status_code == 200
    assert res.json()["index"]["score"] == 40.5
    assert res.json()["missing"] == []


def test_저장된_값이_깨져_있으면_새로_받는다(client, redis):
    redis.data = {"weather:62:126": b"{", "alert:all": b"[]"}

    body = client.get(URL).json()

    assert body["missing"] == []
    assert body["index"]["score"] == 40.5


@pytest.mark.parametrize(
    "query", ["lat=abc&lng=127.1", "lat=37.5", "lat=0&lng=0", "lat=nan&lng=127.1", "lat=51.5&lng=0"]
)
def test_한국_밖이나_숫자가_아닌_좌표는_422(client, api, query):
    assert client.get(f"/conditions?{query}").status_code == 422
    assert api.requests == []


@pytest.mark.parametrize("query", ["lat=35.16&lng=126.85", "lat=37.57&lng=126.98"])
def test_서비스_지역에서_먼_좌표는_400(client, api, query):
    res = client.get(f"/conditions?{query}")

    assert res.status_code == 400
    assert res.json()["detail"] == {
        "code": "OUT_OF_SERVICE_AREA",
        "message": "지금은 송파구에서 출발하는 코스만 찾을 수 있어요.",
    }
    assert api.requests == []


def test_줄여서_경계_밖으로_나간_좌표는_받는다(client):
    west, south, east, north = service_region().bbox
    for lat, lng in [(south, west), (north, east)]:
        res = client.get(f"/conditions?lat={lat:.2f}&lng={lng:.2f}")
        assert res.status_code == 200


def test_자세한_좌표도_소수_둘째_자리로_줄여_쓰고_저장하지_않는다(client, api, redis):
    client.get("/conditions?lat=37.512345&lng=127.101234")

    assert sorted(redis.data) == ["air:송파구", "alert:all", "forecast:62:126", "weather:62:126"]
    everything = json.dumps([api.requests, str(redis.data)], ensure_ascii=False)
    assert "37.51" not in everything
    assert "127.10" not in everything


def test_접속_기록에_좌표를_남기지_않는다(client, caplog):
    # uvicorn이 접속 기록을 남길 때 쓰는 모양 그대로 보낸다.
    logger = logging.getLogger("uvicorn.access")
    logger.addHandler(caplog.handler)
    try:
        with caplog.at_level(logging.INFO, logger="uvicorn.access"):
            logger.info('%s - "%s %s HTTP/%s" %d', "127.0.0.1:1234", "GET", URL, "1.1", 200)
    finally:
        logger.removeHandler(caplog.handler)

    assert "GET /conditions HTTP/1.1" in caplog.text
    assert "37.51" not in caplog.text


def test_로그에_서비스_키와_좌표를_남기지_않는다(client, api, caplog, monkeypatch):
    monkeypatch.setattr(get_settings(), "data_go_kr_service_key", "SECRET-KEY")
    api.failing = {"getPwnStatus"}

    with caplog.at_level(logging.INFO):
        client.get(URL)

    assert dict(api.requests)["getPwnStatus"]["serviceKey"] == "SECRET-KEY"
    assert "alerts" in caplog.text
    assert "SECRET-KEY" not in caplog.text
    assert "37.51" not in caplog.text


def test_응답이_느리면_기다리지_않고_실패로_본다(client, api, monkeypatch):
    async def slow_alerts(request):
        if request.url.path.endswith("getPwnStatus"):
            await asyncio.sleep(5)
        return api.handle(request)

    monkeypatch.setattr("app.services.public_data.TIMEOUT_SEC", 0.05)
    client.app.state.connections.http = httpx.AsyncClient(
        transport=httpx.MockTransport(slow_alerts)
    )

    body = client.get(URL).json()

    assert body["missing"] == ["alerts"]
    assert body["index"]["score"] == 40.5
