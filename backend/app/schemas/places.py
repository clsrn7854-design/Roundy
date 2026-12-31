"""POST /places/search의 요청과 응답 모양. 설명은 docs/specs/api.md의 "장소"에 있다."""

from typing import Annotated

from pydantic import BaseModel, StringConstraints

from app.schemas.region import Location


class PlaceSearchIn(BaseModel):
    query: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=50)]


class PlaceOut(BaseModel):
    name: str
    address: str | None
    location: Location


class PlacesOut(BaseModel):
    items: list[PlaceOut]
