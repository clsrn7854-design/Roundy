"""1주차 시제품: 강변이나 공원 안에서만 도는 러닝 코스를 pgRouting으로 만들고 시간을 잰다.

1) 출발지에서 걸어갈 수 있는 강변·공원의 입구를 찾는다 (가는 길은 코스 거리에 넣지 않는다)
2) 입구마다 강변·공원 산책로만 남긴 그래프에서 왕복, 순환, 여러 바퀴 코스를 만든다
3) 장소가 겹치지 않게 점수 순서로 최대 3개를 추천한다

실행: docker compose exec backend python /data/prototype_loop.py            석촌호수 5km
      docker compose exec backend python /data/prototype_loop.py 37.52 127.12 7
      docker compose exec backend python /data/prototype_loop.py measure    여러 출발지로 측정
실험 코드다. 5주차에 backend/app으로 옮길 때 명세와 테스트를 먼저 쓴다.
"""

import asyncio
import csv
import json
import math
import os
import random
import sys
import time
from collections import Counter, defaultdict

import asyncpg
import numpy as np
from regions import PROCESSED_DIR, load_region

REGION = "songpa"
TOLERANCE = 0.10  # 목표 거리 ±10%
MIN_GREEN = 0.90  # 코스의 90% 이상이 강변·공원 산책로 (나머지는 산책로를 잇는 짧은 길)
MAX_ACCESS_M = 2000  # 강변·공원 입구까지 걸어갈 수 있다고 보는 거리
MAX_SHARED = 0.50  # 코스 간 중복률 기준
MAX_LAPS = 4  # 짧은 호수나 공원은 여러 바퀴 돈다
LAP_PENALTY = 8  # 한 바퀴 늘 때마다 빼는 점수
MAX_ENTRIES = 6  # 요청마다 살펴볼 입구 수
ENTRY_GAP_M = 800
NEAR_M = 40  # 이 거리 안이면 같은 길로 본다. 20m로는 넓은 도로의 건너편 인도를 놓쳤다
USED_PENALTY = 3  # 순환 코스에서 이미 지난 길의 비용 배수
M_PER_DEG = 111_320

# 뛰기 좋은 길: 강변 산책로와 1만㎡ 이상 공원의 산책로. 공원 안 차도는 넣지 않는다.
# cycleway_unverified(보행 표시가 없는 자전거도로)는 쓰되, 비율을 코스에 함께 보여준다.
TRAIL = "e.type IN ('footway','path','pedestrian','cycleway','cycleway_unverified','track')"
GREEN = f"({TRAIL} AND (e.in_park OR e.riverside))"
# 강변·공원 안 그래프: 뛰기 좋은 길에, 끊긴 산책로를 잇는 짧은 길만 더한다.
INSIDE = f"({GREEN} OR ({TRAIL} AND e.length_m <= 150) OR e.length_m <= 40) AND e.type <> 'steps'"
INSIDE_COST = (
    f"e.length_m * CASE WHEN NOT {GREEN} THEN 4"
    " WHEN e.type = 'cycleway_unverified' THEN 1.2 ELSE 1 END"
)
# 집에서 입구까지는 가까운 길로 간다. 계단만 조금 피한다.
ACCESS_COST = "e.length_m * CASE WHEN e.type = 'steps' THEN 2 ELSE 1 END"


def offset(lat: float, lng: float, bearing: float, meters: float) -> tuple[float, float]:
    rad = math.radians(bearing)
    dlat = meters * math.cos(rad) / M_PER_DEG
    return lat + dlat, lng + meters * math.sin(rad) / M_PER_DEG / math.cos(math.radians(lat))


def box_around(spot, meters: float) -> str:
    south, west = offset(*offset(spot["lat"], spot["lng"], 180, meters), 270, meters)
    north, east = offset(*offset(spot["lat"], spot["lng"], 0, meters), 90, meters)
    return f"ST_MakeEnvelope({west}, {south}, {east}, {north}, 4326)"


def straight(a, b) -> float:
    return math.hypot(
        (a["lat"] - b["lat"]) * M_PER_DEG,
        (a["lng"] - b["lng"]) * M_PER_DEG * math.cos(math.radians(a["lat"])),
    )


def spread_out(spots: list[dict], limit: int, gap: float) -> list[dict]:
    """앞에서부터(좋은 순서) 고르되, 이미 고른 지점과 가까우면 건너뛴다."""
    chosen = []
    for s in spots:
        if all(straight(s, c) >= gap for c in chosen):
            chosen.append(s)
            if len(chosen) == limit:
                break
    return chosen


