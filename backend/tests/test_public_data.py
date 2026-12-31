"""docs/specs/conditions.md ③의 발표 시각 고르기."""

from datetime import UTC, datetime

import pytest

from app.services.condition_parsers import KST
from app.services.public_data import forecast_base, observation_base


def at(day, hour, minute):
    return datetime(2026, 12, day, hour, minute, tzinfo=KST)


@pytest.mark.parametrize(
    ("now", "expected"),
    [
        (at(30, 11, 15), at(30, 11, 0)),
        (at(30, 11, 14), at(30, 10, 0)),
        (at(30, 0, 5), at(29, 23, 0)),
    ],
)
def test_초단기실황은_15분이_지난_정각_값을_쓴다(now, expected):
    assert observation_base(now) == expected


@pytest.mark.parametrize(
    ("now", "expected"),
    [
        (at(30, 11, 15), at(30, 11, 0)),
        (at(30, 11, 14), at(30, 8, 0)),
        (at(30, 13, 59), at(30, 11, 0)),
        (at(30, 23, 15), at(30, 23, 0)),
        (at(30, 2, 14), at(29, 23, 0)),
        (at(30, 0, 5), at(29, 23, 0)),
    ],
)
def test_단기예보는_15분이_지난_가장_최근_발표를_쓴다(now, expected):
    assert forecast_base(now) == expected


def test_다른_시간대의_시각도_한국_시각으로_바꾼다():
    assert observation_base(datetime(2026, 12, 30, 2, 20, tzinfo=UTC)) == at(30, 11, 0)
