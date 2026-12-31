"""찾은 코스 중에서 추천할 것을 고른다. 규칙은 docs/specs/courses.md에 있다."""

import asyncio
from collections.abc import Sequence
from dataclasses import dataclass, replace

from app.db.connections import LimitedDb
from app.services.course_math import shared
from app.services.course_search import Candidate, find_candidates

MAX_COURSES = 3
MAX_SHARED = 0.50


@dataclass(frozen=True)
class Conditions:
    distance_km: float
    flat: bool
    toilet: bool

    def allow(self, course: Candidate) -> bool:
        return (course.flat or not self.flat) and (bool(course.toilets) or not self.toilet)


@dataclass(frozen=True)
class Suggestion:
    message: str
    conditions: Conditions


@dataclass(frozen=True)
class Recommendation:
    courses: list[Candidate]
    suggestion: Suggestion | None = None


async def recommend(
    db: LimitedDb, region: str, lat: float, lng: float, wanted: Conditions
) -> Recommendation:
    found = await find_candidates(db, region, lat, lng, wanted.distance_km)
    courses = [course for course in found if wanted.allow(course)]
    if courses:
        return Recommendation(await asyncio.to_thread(choose, courses))
    if found:
        return Recommendation([], _relax(found, wanted))

    # 이 거리로는 아무것도 없었다. 다른 거리로 한 번만 더 찾는다.
    other = replace(wanted, distance_km=3 if wanted.distance_km > 3 else 5)
    found = await find_candidates(db, region, lat, lng, other.distance_km)
    if any(map(other.allow, found)):
        return Recommendation([], Suggestion(f"{other.distance_km}km 코스는 있어요.", other))
    return Recommendation([])


def choose(ranked: Sequence[Candidate]) -> list[Candidate]:
    """점수순으로 받아 최대 3개. 장소가 다른 코스를 먼저 채우고, 모자라면 같은 장소도 넣는다."""
    chosen: list[Candidate] = []
    for allow_same_place in (False, True):
        for course in ranked:
            if len(chosen) == MAX_COURSES:
                break
            if course in chosen:
                continue
            if not allow_same_place and course.place in {c.place for c in chosen}:
                continue
            if all(shared(course.samples, c.samples) <= MAX_SHARED for c in chosen):
                chosen.append(course)
    return [course for course in ranked if course in chosen]


def _relax(found: Sequence[Candidate], wanted: Conditions) -> Suggestion | None:
    """고른 조건을 빼 보고 코스가 있는 첫 조건을 제안한다. 이미 찾은 코스만 다시 본다."""
    options = []
    # 데이터에 빠진 화장실이 많아서 "화장실 없음"이 가장 덜 확실하다. 그래서 먼저 뺀다.
    if wanted.toilet:
        options.append(("화장실 조건을 빼면", replace(wanted, toilet=False)))
    if wanted.flat:
        options.append(("평지 조건을 빼면", replace(wanted, flat=False)))
    if wanted.toilet and wanted.flat:
        options.append(("평지와 화장실 조건을 빼면", replace(wanted, flat=False, toilet=False)))
    for text, conditions in options:
        if any(map(conditions.allow, found)):
            return Suggestion(f"{text} 코스가 있어요.", conditions)
    return None
