"""즐겨찾기 API의 요청과 응답 모양. 설명은 docs/specs/course-detail.md에 있다."""

from datetime import datetime
from typing import Annotated
from uuid import UUID

from pydantic import AfterValidator, BaseModel, StringConstraints

from app.schemas.courses import CourseSummary
from app.schemas.members import readable

FavoriteName = Annotated[
    str,
    StringConstraints(strip_whitespace=True, min_length=1, max_length=30),
    AfterValidator(readable),
]


class FavoriteIn(BaseModel):
    course_id: UUID
    name: FavoriteName


class FavoriteOut(BaseModel):
    id: int
    name: str
    created_at: datetime
    course: CourseSummary


class FavoritesOut(BaseModel):
    items: list[FavoriteOut]