# ---------------------------------------------------------------- 그래프 탐색 (pgRouting)


def edges_sql(cost: str, box: str, where: str = "true") -> str:
    return (
        f"SELECT e.id, e.source, e.target, {cost} AS cost FROM road_edges e"
        f" WHERE e.region = '{REGION}' AND e.geometry && {box} AND {where}"
    )


async def nearest_node(conn, lat: float, lng: float):
    return await conn.fetchrow(
        "SELECT id, ST_Y(location) lat, ST_X(location) lng"
        " FROM road_nodes n WHERE region = $3 AND component_id = 0 AND EXISTS (SELECT 1"
        " FROM road_edges e WHERE n.id IN (e.source, e.target) AND e.type <> 'cycleway_unverified')"
        " ORDER BY location <-> ST_Point($2, $1, 4326) LIMIT 1",
        lat, lng, REGION,
    )  # fmt: skip


async def reach(conn, start, sql: str, limit: float) -> dict[int, dict]:
    """출발 지점에서 갈 수 있는 모든 지점과 거기까지의 실제 거리.

    pgr_drivingDistance를 한 번 부르면 모든 지점까지의 가장 좋은 길이 한꺼번에 나온다.
    """
    rows = await conn.fetch(
        f"""
        SELECT r.node, r.pred, r.edge, coalesce(e.length_m, 0) AS length_m,
               coalesce({GREEN}, false) AS green,
               ST_Y(n.location) AS lat, ST_X(n.location) AS lng
        FROM pgr_drivingDistance($1, $2::bigint, $3::float8, directed => false) r
        JOIN road_nodes n ON n.id = r.node LEFT JOIN road_edges e ON e.id = r.edge
        ORDER BY r.depth
        """,
        sql, start["id"], limit,
    )  # fmt: skip
    spots = {}
    for r in rows:  # 앞 지점(pred)까지의 거리에 마지막 길의 길이를 더해 나간다
        far = spots[r["pred"]]["far"] + r["length_m"] if r["pred"] in spots else 0.0
        spots[r["node"]] = {"id": r["node"], "far": far} | {
            k: r[k] for k in ("lat", "lng", "green", "pred", "edge")
        }
    return spots


Step = tuple[int, int]  # (떠나는 지점, 지나는 길)


def known_path(tree: dict[int, dict], node: int) -> list[Step]:
    """입구 → 지점. reach가 이미 찾은 길을 거꾸로 따라가면 되므로 다시 탐색하지 않는다."""
    steps = []
    while tree[node]["edge"] > 0:
        steps.append((tree[node]["pred"], tree[node]["edge"]))
        node = tree[node]["pred"]
    return steps[::-1]


def reverse(steps: list[Step], last_node: int) -> list[Step]:
    """같은 길을 반대로 지나는 순서."""
    nodes = [node for node, _ in steps[1:]] + [last_node]
    return [(node, edge) for node, (_, edge) in zip(nodes[::-1], steps[::-1], strict=True)]


async def find_path(conn, a: dict, b: dict, used: list[Step]) -> list[Step]:
    """두 경유지를 잇는 길. 이미 지난 길은 피하고, 두 지점 주변만 살펴본다."""
    middle = {"lat": (a["lat"] + b["lat"]) / 2, "lng": (a["lng"] + b["lng"]) / 2}
    box = box_around(middle, max(600, straight(a, b)))
    cost = INSIDE_COST
    if used:
        ids = ",".join(str(edge) for _, edge in used)
        cost += f" * CASE WHEN e.id IN ({ids}) THEN {USED_PENALTY} ELSE 1 END"
    rows = await conn.fetch(
        "SELECT node, edge FROM pgr_dijkstra($1, $2::bigint, $3::bigint, directed => false)"
        " WHERE edge > 0 ORDER BY seq",
        edges_sql(cost, box, INSIDE), a["id"], b["id"],
    )  # fmt: skip
    return [(r["node"], r["edge"]) for r in rows]


