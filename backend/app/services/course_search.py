"""강변·공원 안에서 도는 코스 후보를 pgRouting으로 찾는다. 규칙은 docs/specs/courses.md에 있다.

1) 출발지에서 걸어갈 수 있는 강변·공원의 입구를 찾는다.
2) 입구마다 산책로만 남긴 그래프에서 왕복, 순환, 여러 바퀴 후보를 만든다.
3) 필수 조건을 통과한 후보만 고도, 화장실, 점수를 계산한다.
"""

import asyncio
import json
import math
from collections import Counter, defaultdict
from collections.abc import Coroutine, Iterable, Sequence
from dataclasses import dataclass
from itertools import pairwise

from sqlalchemy import RowMapping

from app.db.connections import LimitedDb
from app.services.course_math import (
    M_PER_DEGREE,
    MAX_ACCESS_M,
    TOLERANCE,
    Point,
    Step,
    climb,
    count_turns,
    course_score,
    heights_along,
    is_flat,
    near_points,
    resample,
    reverse,
    route_hash,
    to_meters,
    trim_spurs,
)

MIN_GREEN = 0.90  # 코스의 90% 이상이 강변·공원 산책로. 나머지는 산책로를 잇는 짧은 길이다
MAX_LAPS = 4
MAX_ENTRIES = 6
ENTRY_GAP_M = 800
MAX_BUILDS = 3  # 처음 한 번과 거리 보정 두 번
USED_PENALTY = 3  # 순환 코스에서 이미 지난 길의 비용 배수
TOILET_M = 100
UNVERIFIED = "cycleway_unverified"  # 보행 가능 표시가 없는 자전거도로
UNNAMED = "이름 없는 산책로"

# 뛰기 좋은 길: 강변 산책로와 1만㎡ 이상 공원의 산책로. 공원 안 차도는 넣지 않는다.
TRAIL = f"e.type IN ('footway', 'path', 'pedestrian', 'cycleway', '{UNVERIFIED}', 'track')"
GREEN = f"({TRAIL} AND (e.in_park OR e.riverside))"
# 강변·공원 안 그래프: 뛰기 좋은 길에, 끊긴 산책로를 잇는 짧은 길만 더한다.
INSIDE = f"({GREEN} OR ({TRAIL} AND e.length_m <= 150) OR e.length_m <= 40) AND e.type <> 'steps'"
INSIDE_COST = (
    f"e.length_m * CASE WHEN NOT {GREEN} THEN 4 WHEN e.type = '{UNVERIFIED}' THEN 1.2 ELSE 1 END"
)
# 출발지에서 입구까지는 가까운 길로 간다. 계단만 조금 피한다.
ACCESS = f"e.type <> '{UNVERIFIED}'"
ACCESS_COST = "e.length_m * CASE WHEN e.type = 'steps' THEN 2 ELSE 1 END"


@dataclass(frozen=True, slots=True)
class Spot:
    """입구나 출발지에서 갈 수 있는 길 지점. pred와 edge를 거꾸로 따라가면 거기까지의 길이다."""

    id: int
    point: Point
    far: float
    green: bool
    pred: int
    edge: int


Tree = dict[int, Spot]


@dataclass(frozen=True)
class Route:
    """필수 조건을 통과한 길. 한 바퀴의 순서만 담는다."""

    access_m: float
    kind: str
    laps: int
    steps: list[Step]


@dataclass(frozen=True)
class Candidate:
    place: str
    kind: str
    laps: int
    distance_m: float  # 모든 바퀴
    gain_m: float  # 모든 바퀴
    unverified_ratio: float
    access_m: float
    score: float
    line: list[tuple[float, float]]  # 한 바퀴. [경도, 위도]
    nodes: list[int]
    samples: list[Point]  # 겹침을 비교할 20m 간격의 점
    toilets: list[tuple[float, float]]  # [경도, 위도]
    route_hash: str

    @property
    def flat(self) -> bool:
        return is_flat(self.gain_m, self.distance_m)


async def run_all[T](jobs: Iterable[Coroutine[None, None, T]]) -> list[T]:
    """한꺼번에 실행한다. 하나가 실패하면 나머지를 멈춰 DB 연결을 돌려받고 그 오류를 알린다."""
    try:
        async with asyncio.TaskGroup() as group:
            tasks = [group.create_task(job) for job in jobs]
    except ExceptionGroup as e:
        raise e.exceptions[0] from None
    return [task.result() for task in tasks]


