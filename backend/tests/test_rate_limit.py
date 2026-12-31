"""docs/specs/members.md의 요청 횟수 제한. 이메일 로그인과 함께 쓰는 모습은 test_auth.py에 있다."""

import asyncio
import uuid

import pytest
from redis.asyncio import Redis
from redis.exceptions import ConnectionError as RedisConnectionError
from redis.exceptions import TimeoutError as RedisTimeoutError

from app.core.config import get_settings
from app.core.rate_limit import seconds_to_wait


async def test_11번째부터_기다리게_한다(redis):
    results = [await seconds_to_wait(redis, "auth", "1.1.1.1", limit=10) for _ in range(11)]

    assert results[:10] == [0] * 10
    assert 1 <= results[10] <= 60


async def test_IP와_이름이_다르면_따로_센다(redis):
    for _ in range(10):
        await seconds_to_wait(redis, "auth", "1.1.1.1", limit=10)

    assert await seconds_to_wait(redis, "auth", "2.2.2.2", limit=10) == 0
    assert await seconds_to_wait(redis, "course", "1.1.1.1", limit=10) == 0
    assert await seconds_to_wait(redis, "auth", "1.1.1.1", limit=10) > 0


async def test_Redis가_꺼져_있으면_통과시킨다(redis):
    redis.broken = True

    assert await seconds_to_wait(redis, "auth", "1.1.1.1", limit=0) == 0


async def test_실제_Redis에서_시간이_지나면_다시_센다():
    real = Redis.from_url(get_settings().redis_url, socket_connect_timeout=0.5)
    name = f"test-{uuid.uuid4().hex}"
    try:
        await real.ping()
    except (RedisConnectionError, RedisTimeoutError):
        pytest.skip("Redis에 연결할 수 없음")
    try:
        assert await seconds_to_wait(real, name, "1.1.1.1", limit=1, window_sec=1) == 0
        assert await seconds_to_wait(real, name, "1.1.1.1", limit=1, window_sec=1) == 1
        await asyncio.sleep(1.1)
        assert await seconds_to_wait(real, name, "1.1.1.1", limit=1, window_sec=1) == 0
    finally:
        await real.aclose()
