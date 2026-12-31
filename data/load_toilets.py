"""OSM의 공중화장실을 toilets 테이블에 넣는다.

실행: docker compose exec backend python /data/load_toilets.py songpa
먼저 download_raw.py와 extract_region.py를 실행해 둔다. 다시 실행하면 그 지역의 OSM 화장실만
지우고 새로 넣는다.
"""

import asyncio
import os
import sys
from datetime import date

import asyncpg
import osmium
from load_graph import osm_date
from osmium import osm
from regions import PROCESSED_DIR, RAW_DIR, load_region

PRIVATE = {"private", "customers", "no"}
# (OSM 번호, 이름, 개방 시간, 경도, 위도). 번호 앞의 n은 점, w는 건물 모양이다.
Toilet = tuple[str, str | None, str | None, float, float]


def is_public_toilet(tags) -> bool:
    return tags.get("amenity") == "toilets" and tags.get("access") not in PRIVATE


def read_toilets(key: str) -> list[Toilet]:
    west, south, east, north = load_region(key)["extract_bbox"]
    found = []
    # 점은 지역 파일에 없어서(길에 쓰인 점만 남김) 전국 파일에서 찾는다.
    points = osmium.FileProcessor(RAW_DIR / "south-korea-latest.osm.pbf", osm.NODE)
    for node in points.with_filter(osmium.filter.TagFilter(("amenity", "toilets"))):
        if west <= node.lon <= east and south <= node.lat <= north and is_public_toilet(node.tags):
            name, hours = node.tags.get("name"), node.tags.get("opening_hours")
            found.append((f"n{node.id}", name, hours, node.lon, node.lat))
    # 건물 모양은 꼭짓점을 감싸는 네모의 가운데로 옮긴다.
    for obj in osmium.FileProcessor(PROCESSED_DIR / f"{key}.osm.pbf").with_locations():
        if not obj.is_way() or not is_public_toilet(obj.tags):
            continue
        lngs = [n.lon for n in obj.nodes if n.location.valid()]
        lats = [n.lat for n in obj.nodes if n.location.valid()]
        lng, lat = (min(lngs) + max(lngs)) / 2, (min(lats) + max(lats)) / 2
        if west <= lng <= east and south <= lat <= north:
            name, hours = obj.tags.get("name"), obj.tags.get("opening_hours")
            found.append((f"w{obj.id}", name, hours, lng, lat))
    return found


async def replace_toilets(
    conn: asyncpg.Connection, key: str, rows: list[Toilet], base_date: date | None
) -> None:
    async with conn.transaction():
        await conn.execute("DELETE FROM toilets WHERE region = $1 AND source = 'osm'", key)
        await conn.executemany(
            "INSERT INTO toilets"
            " (region, source, source_id, name, open_hours, location, base_date)"
            " VALUES ($1, 'osm', $2, $3, $4, ST_Point($5, $6, 4326), $7)",
            [(key, *row, base_date) for row in rows],
        )


async def load(key: str) -> None:
    rows = read_toilets(key)
    conn = await asyncpg.connect(os.environ["DATABASE_URL"].replace("+asyncpg", ""))
    try:
        await replace_toilets(conn, key, rows, osm_date())
    finally:
        await conn.close()
    print(f"화장실 {len(rows)}곳")


if __name__ == "__main__":
    asyncio.run(load(sys.argv[1] if len(sys.argv) > 1 else "songpa"))