async def read_steps(conn, steps: list[Step]) -> list[dict]:
    """지나는 길의 길이, 종류, 모양, 고도를 읽는다."""
    rows = await conn.fetch(
        f"""
        SELECT e.id, e.source, e.length_m, e.type, {GREEN} AS green,
               ST_AsGeoJSON(e.geometry) AS line,
               s.elevation_m AS h_source, t.elevation_m AS h_target
        FROM road_edges e JOIN road_nodes s ON s.id = e.source JOIN road_nodes t ON t.id = e.target
        WHERE e.id = ANY($1)
        """,
        list({edge for _, edge in steps}),
    )
    info = {r["id"]: dict(r) for r in rows}
    return [info[edge] | {"node": node} for node, edge in steps]


async def find_entries(conn, start, target_m: float) -> list[dict]:
    """걸어갈 수 있는 강변·공원 입구를 가까운 순서로 고른다. 너무 짧은 산책로는 뺀다."""
    box = box_around(start, MAX_ACCESS_M + target_m / 2)
    rows = await conn.fetch(
        f"SELECT source, target, length_m, {GREEN} AS green FROM road_edges e"
        f" WHERE region = $1 AND geometry && {box} AND {INSIDE}",
        REGION,
    )
    # 이어진 산책로끼리 묶고(union-find), 묶음마다 뛰기 좋은 길의 총 길이를 잰다.
    parent: dict[int, int] = {}

    def root(x: int) -> int:
        parent.setdefault(x, x)
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    for r in rows:
        parent[root(r["source"])] = root(r["target"])
    length: dict[int, float] = defaultdict(float)
    on_green = set()
    for r in rows:
        if r["green"]:
            length[root(r["source"])] += r["length_m"]
            on_green |= {r["source"], r["target"]}

    near = box_around(start, MAX_ACCESS_M)
    sure = "e.type <> 'cycleway_unverified'"
    walk = await reach(conn, start, edges_sql(ACCESS_COST, near, sure), MAX_ACCESS_M)
    entries: list[dict] = []
    for spot in sorted(walk.values(), key=lambda s: s["far"]):
        if spot["id"] not in on_green or length[root(spot["id"])] < target_m / MAX_LAPS:
            continue
        spot = spot | {"group": root(spot["id"])}
        # 같은 산책로에서는 입구를 떨어뜨려 고른다. 다른 산책로면 가까워도 따로 본다.
        if all(e["group"] != spot["group"] or straight(e, spot) >= ENTRY_GAP_M for e in entries):
            entries.append(spot)
            if len(entries) == MAX_ENTRIES:
                break
    return entries


# ---------------------------------------------------------------- 코스 만들기


