"""docs/specs/conditions.md ③의 측정소 찾기."""

import pytest

from app.services.air_stations import nearest_station


@pytest.mark.parametrize(
    ("place", "lat", "lng", "expected"),
    [
        ("석촌호수", 37.51, 127.10, "송파구"),
        # 서울 측정소만 넣으면 틀리는 곳
        ("위례 남쪽", 37.47, 127.14, "복정동"),
        ("거여동 동쪽", 37.50, 127.15, "감일"),
    ],
)
def test_가장_가까운_도시대기_측정소를_찾는다(place, lat, lng, expected):
    assert nearest_station(lat, lng) == expected


def test_도로변_측정소는_더_가까워도_쓰지_않는다():
    # 도산대로(도로변대기) 측정소 바로 앞
    assert nearest_station(37.516083, 127.019694) != "도산대로"
