"""docs/specs/map-screen.md의 서비스 지역. 경계는 실제 파일을 쓴다."""

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.services.region import Region, service_region

SQUARE = [[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]]
HOLE = [[4, 4], [6, 4], [6, 6], [4, 6], [4, 4]]


def region(*polygons) -> Region:
    return Region("시험구", {}, {"type": "MultiPolygon", "coordinates": list(polygons)})


@pytest.mark.parametrize(
    ("name", "lat", "lng", "inside"),
    [
        ("석촌호수", 37.5096, 127.1028, True),
        ("올림픽공원", 37.5206, 127.1214, True),
        ("가든파이브", 37.4776, 127.1249, True),
        ("건대입구", 37.5404, 127.0692, False),
        ("천호역", 37.5386, 127.1235, False),
        ("코엑스", 37.5118, 127.0592, False),
    ],
)
def test_송파구_안과_밖을_구분한다(name, lat, lng, inside):
    assert service_region().contains(lat, lng) is inside


def test_구멍_안은_밖이고_떨어진_조각도_안이다():
    other = [[20, 0], [30, 0], [30, 10], [20, 10], [20, 0]]
    both = region([SQUARE, HOLE], [other])

    assert both.contains(2, 2)
    assert not both.contains(5, 5)
    assert both.contains(5, 25)
    assert not both.contains(5, 15)


def test_가까운_곳은_감싸는_네모에서_0_01도까지다():
    square = region([SQUARE])

    assert square.bbox == (0, 0, 10, 10)
    assert square.near(10.009, -0.009)
    assert not square.near(10.011, 5)
    assert not square.near(5, -0.011)


def test_지역의_이름과_처음_출발지와_경계를_보낸다():
    with TestClient(app) as client:
        res = client.get("/region")

    assert res.status_code == 200
    body = res.json()
    assert body["name"] == "송파구"
    assert body["start"] == {"name": "석촌호수", "location": {"lat": 37.5096, "lng": 127.1028}}
    assert body["boundary"]["type"] == "MultiPolygon"
    # GeoJSON은 [경도, 위도] 순서이고 첫 점과 마지막 점이 같다.
    ring = body["boundary"]["coordinates"][0][0]
    assert ring[0] == ring[-1]
    assert ring[0][0] > 100