def plan(spots: list[dict], target_m: float) -> list[tuple[int, list[dict]]]:
    """(바퀴 수, 경유지) 후보. 경유지가 하나면 왕복, 둘이면 순환이다."""
    gap = min(500, max(120, target_m * 0.06))
    half = target_m / 2
    turns = sorted(
        (s for s in spots if abs(s["far"] - half) <= half * TOLERANCE),
        key=lambda s: abs(s["far"] - half),
    )
    plans = [(1, [s]) for s in spread_out(turns, 3, gap * 2)]
    for laps in range(1, MAX_LAPS + 1):
        lap_m = target_m / laps
        near = [s for s in spots if lap_m * 0.15 <= s["far"] <= lap_m * 0.5]
        near = spread_out(near, 30, min(gap, lap_m * 0.08))
        pairs = []
        for i, a in enumerate(near):
            for b in near[i + 1 :]:
                between = straight(a, b) * 1.2
                off = abs(a["far"] + between + b["far"] - lap_m) / lap_m
                if off <= 0.15 and between >= lap_m * 0.15:
                    pairs.append((off, a, b))
        pairs.sort(key=lambda p: p[0])
        plans += [(laps, [a, b]) for _, a, b in pairs[:: max(1, len(pairs) // 3)][:3]]
    return plans


def nudge(spots: list[dict], spot: dict, scale: float) -> dict:
    """같은 쪽에 있으면서 거리만 scale배인 지점. 코스 거리가 안 맞을 때 옮긴다."""
    want = spot["far"] * scale
    fits = [s for s in spots if abs(s["far"] - want) <= want * 0.05]
    return min(fits, key=lambda s: straight(s, spot), default=spot)


def trim_spurs(steps: list[Step]) -> list[Step]:
    """막다른 길에 들어갔다 그대로 되돌아 나온 부분을 지운다."""
    kept: list[Step] = []
    for step in steps:
        if kept and kept[-1][1] == step[1]:
            kept.pop()
        else:
            kept.append(step)
    return kept


async def build(pool, entry: dict, tree: dict, target_m: float, laps: int, via) -> dict:
    spots = [s for s in tree.values() if s["green"]]
    best = {"kind": "왕복" if len(via) == 1 else "순환", "reason": "길 없음"}
    async with pool.acquire() as conn:
        for _ in range(3):
            steps = known_path(tree, via[0]["id"])
            if len(via) == 1:
                steps += reverse(steps, via[0]["id"])
            else:
                back = reverse(known_path(tree, via[1]["id"]), via[1]["id"])
                between = await find_path(conn, via[0], via[1], steps + back)
                if not between:
                    return best
                steps = trim_spurs(steps + between + back)
            if not steps:
                return best
            path = await read_steps(conn, steps)
            best |= summarize(path * laps, target_m, entry)
            if best["error"] <= TOLERANCE:
                break
            via = [nudge(spots, s, target_m / best["distance_m"]) for s in via]
    if len(via) == 2:
        best["kind"] = f"{laps}바퀴" if laps > 1 else "순환"
        ids = Counter(s["id"] for s in path)
        twice = sum(s["length_m"] for s in path if ids[s["id"]] > 1)
        if twice > 0.5 * sum(s["length_m"] for s in path):
            best["kind"] = "왕복"
            if laps > 1:  # 짧은 구간을 여러 번 오가는 코스는 추천하지 않는다
                return best | {"reason": "반복 왕복"}
    best["reason"] = ""
    if best["error"] > TOLERANCE:
        best["reason"] = "거리 오차"
    elif best["green"] < MIN_GREEN:
        best["reason"] = "도심 섞임"
    best["score"] = round(best["score"] - LAP_PENALTY * (laps - 1), 1)
    return best | {"laps": laps, "entry": entry, "access_m": round(entry["far"])}


# ---------------------------------------------------------------- 코스 평가


def resample(points: np.ndarray, heights: np.ndarray, step: float):
    """경로를 일정한 간격의 점으로 바꾼다. 단위는 미터."""
    d = np.r_[0, np.cumsum(np.hypot(*np.diff(points, axis=0).T))]
    x = np.arange(0, d[-1], step)
    return np.c_[np.interp(x, d, points[:, 0]), np.interp(x, d, points[:, 1])], np.interp(
        x, d[~np.isnan(heights)], heights[~np.isnan(heights)]
    )


def climb(heights: np.ndarray) -> float:
    """누적 상승. 30m 간격 7개(약 200m)의 중앙값을 쓰고 2m 미만 변화는 무시한다."""
    padded = np.pad(heights, 3, "edge")
    smooth = [float(np.median(padded[i : i + 7])) for i in range(len(heights))]
    total, base = 0.0, smooth[0]
    for h in smooth:
        if abs(h - base) >= 2:
            total += max(h - base, 0)
            base = h
    return total


def summarize(path: list, target_m: float, entry: dict) -> dict:
    line, heights = [], []
    for step in path:
        forward = step["node"] == step["source"]
        pts = json.loads(step["line"])["coordinates"]
        ends = (step["h_source"], step["h_target"])
        hs = [ends[0]] + [np.nan] * (len(pts) - 2) + [ends[1]]
        line += pts if forward else pts[::-1]
        heights += hs if forward else hs[::-1]
    # 지역 전체에서 같은 기준으로 미터 좌표를 만들어야 다른 입구의 코스와 비교할 수 있다.
    meters = np.array(line) * [M_PER_DEG * math.cos(math.radians(37.5)), M_PER_DEG]
    heights = np.array(heights, float)
    length = sum(s["length_m"] for s in path)
    km = length / 1000

    # 40m 간격으로 봤을 때 45도 넘게 꺾는 횟수
    way = np.diff(resample(meters, heights, 40)[0], axis=0)
    turn = np.degrees(np.diff(np.arctan2(way[:, 1], way[:, 0])))
    turns = int((np.abs((turn + 180) % 360 - 180) > 45).sum()) / km
    gain = climb(resample(meters, heights, 30)[1])
    error = abs(length - target_m) / target_m
    # 화장실(0.15)은 데이터를 받은 뒤 더한다.
    score = (
        max(0, 100 - entry["far"] / MAX_ACCESS_M * 100) * 0.30
        + max(0, 100 - turns * 15) * 0.25
        + max(0, 100 - gain / km * 5) * 0.15
        + max(0, 1 - error / TOLERANCE) * 100 * 0.15
    ) / 0.85
    return {
        "distance_m": round(length), "error": error, "score": round(score, 1),
        "green": sum(s["length_m"] for s in path if s["green"]) / length,
        "turns_per_km": round(turns, 1), "gain_m": round(gain, 1),
        "unverified": sum(s["length_m"] for s in path
                          if s["type"] == "cycleway_unverified") / length,
        "line": line, "samples": resample(meters, heights, 20)[0],
    }  # fmt: skip


def shared(a: dict, b: dict) -> float:
    dist = np.hypot(*(a["samples"][:, None] - b["samples"][None, :]).transpose(2, 0, 1))
    near = dist < NEAR_M
    return float(max(near.any(axis=1).mean(), near.any(axis=0).mean()))


def choose(tried: list[dict]) -> list[dict]:
    """점수 순서로 고르되, 먼저 장소가 다른 코스를 채우고 모자라면 같은 장소도 넣는다."""
    ranked = sorted((c for c in tried if not c["reason"]), key=lambda c: -c["score"])
    chosen: list[dict] = []
    for allow_same_place in (False, True):
        for course in ranked:
            if len(chosen) == 3:
                break
            if not allow_same_place and any(c["place"] == course["place"] for c in chosen):
                continue
            if all(c is not course and shared(course, c) <= MAX_SHARED for c in chosen):
                chosen.append(course)
    return sorted(chosen, key=lambda c: -c["score"])


# ---------------------------------------------------------------- 장소 이름


def load_water() -> dict[str, np.ndarray]:
    """강·호수 이름별 물가 점들(미터 좌표, 약 40m 간격)."""
    points = defaultdict(list)
    with (PROCESSED_DIR / f"{REGION}_water.csv").open(encoding="utf-8", newline="") as f:
        for row in csv.DictReader(f):
            if not row["name"]:
                continue
            line = np.array(
                [[float(v) for v in p.split()] for p in row["wkt"][11:-1].split(",")]
            ) * [M_PER_DEG * math.cos(math.radians(37.5)), M_PER_DEG]
            points[row["name"]].append(resample(line, np.zeros(len(line)), 40)[0])
    return {name: np.vstack(parts) for name, parts in points.items()}


async def name_place(conn, course: dict, water: dict[str, np.ndarray]) -> str:
    """코스의 절반 이상이 붙어 있는 강·호수 이름. 없으면 코스가 가장 많이 지나는 공원 이름."""
    samples = course["samples"][::5]
    share = {
        name: float(
            (np.hypot(*(samples[:, None] - pts[None, :]).transpose(2, 0, 1)) < 80)
            .any(axis=1)
            .mean()
        )
        for name, pts in water.items()
    }
    name = max(share, key=share.get)
    if share[name] >= 0.5:
        return name
    park = await conn.fetchval(
        "SELECT name FROM parks, ST_SetSRID(ST_GeomFromGeoJSON($1), 4326) AS g"
        " WHERE region = $2 AND name IS NOT NULL AND boundary && g AND area_m2 >= 10000"
        " ORDER BY ST_NPoints(ST_Intersection(ST_Points(g), boundary)) DESC NULLS LAST LIMIT 1",
        json.dumps({"type": "LineString", "coordinates": course["line"]}), REGION,
    )  # fmt: skip
    return park or "이름 없는 산책로"


# ---------------------------------------------------------------- 추천과 측정


async def recommend(pool, water, lat: float, lng: float, km: float) -> dict:
    started = time.perf_counter()
    target_m = km * 1000
    start = await nearest_node(pool, lat, lng)
    entries = await find_entries(pool, start, target_m)
    marks = [time.perf_counter()]

    async def courses_from(entry: dict) -> list[dict]:
        sql = edges_sql(INSIDE_COST, box_around(entry, target_m / 2 + 300), INSIDE)
        tree = await reach(pool, entry, sql, target_m)
        spots = [s for s in tree.values() if s["green"]]
        return await asyncio.gather(
            *(build(pool, entry, tree, target_m, laps, via) for laps, via in plan(spots, target_m))
        )

    tried = [c for group in await asyncio.gather(*map(courses_from, entries)) for c in group]
    marks.append(time.perf_counter())
    good = [c for c in tried if not c["reason"]]
    for course in good:
        course["place"] = await name_place(pool, course, water)
    marks.append(time.perf_counter())
    courses = choose(tried)
    steps = np.diff([started, *marks, time.perf_counter()])
    return {"entries": entries, "courses": courses, "tried": tried, "steps": steps,
            "seconds": time.perf_counter() - started}  # fmt: skip


def show(result: dict) -> None:
    access = [round(e["far"]) for e in result["entries"]]
    why = dict(Counter(c["reason"] or "통과" for c in result["tried"]))
    print(
        f"{result['seconds']:.2f}초(입구·탐색·이름·고르기 {np.round(result['steps'], 2)}), "
        f"입구 {access}m, 후보 {why}"
    )
    for i, c in enumerate(result["courses"], 1):
        print(
            f"  {i}순위 {c['place']} {c['kind']} {c['distance_m'] / 1000:.2f}km "
            f"(집에서 {c['access_m']}m) 강변·공원 {c['green']:.0%}, "
            f"확인 필요 {c['unverified']:.0%}, 꺾기 {c['turns_per_km']}/km, "
            f"상승 {c['gain_m']}m, 점수 {c['score']}"
        )


async def measure(pool, water, per_distance: int) -> None:
    """송파구 일대의 임의 출발지에서 실제 요청처럼 하나씩 실행한다. 매번 같은 출발지를 쓴다."""
    rng = random.Random(7)
    rows = await pool.fetch(
        "SELECT ST_Y(location) lat, ST_X(location) lng FROM road_nodes n WHERE region = $1"
        " AND component_id = 0 AND location && ST_MakeEnvelope($2, $3, $4, $5, 4326) ORDER BY id",
        REGION, 127.080, 37.480, 127.145, 37.522,
    )  # fmt: skip
    starts = rng.sample(rows, per_distance)
    for km in (3, 5, 10):
        results = [await recommend(pool, water, r["lat"], r["lng"], km) for r in starts]
        sec = np.array([r["seconds"] for r in results])
        counts = [len(r["courses"]) for r in results]
        picked = [c for r in results for c in r["courses"]]
        firsts = [r["courses"][0] for r in results if r["courses"]]
        print(
            f"{km}km × {per_distance}곳: 1개 이상 {np.mean([c > 0 for c in counts]):.0%}, "
            f"3개 {np.mean([c == 3 for c in counts]):.0%} | 시간 중앙 {np.median(sec):.2f} "
            f"95% {np.percentile(sec, 95):.2f} 최대 {sec.max():.2f}초\n"
            f"   강변·공원 {np.mean([c['green'] for c in picked]):.0%}, "
            f"오차 {np.mean([c['error'] for c in picked]):.1%}, "
            f"꺾기 {np.mean([c['turns_per_km'] for c in picked]):.1f}/km, "
            f"확인 필요 {np.mean([c['unverified'] for c in picked]):.0%}, "
            f"집에서 1순위까지 중앙 {np.median([c['access_m'] for c in firsts]):.0f}m "
            f"최대 {max(c['access_m'] for c in firsts)}m\n"
            f"   종류 {dict(Counter(c['kind'] for c in picked).most_common())}\n"
            f"   1순위 장소 {dict(Counter(c['place'] for c in firsts).most_common(12))}"
        )
        for r, s in zip(results, starts, strict=True):
            if not r["courses"]:
                why = dict(Counter(c["reason"] for c in r["tried"]))
                print(f"   실패: {s['lat']:.4f},{s['lng']:.4f} 입구 {len(r['entries'])}곳 {why}")


async def main(args: list[str]) -> None:
    load_region(REGION)
    water = load_water()
    dsn = os.environ["DATABASE_URL"].replace("+asyncpg", "")
    async with asyncpg.create_pool(dsn, min_size=4, max_size=4) as pool:
        if args[:1] == ["measure"]:
            await measure(pool, water, int(args[1]) if len(args) > 1 else 15)
            return
        lat, lng, km = map(float, args) if len(args) == 3 else (37.5075, 127.0985, 5)
        result = await recommend(pool, water, lat, lng, km)
        show(result)
        hidden = ("line", "samples", "entry")
        features = [
            {
                "type": "Feature",
                "properties": {k: v for k, v in c.items() if k not in hidden}
                | {"home": [lng, lat]},
                "geometry": {"type": "LineString", "coordinates": c["line"]},
            }
            for c in result["courses"]
        ]
        (PROCESSED_DIR / "prototype_courses.geojson").write_text(
            json.dumps({"type": "FeatureCollection", "features": features}, ensure_ascii=False),
            "utf-8",
        )


if __name__ == "__main__":
    asyncio.run(main(sys.argv[1:]))
