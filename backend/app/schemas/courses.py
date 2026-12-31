"""POST /courses/generate의 요청과 응답 모양. 설명은 docs/specs/api.md의 "코스"에 있다."""

from typing import Literal
from uuid import UUID

from pydantic import BaseModel

from app.schemas.members import DistanceKm
from app.schemas.region import Location


class CoursesIn(BaseModel):
    start: Location
    distance_km: DistanceKm
    flat: bool = False
    toilet: bool = False


class PathOut(BaseModel):
    """GeoJSON. 좌표는 [경도, 위도] 순서다."""

    type: Literal["LineString"] = "LineString"
    coordinates: list[tuple[float, float]]


class CourseOut(BaseModel):
    id: UUID
    place: str
    kind: Literal["out_and_back", "loop"]
    laps: int
    distance_m: int
    elevation_gain_m: int
    unverified_ratio: float
    toilet_count: int
    toilets: list[Location]
    access_m: int
    score: float
    reason: str
    path: PathOut


class ConditionsOut(BaseModel):
    distance_km: float
    flat: bool
    toilet: bool


class SuggestionOut(BaseModel):
    message: str
    conditions: ConditionsOut


class CoursesOut(BaseModel):
    courses: list[CourseOut]
    suggestion: SuggestionOut | None
