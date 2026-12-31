"""테스트용 작은 길 그래프. 석촌호수 자리를 원점으로 하고 미터로 그린다."""

import asyncio
import json
import math
import sys
from itertools import pairwise
from pathlib import Path

import asyncpg

# 컨테이너에서는 /data, 저장소에서는 data/다.
DATA_DIR = Path(__file__).resolve().parents[2] / "data"
sys.path.append(str(DATA_DIR))

ORIGIN = (37.5096, 127.1028)
M_PER_LAT = 111_320
M_PER_LNG = M_PER_LAT * math.cos(math.radians(ORIGIN[0]))


def at(x: float, y: float) -> dict:
    """원점에서 동쪽으로 x, 북쪽으로 y미터인 곳."""
    return {"lat": ORIGIN[0] + y / M_PER_LAT, "lng": ORIGIN[1] + x / M_PER_LNG}


class RoadMap:
    def __init__(self, region="songpa", first_node=1):
        self.region = region
        self.next_node = first_node
        self.nodes = {}  # (x, y) -> (번호, 고도)
        self.edges = []
        self.toilets = []

    def node(self, x, y, height=10.0):
        spot = (round(x, 1), round(y, 1))
        if spot not in self.nodes:
            self.nodes[spot] = (self.next_node, height)
            self.next_node += 1
        return spot

    def way(self, points, kind="footway", place=None, green=False):
        """points는 (x, y)나 (x, y, 고도). 점마다 끊어 길을 하나씩 만든다."""
        spots = [self.node(*p) for p in points]
        for a, b in zip(spots, spots[1:], strict=False):
            self.edges.append((a, b, kind, place, green))

    def toilet(self, x, y):
        self.toilets.append((x, y))

    async def save(self, conn: asyncpg.Connection):
        await conn.executemany(
            "INSERT INTO road_nodes VALUES ($1, $2, ST_Point($3, $4, 4326), $5, 0)",
            [
                (number, self.region, at(*spot)["lng"], at(*spot)["lat"], height)
                for spot, (number, height) in self.nodes.items()
            ],
        )
        rows = []
        for a, b, kind, place, green in self.edges:
            line = [[at(*p)["lng"], at(*p)["lat"]] for p in (a, b)]
            rows.append(
                (self.region, self.nodes[a][0], self.nodes[b][0], math.dist(a, b), kind, green)
                + (place, json.dumps({"type": "LineString", "coordinates": line}))
            )
        await conn.executemany(
            "INSERT INTO road_edges"
            " (region, source, target, length_m, type, riverside, place, geometry)"
            " VALUES ($1, $2, $3, $4, $5, $6, $7, ST_SetSRID(ST_GeomFromGeoJSON($8), 4326))",
            rows,
        )
        await conn.executemany(
            "INSERT INTO toilets (region, source, source_id, location)"
            " VALUES ($1, 'osm', $2, ST_Point($3, $4, 4326))",
            [
                (self.region, str(i), at(*t)["lng"], at(*t)["lat"])
                for i, t in enumerate(self.toilets)
            ],
        )


def ring(x, y, length, count=26):
    """맨 아래가 (x, y)이고 둘레가 length인 호수 산책로."""
    radius = length / count / 2 / math.sin(math.pi / count)
    turn = 2 * math.pi / count
    return [
        (x + radius * math.sin(i * turn), y + radius * (1 - math.cos(i * turn)))
        for i in range(count + 1)
    ]


def line(start, end, step=100):
    """두 점을 약 step미터마다 잇는다. 고도(셋째 값)도 고르게 나눈다."""
    count = max(1, round(math.dist(start[:2], end[:2]) / step))
    return [
        tuple(a + (b - a) * i / count for a, b in zip(start, end, strict=True))
        for i in range(count + 1)
    ]


def town():
    """
            호수(둘레 1.3km)
               |300m
      강 --1km-- 출발지 --1km-- 언덕 공원
    (남북 4.5km)              (남쪽으로 3km)
    """
    roads = RoadMap()
    roads.way(line((0, 0), (0, 300)), "residential")
    lake = ring(0, 300, 1300)
    roads.way(lake, place="석촌호수", green=True)
    # 호수 위쪽의 막다른 산책로와, 계단으로만 이어지는 산책로
    roads.way([lake[13], (0, 760)], place="석촌호수", green=True)
    roads.way([lake[6], (300, 500)], "steps")
    roads.way(line((300, 500), (300, 700)), place="비밀정원", green=True)
    roads.toilet(20, 300)
    roads.toilet(0, 800)
    roads.toilet(0, 1100)

    roads.way(line((0, 0), (-1000, 0)), "residential")
    roads.way(line((-1000, -2000), (-1000, 0)), "cycleway_unverified", "탄천", True)
    roads.way(line((-1000, 0), (-1000, 2500)), place="탄천", green=True)

    roads.way(line((0, 0), (1000, 0)), "residential")
    slope = [(1000, -y, 10 + 40 * (y // 500 % 2)) for y in range(0, 3001, 500)]
    for a, b in pairwise(slope):
        roads.way(line(a, b), "path", "오금공원", True)
    return roads


def city():
    """강변도 공원도 없는 곳."""
    roads = RoadMap("city", first_node=10_000)
    roads.way(line((0, 0), (3000, 0)), "residential")
    return roads


def save_roads(target: str, *maps: RoadMap) -> None:
    async def run():
        conn = await asyncpg.connect(target)
        try:
            for roads in maps:
                await roads.save(conn)
        finally:
            await conn.close()

    asyncio.run(run())
