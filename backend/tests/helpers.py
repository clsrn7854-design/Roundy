"""여러 테스트가 함께 쓰는 도구."""

import asyncio

import asyncpg


def dsn(url) -> str:
    return url.set(drivername="postgresql").render_as_string(hide_password=False)


async def run_sql(target: str, *statements: str) -> None:
    conn = await asyncpg.connect(target, timeout=3)
    try:
        for statement in statements:
            await conn.execute(statement)
    finally:
        await conn.close()


def fetch(target: str, query: str, *args) -> list[dict]:
    """동기 테스트에서 DB에 실제로 저장된 값을 확인한다."""

    async def run():
        conn = await asyncpg.connect(target, timeout=3)
        try:
            return [dict(row) for row in await conn.fetch(query, *args)]
        finally:
            await conn.close()

    return asyncio.run(run())


def signup(client, email="runner@example.com", password="password1", nickname="러너") -> dict:
    """가입하고 로그인 헤더를 돌려준다."""
    body = {"email": email, "password": password, "nickname": nickname}
    res = client.post("/auth/signup", json=body)
    assert res.status_code == 201, res.text
    return {"Authorization": f"Bearer {res.json()['access_token']}"}
