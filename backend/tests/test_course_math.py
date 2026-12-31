"""docs/specs/courses.md의 "조건, 점수, 고르기". DB 없이 계산만 확인한다."""

import math

import pytest

from app.services.course_math import (
    climb,
    count_turns,
    course_score,
    describe,
    direction,
    heights_along,
    is_flat,
    near_points,
    resample,
    reverse,
    route_hash,
    shared,
    to_meters,
    trim_spurs,
)


def straight(y=0, start=0, end=1000):
    return resample([(start, y), (end, y)], 20)


def test_점수_예시는_66점_5다():
    score = course_score(access_m=500, turns_per_km=2, gain_per_km=4, error=0.02, toilets=1, laps=2)
    assert score == pytest.approx(66.5)


@pytest.mark.parametrize(
    ("change", "score"),
    [
        ({}, 100),
        ({"access_m": 2000}, 70),
        ({"access_m": 2400}, 70),
        ({"turns_per_km": 20}, 75),
        ({"gain_per_km": 50}, 85),
        ({"error": 0.1}, 85),
        ({"toilets": 0}, 85),
        ({"toilets": 1}, 95.5),
        ({"toilets": 9}, 100),
        ({"laps": 4}, 76),
    ],
)
def test_항목마다_0점과_100점_사이다(change, score):
    best = dict(access_m=0, turns_per_km=0, gain_per_km=0, error=0, toilets=2, laps=1)
    assert course_score(**best | change) == pytest.approx(score)


def test_점수는_0점보다_낮아지지_않는다():
    worst = dict(access_m=9999, turns_per_km=99, gain_per_km=99, error=0.1, toilets=0, laps=4)
    assert course_score(**worst) == 0


def test_1km에_5m까지가_평지다():
    assert is_flat(gain_m=25, distance_m=5000)
    assert not is_flat(gain_m=25.1, distance_m=5000)


def test_일정한_간격의_점으로_바꾼다():
    assert resample([(0, 0), (30, 0), (30, 0), (30, 40)], 20) == [
        (0, 0),
        (20, 0),
        (30, 10),
        (30, 30),
    ]


def test_빠진_고도는_앞뒤_값으로_채운다():
    points = [(0, 0), (50, 0), (100, 0), (150, 0)]
    assert heights_along(points, [10, None, 20, None], 50) == [10, 15, 20]
    assert heights_along(points, [None, None, 20, None], 50) == [20, 20, 20]


def test_고도가_모두_없으면_오르막이_없는_것으로_본다():
    assert climb(heights_along([(0, 0), (300, 0)], [None, None], 30)) == 0


def test_2m보다_작은_고도_변화는_세지_않는다():
    wave = [10 + 1.9 * (i // 10 % 2) for i in range(100)]
    assert climb(wave) == 0


def test_오른_높이만_더한다():
    hill = [10.0] * 10 + [30.0] * 10 + [10.0] * 10 + [15.0] * 10
    assert climb(hill) == 25


def test_건물처럼_좁게_튀는_고도는_무시한다():
    assert climb([10.0] * 10 + [40.0] * 3 + [10.0] * 10) == 0


def test_45도_넘게_꺾은_횟수를_센다():
    def bend(degrees):
        rad = math.radians(degrees)
        return [(0, 0), (400, 0), (400 + 400 * math.cos(rad), 400 * math.sin(rad))]

    assert count_turns(bend(90)) == 1
    assert count_turns(bend(-90)) == 1
    assert count_turns(bend(40)) == 0
    # 서쪽을 보고 달릴 때 각도가 180도에서 -180도로 넘어가도 꺾은 것이 아니다.
    assert count_turns([(0, 0), (-400, 5), (-800, 0)]) == 0


def test_나란한_길도_겹친_것으로_본다():
    assert shared(straight(), straight(y=39)) == 1
    assert shared(straight(), straight(y=41)) == 0


def test_겹침은_짧은_코스를_기준으로_센다():
    short, long = straight(end=1000), straight(end=4000)
    assert shared(short, long) == shared(long, short) == 1
    half = shared(straight(), straight(start=500, end=1500))
    assert half == pytest.approx(0.5, abs=0.05)


def test_가까운_곳은_한_번만_센다():
    there_and_back = straight() + straight()[::-1]
    spots = [(500, 95), (500, 105), (-99, 0), (500, 0)]
    assert near_points(spots, there_and_back, 100) == [0, 2, 3]


def test_막다른_길에_들어갔다_나온_부분을_지운다():
    steps = [(1, 10), (2, 11), (3, 12), (4, 12), (3, 11), (2, 13)]
    assert trim_spurs(steps) == [(1, 10), (2, 13)]


def test_같은_길을_반대로_지난다():
    assert reverse([(1, 10), (2, 11)], last_node=3) == [(3, 11), (2, 10)]
    assert reverse([], last_node=3) == []


def test_반대로_돌아도_같은_길이고_바퀴_수가_다르면_다른_길이다():
    assert route_hash([1, 2, 3, 1], 1) == route_hash([1, 3, 2, 1], 1)
    assert route_hash([1, 2, 3, 1], 1) != route_hash([1, 2, 3, 1], 2)
    assert route_hash([1, 23, 1], 1) != route_hash([12, 3, 1], 1)


def toward(degrees, meters=1000):
    """북쪽에서 시계 방향으로 degrees만큼 돈 곳까지 갔다가 되돌아오는 길."""
    angle = math.radians(degrees)
    far = (
        127.1 + meters * math.sin(angle) / (111_320 * math.cos(math.radians(37.5))),
        37.5 + meters * math.cos(angle) / 111_320,
    )
    return [(127.1, 37.5), far, (127.1, 37.5)]


@pytest.mark.parametrize(
    ("degrees", "expected"),
    [
        (0, "n"), (45, "ne"), (90, "e"), (135, "se"), (180, "s"), (225, "sw"), (270, "w"),
        (315, "nw"), (22, "n"), (23, "ne"), (337, "nw"), (338, "n"),
    ],
)  # fmt: skip
def test_방향은_8개로_나눈다(degrees, expected):
    assert direction(toward(degrees)) == expected


def test_방향은_입구에서_가장_먼_곳을_본다():
    entrance, east, _ = toward(90, 300)
    _, north, _ = toward(0, 900)
    assert direction([entrance, east, north, east, entrance]) == "n"


def test_미터로_바꾼다():
    (x1, y1), (x2, y2) = to_meters([(127.1, 37.5), (127.1, 37.501)])
    assert x1 == x2
    assert y2 - y1 == pytest.approx(111.3, abs=0.1)


@pytest.mark.parametrize(
    ("course", "text"),
    [
        (("탄천", "out_and_back", 1, 5000), "탄천에서 2.5km를 갔다가 돌아오는 5.0km 코스예요."),
        (("올림픽공원", "loop", 1, 4810), "올림픽공원에서 한 바퀴 도는 4.8km 코스예요."),
        (("석촌호수", "loop", 2, 4890), "석촌호수에서 두 바퀴 도는 4.9km 코스예요."),
        (("석촌호수", "loop", 3, 4890), "석촌호수에서 세 바퀴 도는 4.9km 코스예요."),
        (("석촌호수", "loop", 4, 4890), "석촌호수에서 네 바퀴 도는 4.9km 코스예요."),
    ],
)
def test_기본_문구(course, text):
    assert describe(*course, flat=False) == text
    assert describe(*course, flat=True) == text + " 오르막이 거의 없어요."
