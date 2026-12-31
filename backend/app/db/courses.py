"""courses와 generation_logs 테이블 SQL. 구조는 docs/specs/db-schema.md에 있다."""

import json
from collections.abc import Sequence
from uuid import UUID

from sqlalchemy import RowMapping, text
from sqlalchemy.ext.asyncio import AsyncEngine

from app.db.connections import LimitedDb
from app.services.course_math import near_points, resample, to_meters
from app.services.course_search import TOILET_M, Candidate

SUMMARY = "c.id, c.place, c.kind, c.laps, c.distance_m, c.elevation_gain_m"
PATH = "ST_AsGeoJSON(c.geometry)::json -> 'coordinates' AS line"

SAVE = text(
    """
    INSERT INTO courses (region, route_hash, place, kind, laps, distance_m, elevation_gain_m,
                         unverified_ratio, geometry)
    VALUES (:region, :route_hash, :place, :kind, :laps, :distance_m, :gain_m,
            :unverified_ratio, ST_SetSRID(ST_GeomFromGeoJSON(:path), 4326))
    ON CONFLICT (route_hash) DO UPDATE SET last_recommended_at = now()
    RETURNING id
    """
)


async def save_courses(db: LimitedDb, region: str, courses: Sequence[Candidate]) -> list[UUID]:
    """코스 번호를 받은 순서대로. 같은 길이 이미 있으면 그 번호를 쓰고 추천한 시각만 바꾼다."""
    ids = {}
    async with db.begin() as conn:
        # 요청마다 저장하는 순서가 다르면 서로 상대가 끝나기를 기다리다 멈출 수 있다.
        for course in sorted(courses, key=lambda c: c.route_hash):
            ids[course.route_hash] = await conn.scalar(
                SAVE,
                {
                    "region": region,
                    "route_hash": course.route_hash,
                    "place": course.place,
                    "kind": course.kind,
                    "laps": course.laps,
                    "distance_m": course.distance_m,
                    "gain_m": course.gain_m,
                    "unverified_ratio": course.unverified_ratio,
                    "path": json.dumps({"type": "LineString", "coordinates": course.line}),
                },
            )
    return [ids[course.route_hash] for course in courses]


async def find_course(engine: AsyncEngine, region: str, id: UUID) -> dict | None:
    """저장된 코스. line은 [경도, 위도] 목록이다."""
    query = f"""
        SELECT {SUMMARY}, c.unverified_ratio, {PATH}
        FROM courses c WHERE c.id = :id AND c.region = :region
    """
    async with engine.connect() as conn:
        row = (
            (await conn.execute(text(query), {"id": id, "region": region})).mappings().one_or_none()
        )
    return row and dict(row)


async def parks_on(engine: AsyncEngine, region: str, id: UUID) -> Sequence[RowMapping]:
    """코스가 50m 넘게 지나는 1만㎡ 이상 공원. 많이 지나는 순서로, 이름이 같은 조각은 묶는다."""
    query = """
        SELECT name, ST_AsGeoJSON(ST_Multi(ST_Union(boundary)))::json AS boundary
        FROM (
            SELECT p.id, p.name, p.boundary,
                   ST_Length(ST_Intersection(c.geometry, p.boundary)::geography) AS inside_m
            FROM courses c
            JOIN parks p ON p.region = c.region AND ST_Intersects(p.boundary, c.geometry)
            WHERE c.id = :id AND c.region = :region AND p.area_m2 >= 10000
        ) crossed
        GROUP BY name, CASE WHEN name IS NULL THEN id END
        HAVING sum(inside_m) > 50
        ORDER BY sum(inside_m) DESC, min(id)
    """
    async with engine.connect() as conn:
        return (await conn.execute(text(query), {"id": id, "region": region})).mappings().all()


async def toilets_near(
    engine: AsyncEngine, region: str, line: Sequence[Sequence[float]]
) -> list[tuple[float, float]]:
    """코스 근처 화장실의 [경도, 위도]. 추천할 때와 같은 계산이라 개수가 달라지지 않는다."""
    query = """
        SELECT ST_X(location) AS lng, ST_Y(location) AS lat FROM toilets
        WHERE region = :region AND location IS NOT NULL ORDER BY id
    """
    async with engine.connect() as conn:
        rows = (await conn.execute(text(query), {"region": region})).all()
    toilets = [(row.lng, row.lat) for row in rows]
    near = near_points(to_meters(toilets), resample(to_meters(line), 20), TOILET_M)
    return [toilets[i] for i in near]


async def log_generation(
    db: LimitedDb,
    region: str,
    distance_km: float,
    flat: bool,
    toilet: bool,
    result_count: int,
    duration_ms: int,
) -> None:
    """성공률을 계산할 기록. 회원 번호와 출발지는 남기지 않는다."""
    async with db.begin() as conn:
        await conn.execute(
            text(
                "INSERT INTO generation_logs"
                " (region, distance_km, flat, toilet, result_count, duration_ms)"
                " VALUES (:region, :distance_km, :flat, :toilet, :result_count, :duration_ms)"
            ),
            {
                "region": region,
                "distance_km": distance_km,
                "flat": flat,
                "toilet": toilet,
                "result_count": result_count,
                "duration_ms": duration_ms,
            },
        )
