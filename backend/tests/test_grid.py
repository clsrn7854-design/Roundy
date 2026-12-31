"""docs/specs/conditions.md ②의 격자 변환."""

import pytest

from app.services.grid import to_grid


@pytest.mark.parametrize(
    ("lat", "lng", "grid"),
    [
        (37.5665, 126.9780, (60, 127)),  # 서울시청, 알려진 값
        (37.5096, 127.1028, (62, 126)),  # 석촌호수, 1주차에 확인한 값
    ],
)
def test_위경도를_기상청_격자로_바꾼다(lat, lng, grid):
    assert to_grid(lat, lng) == grid
