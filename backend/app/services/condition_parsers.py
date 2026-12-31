"""기상청과 에어코리아 응답을 읽는다. 규칙은 docs/specs/conditions.md ②에 있다.

네트워크를 쓰지 않는다. 정상 응답이 아니면 ResponseError를 내서 "값이 없음"과 "실패"를 구분한다.
"""

import re
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Any, Literal

from app.services.running_index import Precipitation

KST = timezone(timedelta(hours=9))

PRECIPITATION_CODES: dict[int, Precipitation] = {
    0: "none",
    1: "rain",
    2: "rain_snow",
    3: "snow",
    5: "rain",
    6: "rain_snow",
    7: "snow",
}
ALERT_TYPES = {"폭염": "heat", "한파": "cold"}


class ResponseError(Exception):
    """외부 API가 정상 응답을 주지 않았다."""


@dataclass(frozen=True)
class Weather:
    temperature_c: float | None
    humidity: float | None
    precipitation: Precipitation | None
    precipitation_mm: float | None
    wind_speed_ms: float | None
    observed_at: datetime


@dataclass(frozen=True)
class Air:
    pm10: float | None
    pm25: float | None
    observed_at: datetime


@dataclass(frozen=True)
class Alert:
    type: Literal["heat", "cold"]
    level: str
    issued_at: datetime


def _items(payload: Any) -> list[dict]:
    try:
        response = payload["response"]
        code = response["header"]["resultCode"]
        if code != "00":
            raise ResponseError(f"결과 코드 {code}")
        items = response["body"]["items"]
        # 기상청은 items 안에 item 목록이 있고, 에어코리아는 items가 바로 목록이다.
        items = items["item"] if isinstance(items, dict) else items
    except (KeyError, TypeError) as e:
        raise ResponseError("응답 모양이 다름") from e
    if not isinstance(items, list) or not items:
        raise ResponseError("응답에 값이 없음")
    return items


def _number(value: Any) -> float | None:
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def _kma_number(value: Any) -> float | None:
    """기상청은 값이 없으면 900 이상이나 -900 이하를 보낸다. 미세먼지에는 쓰지 않는다."""
    number = _number(value)
    return number if number is not None and -900 < number < 900 else None


def _kst(text: str, fmt: str) -> datetime:
    try:
        return datetime.strptime(text, fmt).replace(tzinfo=KST)
    except ValueError as e:
        raise ResponseError("시각을 읽을 수 없음") from e


def parse_observation(payload: Any) -> Weather:
    items = _items(payload)
    values = {item.get("category"): _kma_number(item.get("obsrValue")) for item in items}
    base = f"{items[0].get('baseDate')}{items[0].get('baseTime')}"
    return Weather(
        temperature_c=values.get("T1H"),
        humidity=values.get("REH"),
        precipitation=PRECIPITATION_CODES.get(values.get("PTY")),
        precipitation_mm=values.get("RN1"),
        wind_speed_ms=values.get("WSD"),
        observed_at=_kst(base, "%Y%m%d%H%M"),
    )


def parse_rain_probability(payload: Any, now: datetime) -> float | None:
    this_hour = now.astimezone(KST).strftime("%Y%m%d%H00")
    upcoming = [
        (time, item.get("fcstValue"))
        for item in _items(payload)
        if item.get("category") == "POP"
        and (time := f"{item.get('fcstDate')}{item.get('fcstTime')}") >= this_hour
    ]
    return _kma_number(min(upcoming)[1]) if upcoming else None


def _split_regions(text: str) -> list[str]:
    """괄호 밖의 쉼표로만 나눈다. "경기도(하남, 성남), 서울" → ["경기도(하남, 성남)", "서울"]"""
    return [part.strip() for part in re.split(r",(?![^(]*\))", text)]


def _covers(region: str, city: str, zone: str) -> bool:
    if not region.startswith(city):
        return False
    inside = re.search(r"\((.*)\)", region)
    if inside is None:
        return True
    names = inside[1]
    if "제외" in names:
        return zone not in names
    # "서남권"처럼 읽을 수 있는 구역만 있을 때만 해당하지 않는다고 판단한다.
    readable = all(name.strip().endswith("권") for name in names.split(","))
    return zone in names or not readable


def parse_alerts(payload: Any, city: str = "서울", zone: str = "동남권") -> list[Alert]:
    item = _items(payload)[0]
    if not isinstance(item.get("t6"), str):
        raise ResponseError("특보 글이 없음")
    issued_at = _kst(str(item.get("tmFc")), "%Y%m%d%H%M")
    alerts = []
    for line in item["t6"].splitlines():
        match = re.match(r"\s*o\s*(폭염|한파)(\S*)\s*:\s*(.+)", line)
        if match and any(_covers(region, city, zone) for region in _split_regions(match[3])):
            alerts.append(Alert(ALERT_TYPES[match[1]], match[2], issued_at))
    return alerts


def _air_time(text: Any) -> datetime:
    text = str(text)
    day, _, time = text.partition(" ")
    if time == "24:00":
        return _kst(day, "%Y-%m-%d") + timedelta(days=1)
    return _kst(text, "%Y-%m-%d %H:%M")


def parse_air(payload: Any) -> Air:
    readings = []
    for item in _items(payload):
        pm10, pm25 = _number(item.get("pm10Value")), _number(item.get("pm25Value"))
        if pm10 is not None or pm25 is not None:
            readings.append(Air(pm10, pm25, _air_time(item.get("dataTime"))))
    if not readings:
        raise ResponseError("측정값이 모두 비어 있음")
    return max(readings, key=lambda reading: reading.observed_at)