async def find_candidates(
    db: LimitedDb, region: str, lat: float, lng: float, distance_km: float
) -> list[Candidate]:
    """필수 조건을 통과한 코스를 점수가 높은 순서로. 평지와 화장실 조건은 여기서 보지 않는다."""
    return await _Search(db, region, distance_km * 1000).run(lat, lng)


class _Search:
    def __init__(self, db: LimitedDb, region: str, target_m: float):
        self.db = db
        self.region = region
        self.target_m = target_m
        self.lengths: dict[int, tuple[float, bool]] = {}  # 길 번호 -> (길이, 강변·공원인지)

    async def run(self, lat: float, lng: float) -> list[Candidate]:
        [here] = to_meters([(lng, lat)])
        start = await self._nearest_node(lat, lng)
        if start is None:
            return []
        entries = await self._find_entries(start)
        snap_m = math.dist(here, start.point)
        found = await run_all(self._routes_from(entry, snap_m) for entry in entries)
        routes = [route for group in found for route in group]
        if not routes:
            return []
        edges, toilets = await run_all([self._read_edges(routes), self._read_toilets(here)])
        return await asyncio.to_thread(self._evaluate, routes, edges, toilets)

    # ------------------------------------------------------------ 길 탐색

    def _edges_sql(self, cost: str, box: str, where: str) -> str:
        """pgRouting에 넘길 길 목록. 순서를 정해야 거리가 같은 길이 둘일 때 늘 같은 쪽을 고른다."""
        return (
            f"SELECT e.id, e.source, e.target, {cost} AS cost FROM road_edges e"
            f" WHERE e.region = '{self.region}' AND e.geometry && {box} AND {where} ORDER BY e.id"
        )

    async def _nearest_node(self, lat: float, lng: float) -> Spot | None:
        rows = await self.db.fetch(
            f"""
            SELECT n.id, ST_X(n.location) AS lng, ST_Y(n.location) AS lat
            FROM road_nodes n
            WHERE n.region = :region AND n.component_id = 0 AND EXISTS (
                SELECT 1 FROM road_edges e WHERE n.id IN (e.source, e.target) AND {ACCESS}
            )
            ORDER BY n.location <-> ST_Point(:lng, :lat, 4326), n.id LIMIT 1
            """,
            region=self.region, lat=lat, lng=lng,
        )  # fmt: skip
        if not rows:
            return None
        [point] = to_meters([(rows[0]["lng"], rows[0]["lat"])])
        return Spot(rows[0]["id"], point, 0.0, False, -1, -1)

    async def _reach(self, start: Spot, sql: str, limit: float) -> Tree:
        """start에서 갈 수 있는 모든 지점. 한 번만 탐색하면 지점마다의 길이 한꺼번에 나온다."""
        rows = await self.db.fetch(
            f"""
            SELECT r.node, r.pred, r.edge, coalesce(e.length_m, 0) AS length_m,
                   coalesce({GREEN}, false) AS green,
                   ST_X(n.location) AS lng, ST_Y(n.location) AS lat
            FROM pgr_drivingDistance(
                :sql, CAST(:start AS bigint), CAST(:limit AS float8), directed => false
            ) r
            JOIN road_nodes n ON n.id = r.node LEFT JOIN road_edges e ON e.id = r.edge
            ORDER BY r.depth, r.node
            """,
            sql=sql, start=start.id, limit=limit,
        )  # fmt: skip
        tree: Tree = {}
        points = to_meters([(r["lng"], r["lat"]) for r in rows])
        for r, point in zip(rows, points, strict=True):
            # 비용이 아니라 실제 거리를 더해 나간다. depth 순서라 앞 지점(pred)이 먼저 나온다.
            far = tree[r["pred"]].far + r["length_m"] if r["pred"] in tree else 0.0
            tree[r["node"]] = Spot(r["node"], point, far, r["green"], r["pred"], r["edge"])
            self.lengths[r["edge"]] = (r["length_m"], r["green"])
        return tree

    async def _find_path(self, a: Spot, b: Spot, used: Sequence[Step]) -> list[Step]:
        """두 경유지를 잇는 길. 이미 지난 길은 피하고, 두 지점 주변만 살펴본다."""
        middle = ((a.point[0] + b.point[0]) / 2, (a.point[1] + b.point[1]) / 2)
        box = _box(middle, max(600, math.dist(a.point, b.point)))
        ids = ",".join(str(edge) for _, edge in used)
        cost = f"{INSIDE_COST} * CASE WHEN e.id IN ({ids}) THEN {USED_PENALTY} ELSE 1 END"
        rows = await self.db.fetch(
            f"""
            SELECT r.node, r.edge, e.length_m, {GREEN} AS green
            FROM pgr_dijkstra(
                :sql, CAST(:a AS bigint), CAST(:b AS bigint), directed => false
            ) r
            JOIN road_edges e ON e.id = r.edge ORDER BY r.seq
            """,
            sql=self._edges_sql(cost, box, INSIDE), a=a.id, b=b.id,
        )  # fmt: skip
        self.lengths |= {r["edge"]: (r["length_m"], r["green"]) for r in rows}
        return [(r["node"], r["edge"]) for r in rows]

    # ------------------------------------------------------------ 입구 찾기

    async def _find_entries(self, start: Spot) -> list[Spot]:
        """걸어갈 수 있는 강변·공원 입구를 가까운 순서로."""
        box = _box(start.point, MAX_ACCESS_M + self.target_m / 2)
        near = _box(start.point, MAX_ACCESS_M)
        trails, walk = await run_all([
            self.db.fetch(
                f"SELECT e.source, e.target, e.length_m, {GREEN} AS green FROM road_edges e"
                f" WHERE e.region = :region AND e.geometry && {box} AND {INSIDE}",
                region=self.region,
            ),
            self._reach(start, self._edges_sql(ACCESS_COST, near, ACCESS), MAX_ACCESS_M),
        ])  # fmt: skip
        return await asyncio.to_thread(_choose_entries, trails, walk, self.target_m / MAX_LAPS)

    # ------------------------------------------------------------ 코스 만들기

    async def _routes_from(self, entry: Spot, snap_m: float) -> list[Route]:
        box = _box(entry.point, self.target_m / 2 + 300)
        sql = self._edges_sql(INSIDE_COST, box, INSIDE)
        tree = await self._reach(entry, sql, self.target_m)
        spots = [s for s in tree.values() if s.green]
        plans = await asyncio.to_thread(_plan, tree, spots, self.target_m)
        built = await run_all(self._build(tree, spots, laps, via) for laps, via in plans)
        return [Route(snap_m + entry.far, *found) for found in built if found]

    async def _build(
        self, tree: Tree, spots: Sequence[Spot], laps: int, via: Sequence[Spot]
    ) -> tuple[str, int, list[Step]] | None:
        """경유지를 지나 입구로 돌아오는 길. 필수 조건을 어기면 None."""
        for _ in range(MAX_BUILDS):
            steps = _path_to(tree, via[0])
            if len(via) == 1:
                steps += reverse(steps, via[0].id)
            else:
                back = reverse(_path_to(tree, via[1]), via[1].id)
                between = await self._find_path(via[0], via[1], steps + back)
                if not between:
                    return None
                steps = trim_spurs(steps + between + back)
            distance = self._length(steps) * laps
            if not distance:
                return None
            if abs(distance - self.target_m) <= self.target_m * TOLERANCE:
                break
            via = [_nudge(spots, spot, self.target_m / distance) for spot in via]
        else:
            return None

        if self._length(steps, green_only=True) < MIN_GREEN * self._length(steps):
            return None
        times = Counter(edge for _, edge in steps)
        twice = self._length([step for step in steps if times[step[1]] > 1])
        if twice <= 0.5 * self._length(steps):
            return "loop", laps, steps
        # 절반 넘게 되돌아오는 길은 왕복이다. 짧은 왕복을 여러 번 하는 코스는 추천하지 않는다.
        return ("out_and_back", 1, steps) if laps == 1 else None

    def _length(self, steps: Iterable[Step], green_only: bool = False) -> float:
        lengths = (self.lengths[edge] for _, edge in steps)
        return sum(length for length, green in lengths if green or not green_only)

    # ------------------------------------------------------------ 코스 평가

    async def _read_edges(self, routes: Sequence[Route]) -> dict[int, dict]:
        """통과한 코스가 지나는 길의 모양, 고도, 장소 이름을 한 번에 읽는다."""
        ids = sorted({edge for route in routes for _, edge in route.steps})
        rows = await self.db.fetch(
            f"""
            SELECT e.id, e.source, e.target, e.length_m, e.type, e.place, {GREEN} AS green,
                   ST_AsGeoJSON(e.geometry, 6) AS line,
                   s.elevation_m AS source_height, t.elevation_m AS target_height
            FROM road_edges e
            JOIN road_nodes s ON s.id = e.source JOIN road_nodes t ON t.id = e.target
            WHERE e.id = ANY(CAST(:ids AS bigint[]))
            """,
            ids=ids,
        )
        return {r["id"]: r for r in rows}

    async def _read_toilets(self, here: Point) -> list[tuple[float, float]]:
        box = _box(here, MAX_ACCESS_M + self.target_m / 2 + 1000)
        rows = await self.db.fetch(
            "SELECT ST_X(location) AS lng, ST_Y(location) AS lat FROM toilets"
            f" WHERE region = :region AND location && {box} ORDER BY id",
            region=self.region,
        )
        return [(r["lng"], r["lat"]) for r in rows]

    def _evaluate(
        self, routes: Sequence[Route], edges: dict[int, RowMapping], toilets: Sequence
    ) -> list[Candidate]:
        lines = {id: json.loads(edge["line"])["coordinates"] for id, edge in edges.items()}
        spots = to_meters(toilets)
        found = {}
        for route in routes:
            nodes = _closed_nodes(route.steps, edges)
            if nodes is None:
                continue
            course = self._candidate(route, nodes, edges, lines, toilets, spots)
            # 다른 경유지로 같은 길이 나오기도 한다. 다시 비교하지 않게 하나만 남긴다.
            found.setdefault(course.route_hash, course)
        return sorted(found.values(), key=lambda c: (-c.score, c.route_hash))

    def _candidate(
        self,
        route: Route,
        nodes: list[int],
        edges: dict[int, RowMapping],
        lines: dict[int, list],
        toilets: Sequence[tuple[float, float]],
        toilet_points: Sequence[Point],
    ) -> Candidate:
        passed = [edges[edge] for _, edge in route.steps]
        line, heights = [], []
        for (node, _), edge in zip(route.steps, passed, strict=True):
            shape = lines[edge["id"]]
            # 고도는 길의 양 끝에만 있다.
            known = [edge["source_height"], *[None] * (len(shape) - 2), edge["target_height"]]
            forward = node == edge["source"]
            line += shape if forward else shape[::-1]
            heights += known if forward else known[::-1]

        points = to_meters(line)
        samples = resample(points, 20)
        lap_m = sum(edge["length_m"] for edge in passed)
        distance_m = lap_m * route.laps
        km = distance_m / 1000
        gain_m = climb(heights_along(points * route.laps, heights * route.laps, 30))
        near = [toilets[i] for i in near_points(toilet_points, samples, TOILET_M)]
        score = course_score(
            access_m=route.access_m,
            turns_per_km=count_turns(points * route.laps) / km,
            gain_per_km=gain_m / km,
            error=abs(distance_m - self.target_m) / self.target_m,
            toilets=len(near),
            laps=route.laps,
        )
        unverified_m = sum(edge["length_m"] for edge in passed if edge["type"] == UNVERIFIED)
        return Candidate(
            place=_longest_place(passed),
            kind=route.kind,
            laps=route.laps,
            distance_m=distance_m,
            gain_m=gain_m,
            unverified_ratio=unverified_m / lap_m,
            access_m=route.access_m,
            score=round(score, 1),
            # 앞 길의 끝점과 다음 길의 첫 점은 같은 곳이다.
            line=[tuple(line[0])] + [tuple(b) for a, b in pairwise(line) if a != b],
            nodes=nodes,
            samples=samples,
            toilets=near,
            route_hash=route_hash(nodes, route.laps),
        )


