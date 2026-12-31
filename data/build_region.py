"""OSM에서 구 경계를 꺼내 백엔드가 읽을 서비스 지역 파일로 만든다.

실행: docker compose exec backend python /data/build_region.py songpa
먼저 extract_region.py로 data/processed/{지역}.osm.pbf를 만들어 둔다.
배포하는 서버에는 data/ 폴더가 없어서 결과를 백엔드 안에 저장한다.
"""

import json
import sys
from math import cos, radians
from pathlib import Path

import osmium
from regions import PROCESSED_DIR, load_region

OUTPUT_DIR = Path("/app/app/data/regions")


def ring_points(ring) -> list[list[float]]:
    # 소수 여섯째 자리는 약 10cm다.
    return [[round(n.lon, 6), round(n.lat, 6)] for n in ring]


def find_boundary(source: Path, name: str) -> list:
    """GeoJSON MultiPolygon의 coordinates. 바깥 선 다음에 구멍을 놓는다."""
    for obj in osmium.FileProcessor(source).with_areas():
        if obj.is_area() and obj.tags.get("admin_level") == "6" and obj.tags.get("name") == name:
            return [
                [ring_points(outer), *(ring_points(hole) for hole in obj.inner_rings(outer))]
                for outer in obj.outer_rings()
            ]
    sys.exit(f"{name}의 경계를 찾지 못했다")


def area_km2(ring: list[list[float]]) -> float:
    lat_km = 111.32
    lng_km = lat_km * cos(radians(ring[0][1]))
    pairs = zip(ring, ring[1:], strict=False)
    return abs(sum(x1 * y2 - x2 * y1 for (x1, y1), (x2, y2) in pairs)) / 2 * lat_km * lng_km


def main(key: str) -> None:
    region = load_region(key)
    coordinates = find_boundary(PROCESSED_DIR / f"{key}.osm.pbf", region["name"])
    result = {
        "name": region["name"],
        "start": region["start"],
        "boundary": {"type": "MultiPolygon", "coordinates": coordinates},
    }
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    target = OUTPUT_DIR / f"{key}.json"
    target.write_text(
        json.dumps(result, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8"
    )
    points = sum(len(ring) for polygon in coordinates for ring in polygon)
    size = sum(area_km2(p[0]) - sum(map(area_km2, p[1:])) for p in coordinates)
    print(f"{region['name']}: 점 {points}개, {size:.1f}㎢, {target}")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "songpa")
