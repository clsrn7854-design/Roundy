"""서비스 지역 안의 무작위 출발지에서 코스 생성의 성공률과 시간을 잰다. DB에 저장하지 않는다.

실행: docker compose exec backend python /data/measure_courses.py            3, 5, 10km × 40곳
      docker compose exec backend python /data/measure_courses.py 5 20       5km × 20곳
요청을 하나씩 실행하고, 늘 같은 출발지를 쓰므로 고치기 전후를 비교할 수 있다.
"""

import asyncio
import random
import sys
import time
from collections import Counter
from statistics import mean, median

sys.path.append("/app")

from sqlalchemy.ext.asyncio import create_async_engine  # noqa: E402

from app.core.config import get_settings  # noqa: E402
from app.db.connections import LimitedDb  # noqa: E402
from app.services.course_search import find_candidates  # noqa: E402
from app.services.courses import Conditions, choose  # noqa: E402
from app.services.region import service_region  # noqa: E402


def pick_starts(count: int) -> list[tuple[float, float]]:
    region, rng, starts = service_region(), random.Random(11), []
    west, south, east, north = region.bbox
    while len(starts) < count:
        spot = rng.uniform(south, north), rng.uniform(west, east)
        if region.contains(*spot):
            starts.append(spot)
    return starts


async def measure(db: LimitedDb, km: float, starts: list[tuple[float, float]]) -> None:
    key = get_settings().service_region
    wants = {
        "조건 없음": Conditions(km, False, False),
        "평지": Conditions(km, True, False),
        "화장실": Conditions(km, False, True),
        "둘 다": Conditions(km, True, True),
    }
    seconds, picked, success = [], [], Counter()
    for lat, lng in starts:
        started = time.perf_counter()
        found = await find_candidates(db, key, lat, lng, km)
        picked.append(choose(found))
        seconds.append(time.perf_counter() - started)
        success.update(name for name, want in wants.items() if any(map(want.allow, found)))

    courses = [course for group in picked for course in group]
    rates = ", ".join(f"{name} {success[name] / len(starts):.0%}" for name in wants)
    print(
        f"{km:g}km × {len(starts)}곳: 1개 이상 {rates} | 3개 모두"
        f" {mean(len(group) == 3 for group in picked):.0%} |"
        f" 시간 중앙 {median(seconds):.2f}초, 최대 {max(seconds):.2f}초"
    )
    if courses:
        kinds = Counter(f"{c.kind} {c.laps}" for c in courses)
        print(
            f"   보행 확인 필요 {mean(c.unverified_ratio for c in courses):.0%},"
            f" 1순위 입구까지 중앙 {median(g[0].access_m for g in picked if g):.0f}m,"
            f" 점수 평균 1순위 {mean(g[0].score for g in picked if g):.1f},"
            f" 전체 {mean(c.score for c in courses):.1f}\n"
            f"   종류 {dict(kinds.most_common())}\n"
            f"   장소 {dict(Counter(c.place for c in courses).most_common(15))}"
        )


async def main(args: list[str]) -> None:
    distances = [float(args[0])] if args else [3, 5, 10]
    starts = pick_starts(int(args[1]) if len(args) > 1 else 40)
    engine = create_async_engine(get_settings().database_url, pool_pre_ping=True)
    for km in distances:
        await measure(LimitedDb(engine), km, starts)
    await engine.dispose()


if __name__ == "__main__":
    asyncio.run(main(sys.argv[1:]))
