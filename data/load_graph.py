"""build_graph.py가 만든 파일을 PostgreSQL에 넣고, 공원 안 길과 강변 길, 장소 이름을 표시한다.

실행: docker compose exec backend python /data/load_graph.py songpa
같은 지역을 다시 넣으면 그 지역의 길과 공원만 지우고 새로 넣는다. 한 트랜잭션이라
중간에 실패하면 이전 데이터가 그대로 남는다.
"""

import asyncio
import csv
import json
import os
import sys
import time
from datetime import UTC, datetime
from pathlib import Path

import asyncpg
import osmium
from osmium import osm
from regions import PROCESSED_DIR, RAW_DIR, load_region

RIVERSIDE_M = 100
# 뛸 만한 크기의 공원만 "공원 길"로 표시한다. 어린이공원이나 쌈지공원은 여기에 들지 않는다.
MIN_PARK_M2 = 10_000
# 강변 표시는 산책로에만 한다. 강변의 차도까지 좋은 길로 보지 않기 위해서다.
TRAILS = ["footway", "path", "pedestrian", "cycleway", "cycleway_unverified", "track"]

FLAG_PARK = """
UPDATE road_edges e SET in_park = true
FROM (
    SELECT e.id
    FROM road_edges e JOIN parks p ON ST_Intersects(e.geometry, p.boundary)
    WHERE e.region = $1 AND p.region = $1 AND p.area_m2 >= $2
    GROUP BY e.id, e.geometry
    HAVING ST_Length(ST_Intersection(e.geometry, ST_Union(p.boundary)))
           >= 0.5 * ST_Length(e.geometry)
) inside
WHERE e.id = inside.id
"""

# 도 단위 범위(&&)로 먼저 좁히고(인덱스 사용), 남은 것만 미터로 정확히 잰다.
FLAG_RIVERSIDE = """
UPDATE road_edges e SET riverside = true
WHERE e.region = $1 AND e.type = ANY($2) AND EXISTS (
    SELECT 1 FROM water w
    WHERE w.geometry && ST_Expand(e.geometry, 0.002)
      AND ST_DWithin(w.geometry::geography, ST_LineInterpolatePoint(e.geometry, 0.5)::geography, $3)
)
-- 물을 가로지르는 길은 강변 산책로가 아니라 다리다.
AND NOT EXISTS (
    SELECT 1 FROM water w WHERE w.geometry && e.geometry AND ST_Crosses(w.geometry, e.geometry)
)
"""

# 코스 이름에 쓸 장소. 강변 길은 가장 가까운 강·호수, 아니면 지나는 공원 중 가장 넓은 곳이다.
SET_PLACE = """
UPDATE road_edges e SET place = coalesce(
    (
        SELECT w.name FROM water w
        WHERE e.riverside AND w.name IS NOT NULL
          AND w.geometry && ST_Expand(e.geometry, 0.002)
          AND ST_DWithin(
              w.geometry::geography, ST_LineInterpolatePoint(e.geometry, 0.5)::geography, $2
          )
        ORDER BY ST_Distance(
            w.geometry::geography, ST_LineInterpolatePoint(e.geometry, 0.5)::geography
        ), w.name
        LIMIT 1
    ),
    (
        SELECT p.name FROM parks p
        WHERE e.in_park AND p.region = e.region AND p.name IS NOT NULL AND p.area_m2 >= $3
          AND ST_Intersects(p.boundary, ST_LineInterpolatePoint(e.geometry, 0.5))
        ORDER BY p.area_m2 DESC, p.name
        LIMIT 1
    )
)
WHERE e.region = $1 AND (e.riverside OR e.in_park)
"""


def read_csv(key: str, name: str) -> list[dict]:
    csv.field_size_limit(10_000_000)
    with (PROCESSED_DIR / f"{key}_{name}.csv").open(encoding="utf-8", newline="") as f:
        return list(csv.DictReader(f))


def osm_date():
    """원본 OSM 파일의 기준일. 공원 데이터의 기준일로 저장한다. 큰 파일을 여므로 한 번만 부른다."""
    with osmium.io.Reader(RAW_DIR / "south-korea-latest.osm.pbf", osm.NOTHING) as reader:
        stamp = reader.header().get("osmosis_replication_timestamp")
    return datetime.fromisoformat(stamp).astimezone(UTC).date() if stamp else None


