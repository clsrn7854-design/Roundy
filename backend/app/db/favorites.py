"""favorites 테이블 SQL. 구조는 docs/specs/db-schema.md에 있다."""

from collections.abc import Sequence
from uuid import UUID

from sqlalchemy import RowMapping, text
from sqlalchemy.ext.asyncio import AsyncEngine

from app.db.courses import PATH, SUMMARY

FIND = f"""
    SELECT f.id AS favorite_id, f.name, f.created_at, {SUMMARY}, {PATH}
    FROM favorites f JOIN courses c ON c.id = f.course_id
"""


async def add(
    engine: AsyncEngine, region: str, user_id: int, course_id: UUID, name: str
) -> RowMapping | None:
    """저장한 즐겨찾기. 이미 저장한 코스면 None, 코스가 없으면 LookupError.

    동시에 저장해도 DB의 UNIQUE가 하나만 받는다. 그 사이 탈퇴한 회원이면 IntegrityError가 난다.
    """
    async with engine.begin() as conn:
        # 저장하는 동안 오래된 코스를 지우는 작업이 이 코스를 지우지 못하게 잡아 둔다.
        found = await conn.scalar(
            text("SELECT id FROM courses WHERE id = :id AND region = :region FOR KEY SHARE"),
            {"id": course_id, "region": region},
        )
        if found is None:
            raise LookupError(course_id)
        id = await conn.scalar(
            text(
                "INSERT INTO favorites (user_id, course_id, name)"
                " VALUES (:user_id, :course_id, :name)"
                " ON CONFLICT (user_id, course_id) DO NOTHING RETURNING id"
            ),
            {"user_id": user_id, "course_id": course_id, "name": name},
        )
        if id is None:
            return None
        return (await conn.execute(text(f"{FIND} WHERE f.id = :id"), {"id": id})).mappings().one()


async def list_all(engine: AsyncEngine, user_id: int) -> Sequence[RowMapping]:
    """최근에 저장한 순서."""
    query = f"{FIND} WHERE f.user_id = :user_id ORDER BY f.created_at DESC, f.id DESC"
    async with engine.connect() as conn:
        return (await conn.execute(text(query), {"user_id": user_id})).mappings().all()


async def remove(engine: AsyncEngine, user_id: int, id: int) -> bool:
    """지웠으면 True. 없거나 다른 회원의 것이면 지우지 않고 False."""
    async with engine.begin() as conn:
        result = await conn.execute(
            text("DELETE FROM favorites WHERE id = :id AND user_id = :user_id"),
            {"id": id, "user_id": user_id},
        )
    return result.rowcount == 1
