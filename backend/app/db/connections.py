"""DB와 외부 API 연결 객체를 앱 수명 동안 하나씩만 만들어 재사용한다."""

import asyncio
from collections.abc import AsyncIterator, Sequence
from contextlib import asynccontextmanager

import httpx
from redis.asyncio import Redis
from sqlalchemy import RowMapping, text
from sqlalchemy.ext.asyncio import AsyncConnection, AsyncEngine, create_async_engine

from app.core.config import Settings
from app.services.llm import LlmClient

# 코스 하나를 만들 때 길 탐색을 여러 번 한다. 요청이 몰려도 로그인 같은 다른 일이 쓸 연결을 남긴다.
ROUTING_CONNECTIONS = 4


class LimitedDb:
    """연결을 정해진 개수까지만 쓰고, 넘으면 차례를 기다리는 PostgreSQL."""

    def __init__(self, engine: AsyncEngine, limit: int = ROUTING_CONNECTIONS):
        self.engine = engine
        self.slots = asyncio.Semaphore(limit)

    @asynccontextmanager
    async def begin(self) -> AsyncIterator[AsyncConnection]:
        async with self.slots, self.engine.begin() as conn:
            yield conn

    async def fetch(self, query: str, **params) -> Sequence[RowMapping]:
        async with self.begin() as conn:
            return (await conn.execute(text(query), params)).mappings().all()


class Connections:
    def __init__(self, settings: Settings):
        self.postgres: AsyncEngine = create_async_engine(
            settings.database_url,
            pool_pre_ping=True,
            # 오류 글에 넣은 값이 찍히지 않게 한다. PostgreSQL이 덧붙이는 행 내용은
            # app/core/errors.py의 database_error가 막는다.
            hide_parameters=True,
        )
        self.routing = LimitedDb(self.postgres)
        # Redis는 캐시일 뿐이라 응답이 없으면 오래 기다리지 않고 외부 API로 넘어간다.
        self.redis: Redis = Redis.from_url(
            settings.redis_url, socket_connect_timeout=0.5, socket_timeout=0.5
        )
        self.http = httpx.AsyncClient()
        self.llm = LlmClient(settings.llm_model, settings.anthropic_api_key)

    async def close(self) -> None:
        await self.postgres.dispose()
        await self.redis.aclose()
        await self.http.aclose()

    async def check_postgres(self) -> None:
        async with self.postgres.connect() as conn:
            await conn.execute(text("SELECT 1"))

    async def check_redis(self) -> None:
        await self.redis.ping()
