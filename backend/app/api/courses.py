import asyncio
import logging
import time
from dataclasses import asdict
from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, Depends, Request

from app.api.deps import limit_generate
from app.core.config import get_settings
from app.core.errors import ApiError
from app.db.connections import LimitedDb
from app.db.courses import log_generation, save_courses
from app.schemas.courses import (
    ConditionsOut,
    CourseOut,
    CoursesIn,
    CoursesOut,
    PathOut,
    SuggestionOut,
)
from app.schemas.region import Location
from app.services.course_math import describe
from app.services.course_search import Candidate
from app.services.courses import Conditions, recommend
from app.services.region import out_of_service_area, service_region

TIME_LIMIT_SEC = 10  # 차례를 기다린 시간까지 더한 값

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/courses")


@router.post("/generate", dependencies=[Depends(limit_generate)])
async def generate(request: Request, body: CoursesIn, background: BackgroundTasks) -> CoursesOut:
    if not service_region().contains(body.start.lat, body.start.lng):
        raise out_of_service_area(service_region())
    db: LimitedDb = request.app.state.connections.routing
    region = get_settings().service_region
    wanted = Conditions(body.distance_km, body.flat, body.toilet)

    started = time.perf_counter()
    try:
        async with asyncio.timeout(TIME_LIMIT_SEC):
            result = await recommend(db, region, body.start.lat, body.start.lng, wanted)
            ids = await save_courses(db, region, result.courses) if result.courses else []
    except TimeoutError:
        logger.warning("코스 생성이 %s초를 넘어 멈춤", TIME_LIMIT_SEC)
        raise ApiError(
            503,
            "COURSES_UNAVAILABLE",
            "코스를 만드는 데 오래 걸리고 있어요. 잠시 후 다시 시도해 주세요.",
        ) from None
    duration_ms = round((time.perf_counter() - started) * 1000)
    # 응답을 보낸 뒤에 기록한다.
    background.add_task(_log, db, region, wanted, len(ids), duration_ms)

    suggestion = result.suggestion and SuggestionOut(
        message=result.suggestion.message,
        conditions=ConditionsOut(**asdict(result.suggestion.conditions)),
    )
    courses = [_course_out(*pair) for pair in zip(ids, result.courses, strict=True)]
    return CoursesOut(courses=courses, suggestion=suggestion)


async def _log(
    db: LimitedDb, region: str, wanted: Conditions, result_count: int, duration_ms: int
) -> None:
    try:
        await log_generation(
            db, region, **asdict(wanted), result_count=result_count, duration_ms=duration_ms
        )
    except Exception as e:
        logger.warning("코스 생성 기록을 남기지 못함: %s", type(e).__name__)


def _course_out(id: UUID, course: Candidate) -> CourseOut:
    return CourseOut(
        id=id,
        place=course.place,
        kind=course.kind,
        laps=course.laps,
        distance_m=round(course.distance_m),
        elevation_gain_m=round(course.gain_m),
        unverified_ratio=round(course.unverified_ratio, 2),
        toilet_count=len(course.toilets),
        toilets=[Location(lat=lat, lng=lng) for lng, lat in course.toilets],
        access_m=round(course.access_m),
        score=course.score,
        reason=describe(course.place, course.kind, course.laps, course.distance_m, course.flat),
        path=PathOut(coordinates=course.line),
    )
