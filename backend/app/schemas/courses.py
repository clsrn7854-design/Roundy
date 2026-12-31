"""코스 API의 요청과 응답 모양. 설명은 docs/specs/api.md의 "코스"에 있다."""

from typing import Literal
from uuid import UUID

from pydantic import BaseModel

from app.schemas.members import DistanceKm
from app.schemas.region import BoundaryOut, Location

Direction = Literal["n", "ne", "e", "se", "s", "sw", "w", "nw"]


class CoursesIn(BaseModel):
    start: Location
    distance_km: DistanceKm
    flat: bool = False
    toilet: bool = False


class PathOut(BaseModel):
    """GeoJSON. 좌표는 [경도, 위도] 순서다."""

    type: Literal["LineString"] = "LineString"
    coordinates: list[tuple[float, float]]


class CourseSummary(BaseModel):
    """이름과 값. 즐겨찾기 목록도 함께 쓴다."""

    id: UUID
    place: str
    kind: Literal["out_and_back", "loop"]
    laps: int
    direction: Direction | None  # 순환이면 None
    distance_m: int
    elevation_gain_m: int


class CourseShape(CourseSummary):
    unverified_ratio: float
    toilet_count: int
    toilets: list[Location]
    path: PathOut


class CourseOut(CourseShape):
    """추천한 코스. 아래 셋은 출발지마다 달라서 저장하지 않는다."""

    access_m: int
    score: float
    reason: str


class ParkOut(BaseModel):
    name: str | None
    boundary: BoundaryOut


class CourseDetailOut(CourseShape):
    parks: list[ParkOut]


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
