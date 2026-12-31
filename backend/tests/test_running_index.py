"""docs/specs/conditions.md ①의 완료 조건."""

from dataclasses import replace

import pytest

from app.services.running_index import (
    IndexInput,
    air_score,
    calculate_index,
    grade_of,
    pm10_grade,
    pm25_grade,
    rain_score,
    temperature_score,
    wind_score,
)

# 기획서의 계산 예시: 위험 조건에 해당하지 않는 더운 날
HOT_DAY = IndexInput(
    temperature_c=30,
    precipitation="none",
    precipitation_probability=20,
    wind_speed_ms=2,
    pm10=60,
    pm25=50,
)
# 모든 항목이 100점인 날
PERFECT = IndexInput(
    temperature_c=10,
    precipitation="none",
    precipitation_probability=0,
    wind_speed_ms=1,
    pm10=10,
    pm25=5,
)


def test_기획서_예시는_40_5점_주의():
    result = calculate_index(HOT_DAY)
    assert (result.status, result.score, result.grade) == ("scored", 40.5, "caution")
    assert result.reasons == []


@pytest.mark.parametrize(
    ("data", "factors"),
    [
        # 기온 0.35 × 100 = 35, 대기질 0.35 × 70 = 24.5
        (HOT_DAY, ["temperature", "air"]),
        (PERFECT, []),
        # 비 0.2 × 80 = 16, 바람 0.1 × 100 = 10
        (replace(PERFECT, precipitation_probability=70, wind_speed_ms=9), ["rain", "wind"]),
        # 대기질 24.5, 기온 0.35 × 50 = 17.5
        (replace(PERFECT, temperature_c=1.5, pm25=50), ["air", "temperature"]),
        # 바람 60점, 대기질 70점은 60점보다 낮지 않다
        (replace(PERFECT, wind_speed_ms=5, pm10=60), []),
        (replace(HOT_DAY, pm10=None, pm25=None), ["temperature"]),
        (replace(HOT_DAY, precipitation="rain"), []),
        (replace(HOT_DAY, precipitation=None), []),
    ],
)
def test_점수를_낮춘_항목을_많이_깎은_순서로_담는다(data, factors):
    assert calculate_index(data).low_factors == factors


def test_같은_50이라도_pm10이면_54_5점():
    result = calculate_index(replace(HOT_DAY, pm10=50, pm25=None))
    assert (result.score, result.grade) == (54.5, "caution")


@pytest.mark.parametrize(
    ("temperature", "score"),
    [(-10, 0), (-5, 0), (1.5, 50), (8, 100), (15, 100), (22.5, 50), (30, 0), (35, 0)],
)
def test_기온_점수(temperature, score):
    assert temperature_score(temperature) == pytest.approx(score)


@pytest.mark.parametrize(
    ("value", "grade"),
    [
        (0, "good"),
        (30, "good"),
        (31, "normal"),
        (80, "normal"),
        (81, "bad"),
        (150, "bad"),
        (151, "very_bad"),
    ],
)
def test_pm10_등급_경계(value, grade):
    assert pm10_grade(value) == grade


@pytest.mark.parametrize(
    ("value", "grade"),
    [
        (0, "good"),
        (15, "good"),
        (16, "normal"),
        (35, "normal"),
        (36, "bad"),
        (75, "bad"),
        (76, "very_bad"),
    ],
)
def test_pm25_등급_경계(value, grade):
    assert pm25_grade(value) == grade


@pytest.mark.parametrize(
    ("pm10", "pm25", "score"), [(10, 5, 100), (60, 5, 70), (10, 50, 30), (100, 20, 30)]
)
def test_대기질은_나쁜_등급을_쓴다(pm10, pm25, score):
    assert air_score(pm10, pm25) == score


@pytest.mark.parametrize(
    ("probability", "score"), [(0, 100), (29, 100), (30, 50), (60, 50), (61, 20), (100, 20)]
)
def test_강수확률_점수(probability, score):
    assert rain_score(probability) == score


@pytest.mark.parametrize(
    ("speed", "score"), [(0, 100), (3.9, 100), (4, 60), (7.9, 60), (8, 0), (15, 0)]
)
def test_바람_점수(speed, score):
    assert wind_score(speed) == score


@pytest.mark.parametrize(
    ("score", "grade"),
    [
        (100, "good"),
        (80, "good"),
        (79.9, "normal"),
        (60, "normal"),
        (59.9, "caution"),
        (40, "caution"),
        (39.9, "poor"),
        (0, "poor"),
    ],
)
def test_등급_경계(score, grade):
    assert grade_of(score) == grade


@pytest.mark.parametrize(
    ("change", "reasons"),
    [
        ({"precipitation": "rain"}, ["rain"]),
        ({"precipitation": "snow"}, ["snow"]),
        ({"precipitation": "rain_snow"}, ["rain", "snow"]),
        ({"pm10": 151}, ["air_very_bad"]),
        ({"pm25": 76}, ["air_very_bad"]),
        ({"heat_alert": True}, ["heat_alert"]),
        ({"cold_alert": True}, ["cold_alert"]),
        (
            {"precipitation": "snow", "pm25": 80, "cold_alert": True},
            ["snow", "air_very_bad", "cold_alert"],
        ),
    ],
)
def test_위험하면_점수_없이_실내_운동을_권한다(change, reasons):
    result = calculate_index(replace(PERFECT, **change))
    assert (result.status, result.score, result.grade) == ("indoor", None, None)
    assert result.reasons == reasons


def test_기온이_높아도_특보가_없으면_점수를_낸다():
    result = calculate_index(replace(PERFECT, temperature_c=36))
    assert (result.status, result.score) == ("scored", 65.0)


@pytest.mark.parametrize(
    ("missing", "score"),
    [
        # (대기질 10.5 + 강수 20 + 바람 10) / 0.65
        ({"temperature_c": None}, 62.3),
        # (기온 0 + 강수 20 + 바람 10) / 0.65
        ({"pm10": None, "pm25": None}, 46.2),
        # (기온 0 + 대기질 10.5 + 바람 10) / 0.8
        ({"precipitation_probability": None}, 25.6),
        # (기온 0 + 대기질 10.5 + 강수 20) / 0.9
        ({"wind_speed_ms": None}, 33.9),
    ],
)
def test_없는_항목은_빼고_가중치를_다시_나눈다(missing, score):
    assert calculate_index(replace(HOT_DAY, **missing)).score == score


def test_기온과_대기질이_모두_없으면_점수를_내지_않는다():
    result = calculate_index(replace(PERFECT, temperature_c=None, pm10=None, pm25=None))
    assert (result.status, result.score, result.grade) == ("unavailable", None, None)


def test_비나_눈이_오는지_모르면_점수를_내지_않는다():
    result = calculate_index(replace(PERFECT, precipitation=None))
    assert (result.status, result.score, result.grade) == ("unavailable", None, None)


def test_값이_없어도_위험_조건은_먼저_검사한다():
    result = calculate_index(IndexInput(cold_alert=True))
    assert (result.status, result.reasons) == ("indoor", ["cold_alert"])
