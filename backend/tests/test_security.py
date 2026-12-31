"""docs/specs/members.md의 비밀번호와 토큰 규칙."""

from datetime import UTC, datetime, timedelta

import jwt
import pytest

from app.core import security
from app.core.config import get_settings
from app.core.security import create_token, hash_password, read_token, verify_password


async def test_한글_64자는_마지막_글자만_달라도_실패한다():
    hashed = await hash_password("가" * 64)

    assert hashed.startswith("$argon2id$v=19$m=19456,t=2,p=1$")
    assert await verify_password("가" * 64, hashed)
    assert not await verify_password("가" * 63 + "나", hashed)


async def test_회원이_없어도_해시를_계산한다(monkeypatch):
    calls = []
    real = security._password_hash

    class Counting:
        def verify(self, password, password_hash):
            calls.append(password_hash)
            return real.verify(password, password_hash)

    monkeypatch.setattr(security, "_password_hash", Counting())

    assert await verify_password("password", None) is False
    assert len(calls) == 1


def test_토큰에는_번호와_시각만_담는다():
    claims = jwt.decode(create_token(7), options={"verify_signature": False})

    assert claims["sub"] == "7"
    assert claims["exp"] - claims["iat"] == 3600
    assert set(claims) == {"sub", "iat", "exp"}


def test_정상_토큰에서_회원_번호를_읽는다():
    assert read_token(create_token(7)) == 7


def signed(key=None, algorithm="HS256", **changes):
    claims = {"sub": "7", "exp": datetime.now(UTC) + timedelta(hours=1)} | changes
    claims = {name: value for name, value in claims.items() if value is not None}
    return jwt.encode(claims, key or get_settings().jwt_secret_key, algorithm)


def test_signed가_만든_기본_토큰은_정상이다():
    """아래 테스트가 엉뚱한 이유로 통과하지 않는지 확인한다."""
    assert read_token(signed()) == 7


@pytest.mark.parametrize(
    "make",
    [
        lambda: create_token(7, now=datetime.now(UTC) - timedelta(minutes=61)),
        lambda: signed(key="other-secret-" + "y" * 32),
        lambda: signed(algorithm="HS512"),
        lambda: jwt.encode({"sub": "7", "exp": 9999999999}, None, "none"),
        lambda: signed(exp=None),
        lambda: signed(sub=None),
        lambda: "abc",
    ],
    ids=["만료", "다른 키", "HS512", "none", "exp 없음", "sub 없음", "토큰이 아님"],
)
def test_믿을_수_없는_토큰은_None(make):
    assert read_token(make()) is None
