"""docs/specs/courses.md의 고르기와 "맞는 코스가 없을 때". 탐색은 가짜로 대신한다."""

import asyncio

import pytest

from app.services import courses
from app.services.course_search import Candidate
from app.services.courses import Conditions, choose, recommend


def course(place="탄천", y=0, score=80, start=0, length=1000, gain=0, toilets=0):
    """y 높이에서 동쪽으로 뻗은 길."""
    return Candidate(
        place=place,
        kind="out_and_back",
        laps=1,
        distance_m=5000,
        gain_m=gain,
        unverified_ratio=0,
        access_m=0,
        score=score,
        line=[],
        nodes=[],
        samples=[(x, y) for x in range(start, start + length, 20)],
        toilets=[(127.1, 37.5)] * toilets,
        route_hash=f"{place}{y}{start}",
    )


def test_점수가_높은_순서로_3개까지_고른다():
    courses = [course(f"장소{i}", y=i * 100, score=90 - i) for i in range(5)]
    assert choose(courses) == courses[:3]


def test_50퍼센트를_넘게_겹치면_점수가_낮은_쪽을_뺀다():
    best = course("한강", score=90)
    overlapped = course("탄천", y=30, start=400, score=80)
    half = course("성내천", y=0, start=560, score=70)
    assert choose([best, overlapped, half]) == [best, half]


def test_장소가_다른_코스를_먼저_고르고_점수순으로_보낸다():
    han = [course("한강", y=i * 100, score=90 - i) for i in range(4)]
    lake = course("석촌호수", y=900, score=60)
    # 장소가 둘뿐이라 남은 자리는 한강에서 채운다.
    assert choose([*han, lake]) == [han[0], han[1], lake]


def run(monkeypatch, found, flat=False, toilet=False, km=5):
    """found는 거리마다 탐색이 찾은 코스. (추천 결과, 탐색한 거리들)을 돌려준다."""
    searched = []

    async def find_candidates(db, region, lat, lng, distance_km):
        searched.append(distance_km)
        return found.get(distance_km, [])

    monkeypatch.setattr(courses, "find_candidates", find_candidates)
    result = asyncio.run(recommend(None, "songpa", 37.5, 127.1, Conditions(km, flat, toilet)))
    return result, searched


HILL = course("오금공원", gain=100, score=95)
HILL_TOILET = course("올림픽공원", y=100, gain=100, toilets=1, score=94)
PLAIN = course("탄천", y=200, score=50)
PLAIN_TOILET = course("한강", y=300, toilets=2, score=40)


def test_평지와_화장실_조건은_3개를_고르기_전에_적용한다(monkeypatch):
    better = [course(f"언덕{i}", y=1000 + i * 100, gain=100, score=99) for i in range(5)]
    found = {5: [*better, PLAIN, PLAIN_TOILET]}
    assert run(monkeypatch, found, flat=True)[0].courses == [PLAIN, PLAIN_TOILET]
    assert run(monkeypatch, found, flat=True, toilet=True)[0].courses == [PLAIN_TOILET]


def test_코스가_있으면_제안하지_않는다(monkeypatch):
    result, searched = run(monkeypatch, {5: [PLAIN]})
    assert result.suggestion is None
    assert searched == [5]


@pytest.mark.parametrize(
    ("found", "flat", "toilet", "message", "conditions"),
    [
        ([PLAIN, HILL_TOILET], True, True, "화장실 조건을 빼면", Conditions(5, True, False)),
        ([HILL, HILL_TOILET], True, True, "평지 조건을 빼면", Conditions(5, False, True)),
        ([HILL], True, True, "평지와 화장실 조건을 빼면", Conditions(5, False, False)),
        ([PLAIN], False, True, "화장실 조건을 빼면", Conditions(5, False, False)),
        ([HILL], True, False, "평지 조건을 빼면", Conditions(5, False, False)),
    ],
)
def test_고른_조건을_순서대로_빼_본다(monkeypatch, found, flat, toilet, message, conditions):
    result, searched = run(monkeypatch, {5: found}, flat, toilet)
    assert result.courses == []
    assert result.suggestion.message == f"{message} 코스가 있어요."
    assert result.suggestion.conditions == conditions
    assert searched == [5]


@pytest.mark.parametrize(("km", "other"), [(10, 3), (3.1, 3), (3, 5), (2, 5)])
def test_코스가_하나도_없으면_다른_거리로_한_번만_더_찾는다(monkeypatch, km, other):
    result, searched = run(monkeypatch, {other: [PLAIN]}, flat=True, km=km)
    assert searched == [km, other]
    assert result.courses == []
    assert result.suggestion.message == f"{other}km 코스는 있어요."
    assert result.suggestion.conditions == Conditions(other, True, False)


def test_다른_거리에서도_고른_조건을_지킨_코스만_제안한다(monkeypatch):
    result, searched = run(monkeypatch, {3: [HILL]}, flat=True)
    assert searched == [5, 3]
    assert result.suggestion is None
