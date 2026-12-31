"""users 테이블 SQL. 구조는 docs/specs/db-schema.md에 있다."""

from dataclasses import dataclass

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine

COLUMNS = "id, email, nickname, password_hash, pref_distance_km, pref_flat, pace_sec_per_km"
PREFERENCE_COLUMNS = {
    "distance_km": "pref_distance_km",
    "flat": "pref_flat",
    "pace_sec_per_km": "pace_sec_per_km",
}


@dataclass(frozen=True)
class User:
    id: int
    email: str
    nickname: str
    password_hash: str
    pref_distance_km: float | None
    pref_flat: bool
    pace_sec_per_km: int


async def create_user(
    engine: AsyncEngine, email: str, password_hash: str, nickname: str
) -> int | None:
    """새 회원 번호. 이미 가입한 이메일이면 None. 동시에 가입해도 DB의 UNIQUE가 하나만 받는다."""
    async with engine.begin() as conn:
        return await conn.scalar(
            text(
                "INSERT INTO users (email, password_hash, nickname)"
                " VALUES (:email, :password_hash, :nickname)"
                " ON CONFLICT (email) DO NOTHING RETURNING id"
            ),
            {"email": email, "password_hash": password_hash, "nickname": nickname},
        )


async def _find(engine: AsyncEngine, condition: str, params: dict) -> User | None:
    async with engine.connect() as conn:
        result = await conn.execute(text(f"SELECT {COLUMNS} FROM users WHERE {condition}"), params)
        row = result.one_or_none()
    return row and User(*row)


async def find_by_email(engine: AsyncEngine, email: str) -> User | None:
    return await _find(engine, "email = :email", {"email": email})


async def find_by_id(engine: AsyncEngine, user_id: int) -> User | None:
    return await _find(engine, "id = :id", {"id": user_id})


async def update_preferences(engine: AsyncEngine, user_id: int, changes: dict) -> User | None:
    """바꾼 뒤의 회원. 그 사이 탈퇴했으면 None."""
    # 열 이름은 SQL에 그대로 들어가므로 아는 이름만 쓴다.
    assignments = [f"{PREFERENCE_COLUMNS[name]} = :{name}" for name in changes]
    if not assignments:
        return await find_by_id(engine, user_id)
    async with engine.begin() as conn:
        result = await conn.execute(
            text(
                f"UPDATE users SET {', '.join(assignments)} WHERE id = :user_id RETURNING {COLUMNS}"
            ),
            changes | {"user_id": user_id},
        )
        row = result.one_or_none()
    return row and User(*row)


async def delete_user(engine: AsyncEngine, user_id: int) -> None:
    """저장된 장소와 즐겨찾기는 DB가 함께 지운다(ON DELETE CASCADE)."""
    async with engine.begin() as conn:
        await conn.execute(text("DELETE FROM users WHERE id = :id"), {"id": user_id})
