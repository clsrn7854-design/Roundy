"""주소 찾기와 저장된 장소의 요청과 응답 모양. 설명은 docs/specs/saved-places.md에 있다."""

from typing import Annotated, Literal, Self

from pydantic import AfterValidator, BaseModel, Field, StringConstraints, model_validator

from app.schemas.members import readable
from app.schemas.region import Location

PlaceLabel = Annotated[
    str,
    StringConstraints(strip_whitespace=True, min_length=1, max_length=20),
    AfterValidator(readable),
]
Address = Annotated[
    str,
    StringConstraints(strip_whitespace=True, min_length=1, max_length=200),
    AfterValidator(readable),
]
BuildingNumber = Annotated[int, Field(ge=0, le=99_999)]


class AddressCode(BaseModel):
    """좌표를 찾는 데 쓰는 도로명주소 코드. 화면은 받은 그대로 돌려보낸다."""

    adm_cd: Annotated[str, StringConstraints(pattern=r"^[0-9]{10}$")]
    rn_mgt_sn: Annotated[str, StringConstraints(pattern=r"^[0-9]{12}$")]
    udrt_yn: Literal["0", "1"]
    buld_mnnm: BuildingNumber
    buld_slno: BuildingNumber


class AddressOut(BaseModel):
    address: str
    code: AddressCode


class AddressesOut(BaseModel):
    items: list[AddressOut]
    has_more: bool


class SavedPlaceIn(BaseModel):
    label: PlaceLabel
    address: Address
    code: AddressCode


class SavedPlacePatch(BaseModel):
    label: PlaceLabel | None = None
    address: Address | None = None
    code: AddressCode | None = None

    @model_validator(mode="after")
    def _complete(self) -> Self:
        if (self.address is None) != (self.code is None):
            raise ValueError("주소와 코드는 함께 보내야 해요.")
        if self.label is None and self.address is None:
            raise ValueError("고칠 내용이 없어요.")
        return self


class SavedPlaceOut(BaseModel):
    id: int
    label: str
    address: str
    location: Location


class SavedPlacesOut(BaseModel):
    items: list[SavedPlaceOut]