# ---------------------------------------------------------------- DB를 쓰지 않는 부분


def _box(center: Point, meters: float) -> str:
    """center에서 동서남북으로 meters만큼 넓힌 네모."""
    x, y = center
    m_per_lng = to_meters([(1, 0)])[0][0]
    corners = (x - meters) / m_per_lng, (y - meters) / M_PER_DEGREE
    corners += (x + meters) / m_per_lng, (y + meters) / M_PER_DEGREE
    return f"ST_MakeEnvelope({', '.join(f'{c:.6f}' for c in corners)}, 4326)"


def _choose_entries(trails: Sequence[RowMapping], walk: Tree, min_length: float) -> list[Spot]:
    """이어진 산책로끼리 묶어 너무 짧은 곳을 빼고, 가까운 입구부터 고른다."""
    parent: dict[int, int] = {}

    def root(node: int) -> int:
        parent.setdefault(node, node)
        while parent[node] != node:
            parent[node] = parent[parent[node]]
            node = parent[node]
        return node

    for r in trails:
        parent[root(r["source"])] = root(r["target"])
    length: dict[int, float] = defaultdict(float)
    on_green = set()
    for r in trails:
        if r["green"]:
            length[root(r["source"])] += r["length_m"]
            on_green |= {r["source"], r["target"]}

    entries: list[tuple[int, Spot]] = []
    for spot in sorted(walk.values(), key=lambda s: (s.far, s.id)):
        if spot.id not in on_green or length[root(spot.id)] < min_length:
            continue
        group = root(spot.id)
        # 같은 산책로에서는 입구를 떨어뜨려 고른다. 다른 산책로면 가까워도 따로 본다.
        if all(g != group or math.dist(e.point, spot.point) >= ENTRY_GAP_M for g, e in entries):
            entries.append((group, spot))
            if len(entries) == MAX_ENTRIES:
                break
    return [spot for _, spot in entries]


