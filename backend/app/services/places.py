"""카카오에서 출발지를 찾는다. 규칙은 docs/specs/map-screen.md의 "출발지 검색"에 있다.

카카오 정책에 따라 결과를 DB나 Redis에 저장하지 않는다.
"""

import asyncio
import logging

import httpx

from app.schemas.places import PlaceOut
from app.schemas.region import Location
from app.services.region import Region

logger = logging.getLogger(__name__)

KAKAO = "https://dapi.kakao.com/v2/local/search"
TIMEOUT_SEC = 5
MAX_ITEMS = 10


class PlacesUnavailable(Exception):
    """카카오를 쓸 수 없어서, 못 찾은 것인지 알 수 없다."""


def _location(document: dict) -> Location:
    return Location(lat=float(document["y"]), lng=float(document["x"]))


def _address(document: dict) -> PlaceOut:
    return PlaceOut(name=document["address_name"], address=None, location=_location(document))


def _place(document: dict) -> PlaceOut:
    address = document["road_address_name"] or document["address_name"]
    return PlaceOut(name=document["place_name"], address=address, location=_location(document))


class KakaoClient:
    def __init__(self, http: httpx.AsyncClient, rest_key: str):
        self._http = http
        self._headers = {"Authorization": f"KakaoAK {rest_key}"}

    async def _search(self, kind: str, params: dict) -> list[dict]:
        async with asyncio.timeout(TIMEOUT_SEC):
            response = await self._http.get(
                f"{KAKAO}/{kind}.json", params=params, headers=self._headers
            )
        if response.status_code != 200:
            raise ValueError(f"상태 코드 {response.status_code}")
        return response.json()["documents"]

    async def places(self, query: str, bbox: tuple[float, float, float, float]) -> list[PlaceOut]:
        rect = ",".join(map(str, bbox))
        documents = await self._search("keyword", {"query": query, "rect": rect, "size": 15})
        return [_place(d) for d in documents]

    async def addresses(self, query: str) -> list[PlaceOut]:
        documents = await self._search("address", {"query": query, "size": 30})
        return [_address(d) for d in documents]


async def search_places(client: KakaoClient, region: Region, query: str) -> list[PlaceOut]:
    results = await asyncio.gather(
        client.addresses(query), client.places(query, region.bbox), return_exceptions=True
    )
    items, failed = [], False
    for name, result in zip(("주소", "장소"), results, strict=True):
        if isinstance(result, Exception):
            # 오류 글에는 검색어가 든 주소가 있을 수 있어 종류만 남긴다.
            logger.warning("카카오 %s 검색 실패: %s", name, type(result).__name__)
            failed = True
        else:
            # 네모로만 찾으면 이웃한 구의 가게가 섞인다.
            items += [i for i in result if region.contains(i.location.lat, i.location.lng)]
    if failed and not items:
        raise PlacesUnavailable
    return items[:MAX_ITEMS]
