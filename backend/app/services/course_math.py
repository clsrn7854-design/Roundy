"""코스의 고도, 꺾는 횟수, 겹침, 점수, 문구 계산. 규칙은 docs/specs/courses.md에 있다.

DB를 모르는 계산만 둔다. 점은 미터로 바꾼 (x, y)다.
"""

import hashlib
import math
from collections import defaultdict
from collections.abc import Sequence
from statistics import median

M_PER_DEGREE = 111_320
# 경도 1도의 길이는 위도마다 다르다. 코스끼리 비교할 수 있게 한 값으로 맞추고, 서비스 지역의
# 위도(37.5도)를 쓴다. 광주(35도)에서는 동서 방향이 3%쯤 짧게 나온다.
M_PER_DEGREE_LNG = M_PER_DEGREE * math.cos(math.radians(37.5))

TOLERANCE = 0.10  # 목표 거리 ±10%
MAX_ACCESS_M = 2000
FLAT_GAIN_PER_KM = 5
LAP_PENALTY = 8
SAME_PATH_M = 40  # 이 안이면 같은 길로 본다. 20m로는 넓은 길의 건너편을 놓쳤다
DIRECTIONS = ("n", "ne", "e", "se", "s", "sw", "w", "nw")
LAP_WORDS = {1: "한", 2: "두", 3: "세", 4: "네"}

Point = tuple[float, float]
Step = tuple[int, int]  # (떠나는 지점, 지나는 길)


def to_meters(line: Sequence[Sequence[float]]) -> list[Point]:
    """[경도, 위도] 목록을 미터로."""
    return [(lng * M_PER_DEGREE_LNG, lat * M_PER_DEGREE) for lng, lat in line]


def _distances(points: Sequence[Point]) -> list[float]:
    """첫 점에서 각 점까지 길을 따라 잰 거리."""
    along = [0.0]
    for a, b in zip(points, points[1:], strict=False):
        along.append(along[-1] + math.dist(a, b))
    return along


def _at_steps(along: Sequence[float], values: Sequence, step: float, total: float) -> list:
    """step미터마다의 값. along과 values 사이는 고르게 이어지고, 양 끝 밖은 끝 값을 쓴다."""
    result, i = [], 0
    for n in range(math.ceil(total / step)):
        x = n * step
        while i < len(along) - 1 and along[i + 1] <= x:
            i += 1
        if x <= along[i] or i == len(along) - 1:
            result.append(values[i])
        else:
            t = (x - along[i]) / (along[i + 1] - along[i])
            result.append(values[i] + (values[i + 1] - values[i]) * t)
    return result


def resample(points: Sequence[Point], step: float) -> list[Point]:
    """길을 일정한 간격의 점으로 바꾼다."""
    along = _distances(points)
    xs = _at_steps(along, [x for x, _ in points], step, along[-1])
    ys = _at_steps(along, [y for _, y in points], step, along[-1])
    return list(zip(xs, ys, strict=True))


def heights_along(
    points: Sequence[Point], heights: Sequence[float | None], step: float
) -> list[float]:
    """길을 따라 step미터마다의 고도. 모르는 곳은 앞뒤 값으로 채운다."""
    along = _distances(points)
    known = [(d, h) for d, h in zip(along, heights, strict=True) if h is not None]
    if not known:
        return []
    return _at_steps(*zip(*known, strict=True), step, along[-1])


def climb(heights: Sequence[float]) -> float:
    """누적 상승. 30m 간격 7개(약 200m)의 중앙값을 쓰고 2m보다 작은 변화는 무시한다."""
    if not heights:
        return 0.0
    padded = [heights[0]] * 3 + list(heights) + [heights[-1]] * 3
    smooth = [median(padded[i : i + 7]) for i in range(len(heights))]
    total, base = 0.0, smooth[0]
    for height in smooth:
        if abs(height - base) >= 2:
            total += max(height - base, 0)
            base = height
    return total


def direction(line: Sequence[Sequence[float]]) -> str:
    """입구(첫 점)에서 가장 먼 곳이 있는 쪽. 이름이 같은 왕복 코스를 구분할 때 쓴다."""
    entrance, *rest = to_meters(line)
    x, y = max(rest, key=lambda point: math.dist(entrance, point))
    # 북쪽이 0도이고 시계 방향이다.
    degrees = math.degrees(math.atan2(x - entrance[0], y - entrance[1]))
    return DIRECTIONS[round(degrees / 45) % 8]


