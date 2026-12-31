"""docs/specs/ai.md의 "추천 이유 만들기". AI의 글이 데이터와 맞는지 검사한다."""

import json
from dataclasses import replace

import pytest

from app.services.reasons import Facts, compare, problem, question

LAKE = Facts(
    place="석촌호수",
    kind="loop",
    laps=2,
    distance_m=4890,
    gain_m=4,
    toilet_count=3,
    parks=("송파나루공원",),
)
RIVER = Facts(
    place="한강",
    kind="out_and_back",
    laps=1,
    distance_m=5040,
    gain_m=31,
    toilet_count=0,
    parks=("잠실한강공원",),
)


def check(text, facts=LAKE, km=5, others=("한강", "탄천")):
    return problem(text, facts, km, others)


@pytest.mark.parametrize(
    "text",
    [
        "오르막이 거의 없고 가까운 화장실이 3곳 있어요.",
        "석촌호수를 두 바퀴 도는 4.9km 코스예요.",
        "석촌호수를 2바퀴 돌고, 오르막은 모두 4m예요.",
        "원하신 5km에 가깝고 화장실이 세 곳 있어요.",
        "5.0km를 채우기 좋은 평지 코스예요.",
        "송파나루공원을 지나는 호숫가 길이에요.",
        "편한 곳에서 물가 가장자리를 따라 돌아요.",
        "4.9 km 동안 화장실 3개를 지나요.",
    ],
)
def test_데이터와_맞는_글은_통과한다(text):
    assert check(text) is None


@pytest.mark.parametrize(
    "text",
    [
        "4.8km 코스예요.",
        "오르막이 5m예요.",
        "화장실이 4곳 있어요.",
        "화장실이 네 곳 있어요.",
        "세 바퀴 도는 코스예요.",
        "3바퀴 도는 코스예요.",
        "30분이면 뛸 수 있어요.",
        "만족도 95% 코스예요.",
        "추천 1위 코스예요.",
        "오 킬로 코스예요.",
        "2.4km를 갔다가 돌아와요.",  # 순환 코스에는 절반이 없다
    ],
)
def test_숫자가_다르거나_근거가_없으면_버린다(text):
    assert check(text) == "number"


@pytest.mark.parametrize(
    "text", ["지나는 공원이 세 곳이에요.", "공원 3곳을 지나요.", "공원을 3개 지나요."]
)
def test_공원_수가_화장실_수와_우연히_같아도_버린다(text):
    assert LAKE.toilet_count == 3
    assert check(text) == "number"
    assert check("송파나루공원을 지나고 화장실이 3곳 있어요.") is None


def test_왕복은_편도_거리를_쓸_수_있다():
    assert check("2.5km를 갔다가 돌아오는 5.0km 코스예요.", RIVER, others=["탄천"]) is None


def test_화장실이_0곳이면_화장실_이야기를_버린다():
    assert check("화장실도 있어서 편해요.", RIVER, others=[]) == "toilet"
    assert check("화장실이 없는 코스예요.", LAKE) == "toilet"


@pytest.mark.parametrize(
    "text",
    [
        "평지라서 편해요.",
        "평탄한 길이에요.",
        "평평해요.",
        "오르막이 거의 없어요.",
        "언덕 없는 길이에요.",
    ],
)
def test_평지가_아니면_평지라는_글을_버린다(text):
    assert check(text) is None
    assert check(text, RIVER, others=[]) == "flat"


def test_비교는_서버가_준_것만_쓸_수_있다():
    text = "셋 중 오르막이 가장 적어요."
    assert check(text) == "comparison"
    least = replace(LAKE, least_gain=True)
    assert check(text, least) is None
    assert check("오르막이 셋 중 제일 적어요.", least) is None
    # 오르막 비교만 줬는데 화장실이나 거리를 비교하면 버린다.
    assert check("화장실이 가장 많아요.", least) == "comparison"
    assert check("화장실이 가장 적어요.", least) == "comparison"
    assert check("가장 짧은 코스예요.", least) == "comparison"
    assert check("다른 코스보다 더 편해요.", least) == "comparison"
    most = replace(LAKE, most_toilets=True)
    assert check("가까운 화장실이 가장 많아요.", most) is None
    assert check("오르막이 가장 적고 화장실이 가장 많아요.", most) == "comparison"


def test_다른_코스의_장소가_섞이면_버린다():
    assert check("한강을 따라 달려요.") == "place"
    # 이 코스가 지나는 공원 이름에 들어 있는 것은 괜찮다.
    mine = replace(LAKE, parks=("잠실한강공원",))
    assert check("잠실한강공원을 지나요.", mine) is None


@pytest.mark.parametrize(
    "text",
    [
        "안전한 길이에요.",
        "조명이 있어요.",
        "밤에도 밝은 길이에요.",
        "야경이 좋아요.",
        "경치가 좋아요.",
        "조용해요.",
        "한적해요.",
        "붐비지 않아요.",
    ],
)
def test_데이터에_없는_말을_버린다(text):
    assert check(text) == "word"


def test_50자까지고_한_줄이다():
    assert check("가" * 50) is None
    assert [check(text) for text in ("가" * 51, "", "좋은 길.\n좋은 길.")] == ["shape"] * 3


def test_혼자_1등일_때만_비교를_넣는다():
    lake, river = compare([LAKE, RIVER])
    assert (lake.least_gain, lake.most_toilets) == (True, True)
    assert (river.least_gain, river.most_toilets) == (False, False)
    # 카드에는 반올림한 값이 보이므로 그 값이 같으면 비교하지 않는다.
    tied = compare([LAKE, replace(LAKE, gain_m=4.3)])
    assert not any(one.least_gain or one.most_toilets for one in tied)
    assert compare([LAKE]) == [LAKE]


def test_근거를_번호와_함께_JSON으로_보낸다():
    sent = json.loads(
        question(compare([LAKE, RIVER]), {"distance_km": 5, "flat": True, "toilet": False})
    )
    assert sent == {
        "고른_조건": {"거리_km": 5, "평지": True, "화장실": False},
        "코스": [
            {
                "번호": 1,
                "장소": "석촌호수",
                "모양": "순환",
                "바퀴": 2,
                "거리_km": 4.9,
                "오르막_m": 4,
                "평지": True,
                "화장실_곳": 3,
                "지나는_공원": ["송파나루공원"],
                "비교": ["오르막이 가장 적음", "화장실이 가장 많음"],
            },
            {
                "번호": 2,
                "장소": "한강",
                "모양": "왕복",
                "편도_km": 2.5,
                "거리_km": 5.0,
                "오르막_m": 31,
                "평지": False,
                "지나는_공원": ["잠실한강공원"],
            },
        ],
    }
