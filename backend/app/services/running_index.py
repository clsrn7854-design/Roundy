"""러닝 지수 계산. 규칙은 docs/specs/conditions.md ①에 있다.

외부 API나 DB를 쓰지 않는 순수 계산이다. 값을 모르면 None을 넣는다.
"""

from dataclasses import dataclass, field
from typing import Literal

Precipitation = Literal["none", "rain", "snow", "rain_snow"]
AirGrade = Literal["good", "normal", "bad", "very_bad"]
Grade = Literal["good", "normal", "caution", "poor"]
Status = Literal["scored", "indoor", "unavailable"]

Factor = Literal["temperature", "air", "rain", "wind"]

WEIGHTS: dict[Factor, float] = {"temperature": 0.35, "air": 0.35, "rain": 0.2, "wind": 0.1}
AIR_SCORES = {"good": 100, "normal": 70, "bad": 30, "very_bad": 0}
AIR_ORDER = ["good", "normal", "bad", "very_bad"]
# 항목 점수가 이보다 낮으면 점수를 낮춘 이유로 알린다.
LOW_SCORE = 60


@dataclass(frozen=True)
class IndexInput:
    temperature_c: float | None = None
    precipitation: Precipitation | None = None
    precipitation_probability: float | None = None
    wind_speed_ms: float | None = None
    pm10: float | None = None
    pm25: float | None = None
    heat_alert: bool = False
    cold_alert: bool = False


@dataclass(frozen=True)
class IndexResult:
    status: Status
    score: float | None = None
    grade: Grade | None = None
    reasons: list[str] = field(default_factory=list)
    low_factors: list[Factor] = field(default_factory=list)


def temperature_score(celsius: float) -> float:
    if celsius < 8:
        score = (celsius + 5) / 13 * 100
    elif celsius > 15:
        score = (30 - celsius) / 15 * 100
    else:
        score = 100
    return max(0.0, score)


def _grade_by_limits(value: float, limits: tuple[int, int, int]) -> AirGrade:
    for grade, limit in zip(AIR_ORDER, limits, strict=False):
        if value <= limit:
            return grade
    return "very_bad"


def pm10_grade(value: float) -> AirGrade:
    return _grade_by_limits(value, (30, 80, 150))


def pm25_grade(value: float) -> AirGrade:
    return _grade_by_limits(value, (15, 35, 75))


def worst_air_grade(pm10: float | None, pm25: float | None) -> AirGrade | None:
    grades = []
    if pm10 is not None:
        grades.append(pm10_grade(pm10))
    if pm25 is not None:
        grades.append(pm25_grade(pm25))
    return max(grades, key=AIR_ORDER.index, default=None)


def air_score(pm10: float | None, pm25: float | None) -> float | None:
    grade = worst_air_grade(pm10, pm25)
    return None if grade is None else AIR_SCORES[grade]


def rain_score(probability: float) -> float:
    if probability < 30:
        return 100
    return 50 if probability <= 60 else 20


def wind_score(speed_ms: float) -> float:
    if speed_ms < 4:
        return 100
    return 60 if speed_ms < 8 else 0


def grade_of(score: float) -> Grade:
    if score >= 80:
        return "good"
    if score >= 60:
        return "normal"
    return "caution" if score >= 40 else "poor"


def danger_reasons(data: IndexInput) -> list[str]:
    reasons = []
    if data.precipitation in ("rain", "rain_snow"):
        reasons.append("rain")
    if data.precipitation in ("snow", "rain_snow"):
        reasons.append("snow")
    if worst_air_grade(data.pm10, data.pm25) == "very_bad":
        reasons.append("air_very_bad")
    if data.heat_alert:
        reasons.append("heat_alert")
    if data.cold_alert:
        reasons.append("cold_alert")
    return reasons


def _score_if_known(score, value: float | None) -> float | None:
    return None if value is None else score(value)


def low_factors(scores: dict[Factor, float]) -> list[Factor]:
    """점수를 낮춘 항목. 많이 깎은 것부터 담는다."""
    low = [name for name, score in scores.items() if score < LOW_SCORE]
    return sorted(low, key=lambda name: WEIGHTS[name] * (100 - scores[name]), reverse=True)


def calculate_index(data: IndexInput) -> IndexResult:
    reasons = danger_reasons(data)
    if reasons:
        return IndexResult(status="indoor", reasons=reasons)
    # 비가 오는지 모르는 채로 점수를 내면 비 오는 날에 "좋음"이 나올 수 있다.
    if data.precipitation is None:
        return IndexResult(status="unavailable")

    scores = {
        "temperature": _score_if_known(temperature_score, data.temperature_c),
        "air": air_score(data.pm10, data.pm25),
        "rain": _score_if_known(rain_score, data.precipitation_probability),
        "wind": _score_if_known(wind_score, data.wind_speed_ms),
    }
    if scores["temperature"] is None and scores["air"] is None:
        return IndexResult(status="unavailable")

    known = {name: score for name, score in scores.items() if score is not None}
    total_weight = sum(WEIGHTS[name] for name in known)
    weighted = sum(WEIGHTS[name] * score for name, score in known.items())
    # 화면의 점수와 등급이 어긋나지 않게 반올림한 점수로 등급을 정한다.
    score = round(weighted / total_weight, 1)
    return IndexResult(
        status="scored", score=score, grade=grade_of(score), low_factors=low_factors(known)
    )
