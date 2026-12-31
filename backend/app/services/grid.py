"""위경도를 기상청 5km 격자 번호로 바꾼다 (LCC 투영)."""

from math import cos, floor, log, pi, radians, sin, tan

EARTH_KM, GRID_KM = 6371.00877, 5.0
LAT1, LAT2 = radians(30), radians(60)  # 표준위도
ORIGIN_LAT, ORIGIN_LNG = radians(38), radians(126)
ORIGIN_X, ORIGIN_Y = 43, 136


def _t(lat: float) -> float:
    return tan(pi / 4 + lat / 2)


_N = log(cos(LAT1) / cos(LAT2)) / log(_t(LAT2) / _t(LAT1))
_F = _t(LAT1) ** _N * cos(LAT1) / _N


def _radius(lat: float) -> float:
    return EARTH_KM / GRID_KM * _F / _t(lat) ** _N


def to_grid(lat: float, lng: float) -> tuple[int, int]:
    r = _radius(radians(lat))
    theta = _N * (radians(lng) - ORIGIN_LNG)
    x = r * sin(theta) + ORIGIN_X
    y = _radius(ORIGIN_LAT) - r * cos(theta) + ORIGIN_Y
    return floor(x + 0.5), floor(y + 0.5)
