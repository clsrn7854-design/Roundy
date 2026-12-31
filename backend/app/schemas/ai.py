"""AI API의 요청과 응답 모양. 설명은 docs/specs/ai.md에 있다."""

from typing import Annotated, Literal
from uuid import UUID

from pydantic import AfterValidator, BaseModel, Field, StringConstraints

from app.schemas.members import DistanceKm, readable


class ParseIn(BaseModel):
    text: Annotated[
        str,
        StringConstraints(strip_whitespace=True, min_length=1, max_length=200),
        AfterValidator(readable),
    ]


class ParsedConditions(BaseModel):
    """말하지 않은 조건은 None이다. 화면은 이미 고른 값을 그대로 둔다."""

    distance_km: float | None
    flat: bool | None
    toilet: bool | None


class ParseOut(BaseModel):
    status: Literal["ok", "not_understood", "unavailable"]
    conditions: ParsedConditions | None = None


class WantedConditions(BaseModel):
    distance_km: DistanceKm
    flat: bool
    toilet: bool


def _different(ids: list[UUID]) -> list[UUID]:
    if len(set(ids)) != len(ids):
        raise ValueError("같은 코스를 두 번 보낼 수 없어요.")
    return ids


class ExplainIn(BaseModel):
    course_ids: Annotated[list[UUID], Field(min_length=1, max_length=3), AfterValidator(_different)]
    conditions: WantedConditions


class ReasonOut(BaseModel):
    course_id: UUID
    reason: str


class ExplainOut(BaseModel):
    items: list[ReasonOut]
