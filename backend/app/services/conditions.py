"""날씨, 예보, 대기질, 특보를 모아 러닝 컨디션을 만든다.

규칙은 docs/specs/conditions.md ③에 있다.
"""

import asyncio
import json
import logging
from collections.abc import Awaitable, Callable
from dataclasses import asdict, dataclass
from datetime import datetime, timedelta
from typing import Any

from redis.asyncio import Redis

from app.schemas.conditions import AirOut, AlertOut, ConditionsOut, IndexOut, WeatherOut
from app.services import running_index
from app.services.air_stations import nearest_station
from app.services.condition_parsers import (
    Air,
    Alert,
    Weather,
    parse_air,
    parse_alerts,
    parse_observation,
    parse_rain_probability,
)
from app.services.grid import to_grid
from app.services.public_data import PublicDataClient

logger = logging.getLogger(__name__)

STALE_AFTER = timedelta(hours=3)


@dataclass(frozen=True)
class Source:
    name: str
    key: str
    refresh_after: timedelta
    fetch: Callable[[], Awaitable[Any]]
    parse: Callable[[Any], Any]


@dataclass(frozen=True)
class Loaded:
    value: Any
    fetched_at: datetime


class ConditionService:
    def __init__(self, redis: Redis, client: PublicDataClient):
        self._redis = redis
        self._client = client

    async def get(self, lat: float, lng: float, now: datetime) -> ConditionsOut:
        # 집처럼 자세한 위치가 와도 약 1km 단위로만 쓴다.
        lat, lng = round(lat, 2), round(lng, 2)
        nx, ny = to_grid(lat, lng)
        station = nearest_station(lat, lng)
        hour = timedelta(hours=1)

        weather, forecast, air, alerts = await asyncio.gather(
            self._load(
                Source(
                    "weather",
                    f"weather:{nx}:{ny}",
                    hour,
                    lambda: self._client.observation(nx, ny, now),
                    parse_observation,
                ),
                now,
            ),
            self._load(
                Source(
                    "forecast",
                    f"forecast:{nx}:{ny}",
                    hour,
                    lambda: self._client.forecast(nx, ny, now),
                    lambda payload: parse_rain_probability(payload, now),
                ),
                now,
            ),
            self._load(
                Source(
                    "air",
                    f"air:{station}",
                    hour,
                    lambda: self._client.air(station),
                    parse_air,
                ),
                now,
            ),
            self._load(
                Source(
                    "alerts",
                    "alert:all",
                    timedelta(minutes=30),
                    self._client.alerts,
                    parse_alerts,
                ),
                now,
            ),
        )
        # 특보에는 오래됐다는 표시가 없어서 오래된 값은 확인하지 못한 것으로 본다.
        if alerts and now - alerts.fetched_at > STALE_AFTER:
            alerts = None
        return build_conditions(
            weather=weather and weather.value,
            probability=forecast and forecast.value,
            air=air and air.value,
            station=station,
            alerts=alerts and alerts.value,
            now=now,
        )

    async def _load(self, source: Source, now: datetime) -> Loaded | None:
        """저장된 값이 새것이면 그대로, 아니면 새로 받는다. 못 받으면 저장된 값을 쓴다."""
        saved = await self._read(source.key)
        if saved and now - saved.fetched_at < source.refresh_after:
            return Loaded(source.parse(saved.value), saved.fetched_at)
        try:
            payload = await source.fetch()
            value = source.parse(payload)
        except Exception as e:
            # 하나가 실패해도 나머지는 보여준다. 오류 글에는 서비스 키가 든 주소가 있을 수 있어
            # 종류만 남긴다.
            logger.warning("%s 조회 실패: %s", source.name, type(e).__name__)
            return saved and Loaded(source.parse(saved.value), saved.fetched_at)
        await self._write(source.key, payload, now)
        return Loaded(value, now)

    async def _read(self, key: str) -> Loaded | None:
        try:
            text = await self._redis.get(key)
            if text is None:
                return None
            saved = json.loads(text)
            return Loaded(saved["payload"], datetime.fromisoformat(saved["fetched_at"]))
        except Exception as e:
            # Redis가 꺼져 있거나 저장된 값이 깨졌으면 없는 것으로 보고 새로 받는다.
            logger.warning("Redis 읽기 실패: %s", type(e).__name__)
            return None

    async def _write(self, key: str, payload: Any, now: datetime) -> None:
        # 만료 시간을 두지 않아서, 외부 API가 실패하면 같은 값을 마지막 정상 값으로 쓴다.
        text = json.dumps({"fetched_at": now.isoformat(), "payload": payload}, ensure_ascii=False)
        try:
            await self._redis.set(key, text)
        except Exception as e:
            logger.warning("Redis 저장 실패: %s", type(e).__name__)


def build_conditions(
    weather: Weather | None,
    probability: float | None,
    air: Air | None,
    station: str,
    alerts: list[Alert] | None,
    now: datetime,
) -> ConditionsOut:
    found = {"weather": weather, "forecast": probability, "air": air, "alerts": alerts}
    weather_stale = weather is not None and now - weather.observed_at > STALE_AFTER
    air_stale = air is not None and now - air.observed_at > STALE_AFTER

    # 오래된 값은 보여주기만 한다. 오래된 "비 안 옴"으로 좋음을 보여주지 않기 위해서다.
    usable_weather = None if weather_stale else weather
    usable_air = None if air_stale else air
    alert_types = {alert.type for alert in alerts or []}
    index = running_index.calculate_index(
        running_index.IndexInput(
            temperature_c=usable_weather and usable_weather.temperature_c,
            precipitation=usable_weather and usable_weather.precipitation,
            precipitation_probability=probability,
            wind_speed_ms=usable_weather and usable_weather.wind_speed_ms,
            pm10=usable_air and usable_air.pm10,
            pm25=usable_air and usable_air.pm25,
            heat_alert="heat" in alert_types,
            cold_alert="cold" in alert_types,
        )
    )
    return ConditionsOut(
        index=IndexOut(**asdict(index)),
        weather=weather
        and WeatherOut(
            **asdict(weather), precipitation_probability=probability, stale=weather_stale
        ),
        air=air
        and AirOut(
            **asdict(air),
            station=station,
            pm10_grade=None if air.pm10 is None else running_index.pm10_grade(air.pm10),
            pm25_grade=None if air.pm25 is None else running_index.pm25_grade(air.pm25),
            stale=air_stale,
        ),
        alerts=[AlertOut(**asdict(alert)) for alert in alerts or []],
        missing=[name for name, value in found.items() if value is None],
    )