def count_turns(points: Sequence[Point]) -> int:
    """40m 간격으로 봤을 때 45도 넘게 꺾는 횟수."""
    spots = resample(points, 40)
    ways = [
        math.degrees(math.atan2(b[1] - a[1], b[0] - a[0]))
        for a, b in zip(spots, spots[1:], strict=False)
    ]
    # 179도와 -179도는 2도 차이다.
    changes = (abs((b - a + 180) % 360 - 180) for a, b in zip(ways, ways[1:], strict=False))
    return sum(change > 45 for change in changes)


def _cells(points: Sequence[Point], size: float) -> dict[tuple[int, int], list[Point]]:
    """점을 size미터 네모 칸에 나눠 담는다. 가까운 점은 옆 칸까지만 찾으면 된다."""
    cells = defaultdict(list)
    for x, y in points:
        cells[int(x // size), int(y // size)].append((x, y))
    return cells


def _is_near(point: Point, cells: dict, size: float) -> bool:
    x, y = point
    column, row = int(x // size), int(y // size)
    return any(
        (x - u) ** 2 + (y - v) ** 2 < size * size
        for i in (column - 1, column, column + 1)
        for j in (row - 1, row, row + 1)
        for u, v in cells.get((i, j), ())
    )


def near_points(spots: Sequence[Point], samples: Sequence[Point], meters: float) -> list[int]:
    """samples에서 meters 안에 있는 spots의 번호."""
    cells = _cells(samples, meters)
    return [i for i, spot in enumerate(spots) if _is_near(spot, cells, meters)]


def shared(a: Sequence[Point], b: Sequence[Point]) -> float:
    """두 코스가 겹치는 비율. 둘 중 많이 겹친 쪽, 곧 짧은 코스를 기준으로 한 값이다."""
    return max(
        len(near_points(a, b, SAME_PATH_M)) / len(a), len(near_points(b, a, SAME_PATH_M)) / len(b)
    )


def is_flat(gain_m: float, distance_m: float) -> bool:
    return gain_m <= FLAT_GAIN_PER_KM * distance_m / 1000


def course_score(
    access_m: float, turns_per_km: float, gain_per_km: float, error: float, toilets: int, laps: int
) -> float:
    score = (
        0.30 * max(0, 100 - access_m / MAX_ACCESS_M * 100)
        + 0.25 * max(0, 100 - turns_per_km * 15)
        + 0.15 * max(0, 100 - gain_per_km * 5)
        + 0.15 * max(0, 100 - error / TOLERANCE * 100)
        + 0.15 * (0, 70, 100)[min(toilets, 2)]
    )
    return max(0, score - LAP_PENALTY * (laps - 1))


def trim_spurs(steps: Sequence[Step]) -> list[Step]:
    """막다른 길에 들어갔다 그대로 되돌아 나온 부분을 지운다."""
    kept: list[Step] = []
    for step in steps:
        if kept and kept[-1][1] == step[1]:
            kept.pop()
        else:
            kept.append(step)
    return kept


def reverse(steps: Sequence[Step], last_node: int) -> list[Step]:
    """같은 길을 last_node에서 거꾸로 지나는 순서."""
    turned = []
    for node, edge in reversed(steps):
        turned.append((last_node, edge))
        last_node = node
    return turned


def route_hash(nodes: Sequence[int], laps: int) -> str:
    """같은 길인지 비교하는 값. 반대로 돌아도 같다."""
    forward, backward = (",".join(map(str, way)) for way in (nodes, nodes[::-1]))
    return hashlib.sha256(f"{laps}:{min(forward, backward)}".encode()).hexdigest()


def describe(place: str, kind: str, laps: int, distance_m: float, flat: bool) -> str:
    """AI 없이 만드는 추천 문구. 받침에 따라 바뀌지 않는 "에서"만 쓴다."""
    km = distance_m / 1000
    if kind == "out_and_back":
        text = f"{place}에서 {km / 2:.1f}km를 갔다가 돌아오는 {km:.1f}km 코스예요."
    else:
        text = f"{place}에서 {LAP_WORDS[laps]} 바퀴 도는 {km:.1f}km 코스예요."
    return text + (" 오르막이 거의 없어요." if flat else "")
