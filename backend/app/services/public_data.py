"""공공데이터포털 API(기상청, 에어코리아)를 부른다. 응답 해석은 condition_parsers가 맡는다."""

import asyncio
from datetime import datetime, timedelta
from typing import Any

import httpx

from app.services.condition_parsers import KST, ResponseError

KMA = "https://apis.data.go.kr/1360000"
AIR_KOREA = "https://apis.data.go.kr/B552584"

TIMEOUT_SEC = 5
# 발표 직후에는 값이 아직 없을 수 있다.
PUBLISH_DELAY = timedelta(minutes=15)


def observation_base(now: datetime) -> datetime:
    """초단기실황은 매시 정각 값이다."""
    return (now.astimezone(KST) - PUBLISH_DELAY).replace(minute=0, second=0, microsecond=0)


def forecast_base(now: datetime) -> datetime:
    """단기예보는 02, 05, 08, 11, 14, 17, 20, 23시에 나온다."""
    published = observation_base(now)
    return published - timedelta(hours=(published.hour - 2) % 3)


class PublicDataClient:
    def __init__(self, http: httpx.AsyncClient, service_key: str):
        self._http = http
        self._service_key = service_key

    async def _get(self, url: str, params: dict) -> Any:
        # httpx의 제한 시간은 연결, 읽기마다 따로 재므로 전체 시간을 여기서 제한한다.
        async with asyncio.timeout(TIMEOUT_SEC):
            response = await self._http.get(
                url, params={"serviceKey": self._service_key, "pageNo": 1} | params
            )
        if response.status_code != 200:
            raise ResponseError(f"상태 코드 {response.status_code}")
        return response.json()

    async def _kma(self, path: str, rows: int, **params) -> Any:
        return await self._get(f"{KMA}/{path}", {"dataType": "JSON", "numOfRows": rows} | params)

    async def observation(self, nx: int, ny: int, now: datetime) -> Any:
        base = observation_base(now)
        return await self._kma(
            "VilageFcstInfoService_2.0/getUltraSrtNcst",
            rows=10,
            base_date=base.strftime("%Y%m%d"),
            base_time=base.strftime("%H%M"),
            nx=nx,
            ny=ny,
        )

    async def forecast(self, nx: int, ny: int, now: datetime) -> Any:
        base = forecast_base(now)
        return await self._kma(
            "VilageFcstInfoService_2.0/getVilageFcst",
            rows=300,  # 약 24시간치
            base_date=base.strftime("%Y%m%d"),
            base_time=base.strftime("%H%M"),
            nx=nx,
            ny=ny,
        )

    async def alerts(self) -> Any:
        return await self._kma("WthrWrnInfoService/getPwnStatus", rows=1)

    async def air(self, station: str) -> Any:
        return await self._get(
            f"{AIR_KOREA}/ArpltnInforInqireSvc/getMsrstnAcctoRltmMesureDnsty",
            {
                "returnType": "json",
                "numOfRows": 24,
                "stationName": station,
                "dataTerm": "DAILY",
                "ver": "1.3",
            },
        )