async def load(key: str) -> None:
    load_region(key)
    started = time.perf_counter()
    nodes, edges, water = (read_csv(key, n) for n in ("nodes", "edges", "water"))
    base_date = osm_date()
    parks = json.loads((PROCESSED_DIR / f"{key}_parks.geojson").read_text("utf-8"))["features"]

    dsn = os.environ["DATABASE_URL"].replace("+asyncpg", "")
    conn = await asyncpg.connect(dsn)
    try:
        await conn.execute(Path(__file__).with_name("road_graph.sql").read_text("utf-8"))
        async with conn.transaction():
            for table in ("road_edges", "road_nodes", "parks"):
                await conn.execute(f"DELETE FROM {table} WHERE region = $1", key)

            # 글자로 된 WKT를 임시 테이블에 빠르게 복사한 뒤 도형으로 바꿔 옮긴다.
            await conn.execute(
                "CREATE TEMP TABLE n (id bigint, lng float8, lat float8, h real, c int)"
                " ON COMMIT DROP;"
                "CREATE TEMP TABLE e (s bigint, t bigint, len real, type text, name text, wkt text)"
                " ON COMMIT DROP;"
                "CREATE TEMP TABLE w (name text, wkt text) ON COMMIT DROP"
            )
            await conn.copy_records_to_table(
                "n",
                records=[
                    (int(r["id"]), float(r["lng"]), float(r["lat"]))
                    + (float(r["elevation_m"]), int(r["component_id"]))
                    for r in nodes
                ],
            )
            await conn.copy_records_to_table(
                "e",
                records=[
                    (int(r["source"]), int(r["target"]), float(r["length_m"]))
                    + (r["type"], r["name"] or None, r["wkt"])
                    for r in edges
                ],
            )
            await conn.copy_records_to_table(
                "w", records=[(r["name"] or None, r["wkt"]) for r in water]
            )
            await conn.execute(
                "INSERT INTO road_nodes SELECT id, $1, ST_Point(lng, lat, 4326), h, c FROM n", key
            )
            await conn.execute(
                "INSERT INTO road_edges (region, source, target, length_m, type, name, geometry)"
                " SELECT $1, s, t, len, type, name, ST_GeomFromText(wkt, 4326) FROM e",
                key,
            )
            await conn.executemany(
                "INSERT INTO parks (region, name, location, boundary, area_m2, source, base_date)"
                " SELECT $1, $2, ST_PointOnSurface(g), g, ST_Area(g::geography),"
                " 'OpenStreetMap', $4"
                " FROM (SELECT ST_Multi(ST_MakeValid(ST_GeomFromGeoJSON($3)))) AS t(g)",
                [
                    (key, p["properties"]["name"], json.dumps(p["geometry"]), base_date)
                    for p in parks
                ],
            )
            await conn.execute(
                "CREATE TEMP TABLE water ON COMMIT DROP AS"
                " SELECT name, ST_GeomFromText(wkt, 4326) AS geometry FROM w"
            )
            await conn.execute("CREATE INDEX ON water USING gist (geometry)")
            await conn.execute(FLAG_PARK, key, MIN_PARK_M2)
            await conn.execute(FLAG_RIVERSIDE, key, TRAILS, RIVERSIDE_M)
            await conn.execute(SET_PLACE, key, RIVERSIDE_M, MIN_PARK_M2)
        await conn.execute("ANALYZE road_nodes; ANALYZE road_edges; ANALYZE parks")

        row = await conn.fetchrow(
            "SELECT count(*) AS n, count(*) FILTER (WHERE in_park) AS park,"
            " count(*) FILTER (WHERE riverside) AS river, count(place) AS named"
            " FROM road_edges WHERE region = $1",
            key,
        )
        size = await conn.fetchval(
            "SELECT pg_size_pretty(sum(pg_total_relation_size(t::regclass)))"
            " FROM unnest(ARRAY['road_nodes', 'road_edges', 'parks']) t"
        )
    finally:
        await conn.close()
    print(
        f"지점 {len(nodes):,}개, 길 {row['n']:,}개(공원 {row['park']:,}, 강변 {row['river']:,}, "
        f"이름 {row['named']:,}), "
        f"공원 {len(parks)}개, 저장 용량 {size}, {time.perf_counter() - started:.0f}초"
    )


if __name__ == "__main__":
    asyncio.run(load(sys.argv[1] if len(sys.argv) > 1 else "songpa"))
