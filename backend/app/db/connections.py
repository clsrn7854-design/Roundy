"""DB와 외부 API 연결 객체를 앱 수명 동안 하나씩만 만들어 재사용한다."""

import httpx
from redis.asyncio import Redis
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine, create_async_engine

from app.core.config import Settings


class Connections:
    def __init__(self, settings: Settings):
        self.postgres: AsyncEngine = create_async_engine(
            settings.database_url,
            pool_pre_ping=True,
            # 오류 글에 넣은 값이 찍히지 않게 한다. PostgreSQL이 덧붙이는 행 내용은
            # app/core/errors.py의 database_error가 막는다.
            hide_parameters=True,
        )
        # Redis는 캐시일 뿐이라 응답이 없으면 오래 기다리지 않고 외부 API로 넘어간다.
        self.redis: Redis = Redis.from_url(
            settings.redis_url, socket_connect_timeout=0.5, socket_timeout=0.5
        )
        self.http = httpx.AsyncClient()

    async def close(self) -> None:
        await self.postgres.dispose()
        await self.redis.aclose()
        await self.http.aclose()

    async def check_postgres(self) -> None:
        async with self.postgres.connect() as conn:
            await conn.execute(text("SELECT 1"))

    async def check_redis(self) -> None:
        await self.redis.ping()
