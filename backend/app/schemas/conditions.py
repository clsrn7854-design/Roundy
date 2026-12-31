"""GET /conditions 응답 모양. 설명은 docs/specs/api.md의 "러닝 컨디션"에 있다."""

from datetime import datetime
from typing import Literal

from pydantic import BaseModel

from app.services.running_index import AirGrade, Factor, Grade, Precipitation, Status


class IndexOut(BaseModel):
    status: Status
    score: float | None
    grade: Grade | None
    reasons: list[str]
    low_factors: list[Factor]


class WeatherOut(BaseModel):
    temperature_c: float | None
    precipitation: Precipitation | None
    precipitation_mm: float | None
    precipitation_probability: float | None
    humidity: float | None
    wind_speed_ms: float | None
    observed_at: datetime
    stale: bool


class AirOut(BaseModel):
    station: str
    pm10: float | None
    pm10_grade: AirGrade | None
    pm25: float | None
    pm25_grade: AirGrade | None
    observed_at: datetime
    stale: bool


class AlertOut(BaseModel):
    type: Literal["heat", "cold"]
    level: str
    issued_at: datetime


class ConditionsOut(BaseModel):
    index: IndexOut
    weather: WeatherOut | None
    air: AirOut | None
    alerts: list[AlertOut]
    missing: list[Literal["weather", "forecast", "air", "alerts"]]
