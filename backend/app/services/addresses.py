"""도로명주소 API에서 주소와 좌표를 찾는다. 규칙은 docs/specs/saved-places.md에 있다.

검색어와 주소는 집 위치일 수 있어서 로그에 남기지 않는다.
"""

import asyncio
import logging
import math
import re
import unicodedata
from collections.abc import Callable

import httpx

from app.schemas.saved_places import AddressCode, AddressesOut, AddressOut

logger = logging.getLogger(__name__)

JUSO = "https://business.juso.go.kr/addrlink"
TIMEOUT_SEC = 5
MAX_ITEMS = 10

# 검색어에 이런 것이 있으면 도로명주소 쪽이 공격으로 보고 서버의 IP를 막을 수 있다.
NOT_ALLOWED = re.compile(r"[^가-힣ㄱ-ㅎㅏ-ㅣA-Za-z0-9 ,.()-]|-{2,}")
SQL_WORDS = re.compile(
    "OR|SELECT|INSERT|DELETE|UPDATE|CREATE|DROP|EXEC|UNION|FETCH|DECLARE|TRUNCATE", re.IGNORECASE
)
# 검색 API가 검색어를 받아 주지 않은 것. 고장이 아니라 못 찾은 것으로 본다.
BAD_QUERY = {"E0006", "E0008", "E0009", "E0010", "E0011", "E0012", "E0013", "E0015"}


class AddressesUnavailable(Exception):
    """도로명주소 서비스를 쓸 수 없다."""


class AddressNotLocated(Exception):
    """주소는 있지만 좌표가 없다."""


def safe_query(text: str) -> str | None:
    """도로명주소에 보내도 되는 검색어. 보낼 수 없으면 None."""
    # macOS에서 붙여 넣은 한글은 자모로 풀려 있을 수 있다.
    text = " ".join(NOT_ALLOWED.sub(" ", unicodedata.normalize("NFC", text)).split())
    if SQL_WORDS.search(text) or not any(char.isalnum() for char in text):
        return None
    return text


def _read_addresses(code: str, results: dict) -> AddressesOut:
    if code in BAD_QUERY:
        return AddressesOut(items=[], has_more=False)
    if code != "0":
        raise ValueError
    items = [
        AddressOut(
            address=item["roadAddr"],
            code=AddressCode(
                adm_cd=item["admCd"],
                rn_mgt_sn=item["rnMgtSn"],
                udrt_yn=item["udrtYn"],
                buld_mnnm=item["buldMnnm"],
                buld_slno=item["buldSlno"],
            ),
        )
        for item in results["juso"] or []
    ]
    return AddressesOut(items=items, has_more=int(results["common"]["totalCount"]) > len(items))


def _read_point(code: str, results: dict) -> tuple[float, float] | None:
    if code != "0":
        raise ValueError
    item = next(iter(results["juso"] or []), None)
    if not item or not item["entX"] or not item["entY"]:
        return None
    x, y = float(item["entX"]), float(item["entY"])
    if not (math.isfinite(x) and math.isfinite(y)):
        raise ValueError
    return x, y


class JusoClient:
    def __init__(self, http: httpx.AsyncClient, search_key: str, coord_key: str):
        self._http = http
        self._search_key = search_key
        self._coord_key = coord_key

    async def _ask[T](self, name: str, key: str, fields: dict, read: Callable[[str, dict], T]) -> T:
        if not key:
            logger.warning("도로명주소 %s의 승인키가 없음", name)
            raise AddressesUnavailable
        code = None
        try:
            async with asyncio.timeout(TIMEOUT_SEC):
                # 승인키와 주소가 URL에 남지 않게 본문으로 보낸다.
                response = await self._http.post(
                    f"{JUSO}/{name}.do", data={"confmKey": key, "resultType": "json", **fields}
                )
            if response.status_code != 200:
                raise ValueError
            # 실패해도 상태 코드는 200이고 errorCode로 알려준다.
            results = response.json()["results"]
            code = str(results["common"]["errorCode"])
            return read(code, results)
        except Exception as e:
            # 오류 글에는 주소가 있을 수 있어 종류와 코드만 남긴다.
            logger.warning("도로명주소 %s 실패: %s, 코드 %.10s", name, type(e).__name__, code)
            raise AddressesUnavailable from None

    async def search(self, query: str) -> AddressesOut:
        fields = {"keyword": query, "currentPage": 1, "countPerPage": MAX_ITEMS}
        return await self._ask("addrLinkApi", self._search_key, fields, _read_addresses)

    async def locate(self, code: AddressCode) -> tuple[float, float]:
        """건물 입구의 UTM-K 좌표 (x, y)."""
        fields = {
            "admCd": code.adm_cd,
            "rnMgtSn": code.rn_mgt_sn,
            "udrtYn": code.udrt_yn,
            "buldMnnm": code.buld_mnnm,
            "buldSlno": code.buld_slno,
        }
        point = await self._ask("addrCoordApi", self._coord_key, fields, _read_point)
        if point is None:
            raise AddressNotLocated
        return point
