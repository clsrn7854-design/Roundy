"""한국 전체 OSM 파일에서 한 지역만 잘라 data/processed/{지역}.osm.pbf로 저장한다.

실행: docker compose exec backend python /data/extract_region.py songpa
이후 단계는 작은 파일만 읽으므로 이 단계는 원본을 새로 받았을 때만 다시 실행한다.
"""

import sys
import time

import osmium
from osmium import osm
from regions import PROCESSED_DIR, RAW_DIR, load_region

SOURCE = RAW_DIR / "south-korea-latest.osm.pbf"
# 공원과 물가 경계, 구 경계는 여러 선을 묶은 relation으로 그려진 경우가 많다.
RELATION_KEYS = {"leisure", "natural", "waterway", "landuse"}

# 첫 점이 이보다 멀면(도 단위, 약 50km) 나머지 점은 보지 않는다. 전국의 선을 빠르게 거르기 위한 값.
FAR_DEGREES = 0.5


def touches(nodes, west: float, south: float, east: float, north: float) -> bool:
    """선의 점 중 하나라도 범위 안에 있으면 True."""
    first = nodes[0].location
    if first.valid() and not (
        west - FAR_DEGREES < first.lon < east + FAR_DEGREES
        and south - FAR_DEGREES < first.lat < north + FAR_DEGREES
    ):
        return False
    return any(
        n.location.valid() and west <= n.lon <= east and south <= n.lat <= north for n in nodes
    )


def main(key: str) -> None:
    region = load_region(key)
    west, south, east, north = region["extract_bbox"]
    PROCESSED_DIR.mkdir(exist_ok=True)
    target = PROCESSED_DIR / f"{key}.osm.pbf"
    started = time.perf_counter()

    kept_ways: set[int] = set()
    kept_relations = 0
    # 선(way)은 좌표를 직접 갖지 않으므로 with_locations가 점(node) 좌표를 채워준다.
    objects = (
        osmium.FileProcessor(SOURCE)
        .with_locations()
        .with_filter(osmium.filter.EntityFilter(osm.WAY | osm.RELATION))
    )
    # 남긴 선이 쓰는 점은 원본에서 다시 찾아 함께 저장한다(BackReferenceWriter).
    with osmium.BackReferenceWriter(target, ref_src=SOURCE, overwrite=True) as writer:
        for obj in objects:
            if obj.is_way():
                if touches(obj.nodes, west, south, east, north):
                    kept_ways.add(obj.id)
                    writer.add(obj)
            elif any(m.type == "w" and m.ref in kept_ways for m in obj.members):
                tags = obj.tags
                is_district = tags.get("admin_level") == "6"
                if is_district or any(k in tags for k in RELATION_KEYS):
                    kept_relations += 1
                    writer.add(obj)

    print(
        f"{region['name']}: 선 {len(kept_ways):,}개, 관계 {kept_relations:,}개, "
        f"{target.stat().st_size / 1e6:.1f}MB, {time.perf_counter() - started:.0f}초"
    )


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "songpa")
