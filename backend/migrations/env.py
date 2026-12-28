"""Alembic이 실행하는 파일. asyncpg로 접속해 versions/의 변경을 순서대로 적용한다."""

import asyncio
from logging.config import fileConfig

from alembic import context
from sqlalchemy import pool
from sqlalchemy.ext.asyncio import create_async_engine

from app.core.config import get_settings

config = context.config
fileConfig(config.config_file_name, disable_existing_loggers=False)


def run(connection) -> None:
    context.configure(connection=connection)
    with context.begin_transaction():
        context.run_migrations()


async def main() -> None:
    # 테스트는 attributes로 임시 DB 주소를 넘긴다.
    url = config.attributes.get("database_url") or get_settings().database_url
    engine = create_async_engine(url, poolclass=pool.NullPool)
    async with engine.connect() as connection:
        await connection.run_sync(run)
    await engine.dispose()


asyncio.run(main())
