import os

# 앱을 불러오기 전에 넣는다. 실제 비밀 키를 테스트에 쓰지 않는다.
os.environ["JWT_SECRET_KEY"] = "test-secret-" + "x" * 64

import asyncio  # noqa: E402
import uuid  # noqa: E402
from pathlib import Path  # noqa: E402

import pytest  # noqa: E402
from alembic import command  # noqa: E402
from alembic.config import Config  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy.engine import make_url  # noqa: E402
from sqlalchemy.ext.asyncio import create_async_engine  # noqa: E402
from sqlalchemy.pool import NullPool  # noqa: E402

from app.core.config import get_settings  # noqa: E402
from app.db.connections import LimitedDb  # noqa: E402
from app.main import app  # noqa: E402
from tests.helpers import dsn, run_sql  # noqa: E402
from tests.road_map import DATA_DIR  # noqa: E402

BACKEND = Path(__file__).resolve().parents[1]


@pytest.fixture(scope="module")
def temp_db():
    """(alembic 설정, 접속 주소). 이름에 무작위 값을 넣어 개발 DB와 절대 겹치지 않게 한다."""
    main = make_url(get_settings().database_url)
    name = f"roundy_test_{uuid.uuid4().hex}"
    temp = main.set(database=name)
    try:
        asyncio.run(run_sql(dsn(main), f'CREATE DATABASE "{name}"'))
    except (OSError, TimeoutError):
        pytest.skip("PostgreSQL에 연결할 수 없음")
    try:
        asyncio.run(run_sql(dsn(temp), "CREATE EXTENSION postgis"))
        config = Config(BACKEND / "alembic.ini")
        config.attributes["database_url"] = temp.render_as_string(hide_password=False)
        command.upgrade(config, "head")
        yield config, dsn(temp)
    finally:
        asyncio.run(run_sql(dsn(main), f'DROP DATABASE "{name}" WITH (FORCE)'))


@pytest.fixture(scope="module")
def road_db(temp_db):
    """길 그래프 테이블까지 있는 임시 DB의 접속 주소. 길은 tests/road_map.py로 그려 넣는다."""
    tables = (DATA_DIR / "road_graph.sql").read_text("utf-8")
    asyncio.run(run_sql(temp_db[1], "CREATE EXTENSION pgrouting", tables))
    return temp_db[1]


class FakeRedis:
    """횟수 제한이 쓰는 명령만 흉내 낸다. 시간은 흐르지 않는다."""

    def __init__(self):
        self.counts = {}
        self.broken = False

    def pipeline(self, transaction):
        assert transaction, "세는 일과 만료 시간은 한 번에 처리해야 한다"
        return FakePipeline(self)


class FakePipeline:
    def __init__(self, redis):
        self.redis = redis
        self.results = []

    def set(self, key, value, nx, ex):
        if nx and key in self.redis.counts:
            self.results.append(None)
            return
        self.redis.counts[key] = {"count": value, "ttl": ex}
        self.results.append(True)

    def incr(self, key):
        self.redis.counts[key]["count"] += 1
        self.results.append(self.redis.counts[key]["count"])

    def ttl(self, key):
        self.results.append(self.redis.counts[key]["ttl"])

    async def execute(self):
        if self.redis.broken:
            raise ConnectionError("redis")
        return self.results


@pytest.fixture
def redis():
    return FakeRedis()


class FakeConnections:
    """PostgreSQL은 임시 DB, Redis는 가짜."""

    def __init__(self, target, redis):
        url = make_url(target).set(drivername="postgresql+asyncpg")
        # 테스트마다 이벤트 루프가 달라서 연결을 보관하지 않는다.
        self.postgres = create_async_engine(url, poolclass=NullPool)
        self.routing = LimitedDb(self.postgres)
        self.redis = redis


@pytest.fixture
def members(temp_db, redis):
    """회원 API를 임시 DB로 부르는 클라이언트."""
    with TestClient(app) as client:
        app.state.connections = FakeConnections(temp_db[1], redis)
        yield client
    asyncio.run(run_sql(temp_db[1], "TRUNCATE users, courses CASCADE"))