def _spread_out(spots: Iterable[Spot], limit: int, gap: float) -> list[Spot]:
    """앞에서부터(좋은 순서) 고르되, 이미 고른 지점과 가까우면 건너뛴다."""
    chosen: list[Spot] = []
    for spot in spots:
        if all(math.dist(spot.point, c.point) >= gap for c in chosen):
            chosen.append(spot)
            if len(chosen) == limit:
                break
    return chosen


def _plan(tree: Tree, spots: Sequence[Spot], target_m: float) -> list[tuple[int, list[Spot]]]:
    """(바퀴 수, 경유지) 후보. 경유지가 하나면 왕복, 둘이면 순환이다."""
    gap = min(500, max(120, target_m * 0.06))
    half = target_m / 2
    turns = sorted(
        (s for s in spots if abs(s.far - half) <= half * TOLERANCE),
        key=lambda s: abs(s.far - half),
    )
    plans = [(1, [spot]) for spot in _spread_out(turns, 3, gap * 2)]
    for laps in range(1, MAX_LAPS + 1):
        lap_m = target_m / laps
        near = [s for s in spots if lap_m * 0.15 <= s.far <= lap_m * 0.5]
        near = _spread_out(near, 30, min(gap, lap_m * 0.08))
        passed = {s.id: {node for node, _ in _path_to(tree, s)} for s in near}
        pairs = []
        for i, a in enumerate(near):
            for b in near[i + 1 :]:
                # 길은 직선보다 20%쯤 길다고 보고, 한 바퀴 거리에 맞는 두 지점을 찾는다.
                between = math.dist(a.point, b.point) * 1.2
                off = abs(a.far + between + b.far - lap_m) / lap_m
                if off > 0.15 or between < lap_m * 0.15:
                    continue
                # 한쪽이 다른 쪽으로 가는 길에 있거나 4분의 1 넘게 가서야 갈라지면, 순환이 되지 않고
                # 간 길로 되돌아온다. 왕복은 위에서 따로 만든다.
                on_the_way = a.id in passed[b.id] or b.id in passed[a.id]
                stem = max(tree[node].far for node in passed[a.id] & passed[b.id])
                if not on_the_way and stem <= lap_m / 4:
                    pairs.append((off, a, b))
        pairs.sort(key=lambda pair: pair[0])
        plans += [(laps, [a, b]) for _, a, b in pairs[:: max(1, len(pairs) // 3)][:3]]
    return plans


def _nudge(spots: Iterable[Spot], spot: Spot, scale: float) -> Spot:
    """같은 쪽에 있으면서 거리만 scale배인 지점. 코스 거리가 맞지 않을 때 옮긴다."""
    want = spot.far * scale
    fits = (s for s in spots if abs(s.far - want) <= want * 0.05)
    return min(fits, key=lambda s: math.dist(s.point, spot.point), default=spot)


def _path_to(tree: Tree, spot: Spot) -> list[Step]:
    """입구에서 spot까지. 이미 찾은 길을 거꾸로 따라가므로 다시 탐색하지 않는다."""
    steps = []
    while spot.edge > 0:
        steps.append((spot.pred, spot.edge))
        spot = tree[spot.pred]
    return steps[::-1]


def _closed_nodes(steps: Sequence[Step], edges: dict[int, RowMapping]) -> list[int] | None:
    """지나는 지점의 순서. 끊긴 곳이 있거나 입구로 돌아오지 않으면 None."""
    nodes = [node for node, _ in steps] + [steps[0][0]]
    for (_, edge), ends in zip(steps, pairwise(nodes), strict=True):
        if {edges[edge]["source"], edges[edge]["target"]} != set(ends):
            return None
    return nodes


def _longest_place(passed: Iterable[RowMapping]) -> str:
    """코스가 가장 길게 지나는 곳의 이름."""
    lengths: dict[str, float] = defaultdict(float)
    for edge in passed:
        if edge["place"]:
            lengths[edge["place"]] += edge["length_m"]
    return max(sorted(lengths), key=lengths.__getitem__, default=UNNAMED)
