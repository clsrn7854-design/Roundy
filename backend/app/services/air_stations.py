"""출발지에서 가장 가까운 대기질 측정소를 찾는다.

목록은 data/build_air_stations.py가 만든다. "도시대기" 측정소만 들어 있다.
"""

import json
from functools import lru_cache
from math import cos, radians
from pathlib import Path

STATIONS_FILE = Path(__file__).resolve().parents[1] / "data" / "air_stations.json"


@lru_cache
def _stations() -> list[dict]:
    return json.loads(STATIONS_FILE.read_text(encoding="utf-8"))


def nearest_station(lat: float, lng: float) -> str:
    # 경도 1도는 위도 1도보다 짧다. 순서만 비교하므로 실제 거리(m)로 바꾸지 않는다.
    lng_scale = cos(radians(lat))

    def distance(station: dict) -> float:
        return (station["lat"] - lat) ** 2 + ((station["lng"] - lng) * lng_scale) ** 2

    return min(_stations(), key=distance)["name"]
