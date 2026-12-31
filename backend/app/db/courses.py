"""courses와 generation_logs 테이블 SQL. 구조는 docs/specs/db-schema.md에 있다."""

import json
from collections.abc import Sequence
from uuid import UUID

from sqlalchemy import text

from app.db.connections import LimitedDb
from app.services.course_search import Candidate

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
