"""서비스 지역의 이름, 처음 출발지, 경계. 규칙은 docs/specs/map-screen.md에 있다.

파일은 data/build_region.py가 만들고, 어느 지역을 쓸지는 SERVICE_REGION으로 정한다.
"""

import json
from collections.abc import Iterator
from dataclasses import dataclass
from functools import cached_property, lru_cache
from pathlib import Path

from app.core.config import get_settings
from app.core.errors import ApiError

REGIONS_DIR = Path(__file__).resolve().parents[1] / "data" / "regions"
# 화면은 좌표를 약 1km로 줄여 보내므로 그만큼 밖으로 나갈 수 있다.
MARGIN_DEGREES = 0.01


@dataclass(frozen=True)
class Region:
    name: str
    start: dict
    boundary: dict

    def _rings(self) -> Iterator[list]:
        for polygon in self.boundary["coordinates"]:
            yield from polygon

    @cached_property
    def bbox(self) -> tuple[float, float, float, float]:
        """경계를 감싸는 네모 (서, 남, 동, 북)."""
        points = [point for ring in self._rings() for point in ring]
        lngs, lats = zip(*points, strict=True)
        return min(lngs), min(lats), max(lngs), max(lats)

    def contains(self, lat: float, lng: float) -> bool:
        # 점에서 동쪽으로 그은 선이 경계를 홀수 번 만나면 안이다.
        # 구멍의 선도 함께 세므로 구멍 안은 짝수 번이 되어 밖으로 나온다.
        inside = False
        for ring in self._rings():
            for (x1, y1), (x2, y2) in zip(ring, ring[1:], strict=False):
                if (y1 > lat) != (y2 > lat) and lng < x1 + (lat - y1) * (x2 - x1) / (y2 - y1):
                    inside = not inside
        return inside

    def near(self, lat: float, lng: float) -> bool:
        west, south, east, north = self.bbox
        return (
            south - MARGIN_DEGREES <= lat <= north + MARGIN_DEGREES
            and west - MARGIN_DEGREES <= lng <= east + MARGIN_DEGREES
        )


@lru_cache
def load_region(key: str) -> Region:
    return Region(**json.loads((REGIONS_DIR / f"{key}.json").read_text(encoding="utf-8")))


def service_region() -> Region:
    return load_region(get_settings().service_region)


def out_of_service_area(region: Region) -> ApiError:
    return ApiError(
        400,
        "OUT_OF_SERVICE_AREA",
        f"지금은 {region.name}에서 출발하는 코스만 찾을 수 있어요.",
    )
