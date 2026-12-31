"""서비스 지역과 위치의 모양. 설명은 docs/specs/api.md에 있다."""

from typing import Literal

from pydantic import BaseModel


class Location(BaseModel):
    lat: float
    lng: float


class StartOut(BaseModel):
    name: str
    location: Location


class BoundaryOut(BaseModel):
    """GeoJSON. 좌표는 [경도, 위도] 순서다."""

    type: Literal["MultiPolygon"]
    coordinates: list[list[list[tuple[float, float]]]]


class RegionOut(BaseModel):
    name: str
    start: StartOut
    boundary: BoundaryOut
