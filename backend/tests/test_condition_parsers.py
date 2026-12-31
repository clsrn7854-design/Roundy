"""docs/specs/conditions.md ②의 완료 조건. 응답은 실제로 받은 모양을 줄여서 쓴다."""

from datetime import datetime

import pytest

from app.services.condition_parsers import (
    KST,
    Alert,
    ResponseError,
    parse_air,
    parse_alerts,
    parse_observation,
    parse_rain_probability,
)


def kma(items, code="00"):
    return {"response": {"header": {"resultCode": code}, "body": {"items": {"item": items}}}}


def observation(**values):
    values = {"PTY": "0", "REH": "36", "RN1": "0", "T1H": "3.1", "WSD": "2.6"} | values
    return kma(
        [
            {"baseDate": "20261228", "baseTime": "1500", "category": k, "obsrValue": v}
            for k, v in values.items()
        ]
    )


def forecast(*hours):
    return kma(
        [
            {"category": "POP", "fcstDate": day, "fcstTime": time, "fcstValue": value}
            for day, time, value in hours
        ]
        + [{"category": "TMP", "fcstDate": "20261228", "fcstTime": "1500", "fcstValue": "2"}]
    )


def status(t6, t7="o 없음"):
    return kma([{"t6": t6, "t7": t7, "tmFc": 202612281300, "tmEf": "202612282100"}])


def air(*rows):
    items = [{"dataTime": time, "pm10Value": pm10, "pm25Value": pm25} for time, pm10, pm25 in rows]
    return {"response": {"header": {"resultCode": "00"}, "body": {"items": items}}}


def test_초단기실황을_읽는다():
    weather = parse_observation(observation())
    assert weather.temperature_c == 3.1
    assert weather.humidity == 36
    assert weather.precipitation == "none"
    assert weather.precipitation_mm == 0
    assert weather.wind_speed_ms == 2.6
    assert weather.observed_at == datetime(2026, 12, 28, 15, tzinfo=KST)


@pytest.mark.parametrize(
    ("code", "kind"),
    [
        ("0", "none"),
        ("1", "rain"),
        ("2", "rain_snow"),
        ("3", "snow"),
        ("5", "rain"),
        ("6", "rain_snow"),
        ("7", "snow"),
        ("9", None),
    ],
)
def test_강수_코드(code, kind):
    assert parse_observation(observation(PTY=code)).precipitation == kind


@pytest.mark.parametrize("value", ["-998.9", "-999", "900", "", "-", None])
def test_비정상_값은_값_없음(value):
    weather = parse_observation(observation(T1H=value, WSD=value, PTY=value))
    assert weather.temperature_c is None
    assert weather.wind_speed_ms is None
    assert weather.precipitation is None


@pytest.mark.parametrize(
    ("now", "expected"),
    [
        (datetime(2026, 12, 28, 15, 40, tzinfo=KST), 30),
        (datetime(2026, 12, 28, 14, 20, tzinfo=KST), 30),  # 14시 값이 없으면 15시
        (datetime(2026, 12, 28, 23, 10, tzinfo=KST), 70),  # 다음 날 0시
        (datetime(2026, 12, 29, 5, 0, tzinfo=KST), None),
    ],
)
def test_지금_시각의_강수확률(now, expected):
    payload = forecast(
        ("20261229", "0000", "70"), ("20261228", "1500", "30"), ("20261228", "1600", "60")
    )
    assert parse_rain_probability(payload, now) == expected


@pytest.mark.parametrize(
    "regions",
    [
        "서울",
        "서울특별시",
        "서울(동남권, 서남권)",
        "서울특별시(서울동남권)",
        "경기도(하남, 성남), 서울(동남권), 인천",
        "서울(서북권 제외)",
        "서울(알 수 없는 표기)",
    ],
)
def test_송파구에_해당하는_특보를_찾는다(regions):
    alerts = parse_alerts(status(f"o 건조주의보 : 강원도(동해평지)\r\no 한파주의보 : {regions}"))
    issued_at = datetime(2026, 12, 28, 13, tzinfo=KST)
    assert alerts == [Alert(type="cold", level="주의보", issued_at=issued_at)]


@pytest.mark.parametrize(
    "t6",
    [
        "o 없음",
        "o 한파주의보 : 강원도(철원, 화천), 경기도(파주)",
        "o 한파주의보 : 서울(서남권, 동북권)",
        "o 한파주의보 : 서울(동남권 제외)",
        "o 강풍주의보 : 서울(동남권)\r\no 건조주의보 : 서울",
    ],
)
def test_다른_지역과_다른_특보는_무시한다(t6):
    assert parse_alerts(status(t6)) == []


def test_폭염경보와_예비특보():
    alerts = parse_alerts(status("o 폭염경보 : 서울, 경기도", t7="o 한파주의보 : 서울"))
    assert [(a.type, a.level) for a in alerts] == [("heat", "경보")]


def test_통신장애로_빈_값이면_이전_시각을_쓴다():
    reading = parse_air(
        air(
            ("2026-12-28 16:00", "-", "-"),
            ("2026-12-28 15:00", "-", "-"),
            ("2026-12-28 14:00", "35", "12"),
        )
    )
    assert (reading.pm10, reading.pm25) == (35, 12)
    assert reading.observed_at == datetime(2026, 12, 28, 14, tzinfo=KST)


def test_하나만_비었으면_있는_값만_쓴다():
    reading = parse_air(air(("2026-12-28 16:00", "35", "-"), ("2026-12-28 15:00", "30", "12")))
    assert (reading.pm10, reading.pm25) == (35, None)


def test_황사로_900을_넘어도_값을_버리지_않는다():
    assert parse_air(air(("2026-12-28 16:00", "1200", "80"))).pm10 == 1200


def test_시각이_없으면_실패로_본다():
    with pytest.raises(ResponseError):
        parse_air(air((None, "35", "12")))


def test_24시는_다음_날_0시():
    reading = parse_air(air(("2026-12-31 24:00", "35", "12")))
    assert reading.observed_at == datetime(2027, 1, 1, 0, tzinfo=KST)


def test_대기질이_모두_비었으면_실패():
    with pytest.raises(ResponseError):
        parse_air(air(("2026-12-28 16:00", "-", "-")))


@pytest.mark.parametrize(
    "payload", [kma([], code="03"), {}, {"response": {"header": {"resultCode": "00"}}}, "점검 중"]
)
@pytest.mark.parametrize("parse", [parse_observation, parse_alerts, parse_air])
def test_정상_응답이_아니면_실패로_본다(parse, payload):
    with pytest.raises(ResponseError):
        parse(payload)
