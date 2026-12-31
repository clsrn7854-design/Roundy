"""IP마다 요청 횟수를 센다. 규칙은 docs/specs/members.md에 있다."""

import logging

from redis.asyncio import Redis

logger = logging.getLogger(__name__)


async def seconds_to_wait(
    redis: Redis, name: str, ip: str, limit: int, window_sec: int = 60
) -> int:
    """이번 요청을 세고, 횟수를 넘었으면 기다릴 초를 돌려준다. 0이면 통과."""
    key = f"rate:{name}:{ip}"
    # 세 명령을 한 번에 처리한다. 세고 나서 만료 시간을 따로 정하면, 그 사이에 끊겼을 때
    # 만료 없는 키가 남아 그 IP가 계속 막힌다.
    pipe = redis.pipeline(transaction=True)
    pipe.set(key, 0, ex=window_sec, nx=True)
    pipe.incr(key)
    pipe.ttl(key)
    try:
        _, count, ttl = await pipe.execute()
    except Exception as e:
        # Redis 때문에 로그인이 막히지 않게 제한 없이 통과시킨다.
        logger.warning("요청 횟수를 세지 못함: %s", type(e).__name__)
        return 0
    return max(ttl, 1) if count > limit else 0
