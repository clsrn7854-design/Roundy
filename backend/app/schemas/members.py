"""회원 API의 요청과 응답 모양. 규칙은 docs/specs/members.md의 "입력"에 있다."""

import unicodedata
from typing import Annotated

from pydantic import AfterValidator, BaseModel, Field, StringConstraints


def readable(text: str) -> str:
    """닉네임과 즐겨찾기 이름이 함께 쓰는 검사."""
    categories = [unicodedata.category(char) for char in text]
    # 제어 문자와 줄바꿈. PostgreSQL은 \0을 저장하지 못해 500이 난다.
    if any(category in ("Cc", "Zl", "Zp") for category in categories):
        raise ValueError("줄바꿈 같은 제어 문자는 쓸 수 없어요.")
    # 보이지 않는 글자는 이모지를 잇는 데도 쓰여서, 보이는 글자가 하나라도 있으면 받는다.
    if not any(category[0] in "LNPS" for category in categories):
        raise ValueError("보이는 글자를 하나 이상 써 주세요.")
    return text


# 파이썬과 PostgreSQL의 소문자 규칙이 다른 글자가 있어서 ASCII만 받는다.
Email = Annotated[
    str,
    StringConstraints(
        strip_whitespace=True,
        to_lower=True,
        max_length=254,
        pattern=r"^[!-?A-~]+@[!-?A-~]+\.[!-?A-~]+$",
    ),
]
NewPassword = Annotated[str, StringConstraints(min_length=8, max_length=64)]
# 로그인할 때 짧은 비밀번호는 형식 오류가 아니라 틀린 비밀번호로 답한다.
Password = Annotated[str, StringConstraints(max_length=64)]
Nickname = Annotated[
    str,
    StringConstraints(strip_whitespace=True, min_length=1, max_length=20),
    AfterValidator(readable),
]


class SignupIn(BaseModel):
    email: Email
    password: NewPassword
    nickname: Nickname


class LoginIn(BaseModel):
    email: Email
    password: Password


class TokenOut(BaseModel):
    access_token: str
    token_type: str = "bearer"
    expires_in: int


def _one_decimal(value: float) -> float:
    if round(value, 1) != value:
        raise ValueError("소수 첫째 자리까지 쓸 수 있어요.")
    return value


DistanceKm = Annotated[float, Field(ge=2, le=10), AfterValidator(_one_decimal)]


class PreferencesIn(BaseModel):
    """보낸 항목만 바꾼다. 여기의 기본값은 쓰지 않고, 보냈는지만 확인한다."""

    distance_km: DistanceKm | None = None
    flat: bool = False
    pace_sec_per_km: Annotated[int, Field(ge=180, le=900)] = 390


class PreferencesOut(BaseModel):
    distance_km: float | None
    flat: bool
    pace_sec_per_km: int


class MeOut(BaseModel):
    id: int
    email: str
    nickname: str
    preferences: PreferencesOut


class WithdrawIn(BaseModel):
    password: Password
