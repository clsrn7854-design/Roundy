"""DB 연결 객체를 앱 수명 동안 하나씩만 만들어 재사용한다."""

from redis.asyncio import Redis
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine, create_async_engine

from app.core.config import Settings


class Connections:
    def __init__(self, settings: Settings):
        self.postgres: AsyncEngine = create_async_engine(settings.database_url, pool_pre_ping=True)
        self.redis: Redis = Redis.from_url(settings.redis_url)

    async def close(self) -> None:
        await self.postgres.dispose()
        await self.redis.aclose()

    async def check_postgres(self) -> None:
        async with self.postgres.connect() as conn:
            await conn.execute(text("SELECT 1"))

    async def check_redis(self) -> None:
        await self.redis.ping()
