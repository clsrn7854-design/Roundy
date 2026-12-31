"""docs/specs/ai.md의 "문장에서 조건 찾기"와 가리기 규칙."""

import pytest

from app.services.sentence import Wanted, mask, understand


@pytest.mark.parametrize(
    ("text", "masked"),
    [
        ("메일은 runner.kim+1@example.co.kr 5km", "메일은 (가림) 5km"),
        ("010-1234-5678로 연락 줘 5km", "(가림)로 연락 줘 5km"),
        ("01012345678 5km", "(가림) 5km"),
        ("010 1234 5678 5km", "(가림) 5km"),
        ("+82 10-1234-5678", "(가림)"),
        ("02-345-6789 평지", "(가림) 평지"),
        ("900101-1234567", "(가림)"),
        ("1234-5678-9012-3456 화장실", "(가림) 화장실"),
        ("5km 010.1234.5678", "5km (가림)"),
    ],
)
def test_연락처와_긴_번호를_가린다(text, masked):
    assert mask(text) == masked


@pytest.mark.parametrize(
    "text", ["5km", "10000m 평지", "3km에서 5.5km 사이", "저녁 8시 30분에 4km", "2026년 12월 5km"]
)
def test_거리와_시각은_그대로_둔다(text):
    assert mask(text) == text


def wanted(distance_km=None, flat=None, toilet=None):
    return Wanted(distance_km=distance_km, flat=flat, toilet=toilet)


def test_말한_것만_남긴다():
    assert understand(wanted(5, True, True)) == wanted(5, True, True)
    assert understand(wanted(toilet=False)) == wanted(toilet=False)


def test_모두_비면_알아듣지_못한_것이다():
    assert understand(wanted()) is None


@pytest.mark.parametrize("km", [2, 10, 2.04, 1.96, 10.04])
def test_소수_첫째_자리로_반올림한_뒤_범위를_본다(km):
    assert understand(wanted(km, True)).distance_km == round(km, 1)


@pytest.mark.parametrize("km", [1.9, 10.1, 0, -5, 21.1, 1e308])
def test_범위_밖이면_고치지_않고_알아듣지_못한_것으로_본다(km):
    assert understand(wanted(km, True)) is None
