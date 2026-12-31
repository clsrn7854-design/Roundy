"""비밀번호 해시와 로그인 토큰. 규칙은 docs/specs/members.md에 있다."""

import asyncio
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta

import jwt
from pwdlib import PasswordHash
from pwdlib.hashers.argon2 import Argon2Hasher

from app.core.config import get_settings

ALGORITHM = "HS256"

# 한 번에 메모리 19MiB를 쓴다. 기본값(64MiB)은 작은 배포 서버에서 부담이 된다.
_password_hash = PasswordHash((Argon2Hasher(memory_cost=19456, time_cost=2, parallelism=1),))
# 없는 이메일로 로그인할 때 대신 비교할 해시
_DUMMY_HASH = _password_hash.hash("no-such-user")
# 해시를 계산하는 동안 다른 요청이 멈추지 않게 따로 돌리고, 동시에 2개까지만 한다.
_executor = ThreadPoolExecutor(max_workers=2, thread_name_prefix="password")


async def hash_password(password: str) -> str:
    loop = asyncio.get_running_loop()
    return await loop.run_in_executor(_executor, _password_hash.hash, password)


async def verify_password(password: str, password_hash: str | None) -> bool:
    """회원이 없으면(None) 가짜 해시와 비교한다. 응답 시간으로 가입 여부를 알 수 없게 한다."""
    loop = asyncio.get_running_loop()
    matched = await loop.run_in_executor(
        _executor, _password_hash.verify, password, password_hash or _DUMMY_HASH
    )
    return matched and password_hash is not None


def create_token(user_id: int, now: datetime | None = None) -> str:
    settings = get_settings()
    issued_at = now or datetime.now(UTC)
    claims = {
        "sub": str(user_id),
        "iat": issued_at,
        "exp": issued_at + timedelta(minutes=settings.jwt_expire_minutes),
    }
    return jwt.encode(claims, settings.jwt_secret_key, ALGORITHM)


def read_token(token: str) -> int | None:
    """토큰의 회원 번호. 만료됐거나 우리가 만든 토큰이 아니면 None."""
    try:
        claims = jwt.decode(
            token,
            get_settings().jwt_secret_key,
            # 토큰에 적힌 알고리즘을 믿지 않고 하나만 받는다.
            algorithms=[ALGORITHM],
            options={"require": ["exp", "sub"]},
        )
    except jwt.InvalidTokenError:
        return None
    return int(claims["sub"])
