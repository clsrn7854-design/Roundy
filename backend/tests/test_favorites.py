"""docs/specs/course-detail.md의 "즐겨찾기". 실제 PostgreSQL 임시 DB를 쓴다."""

import asyncio
import json
import uuid
from datetime import datetime

import httpx
import pytest

from app.db import favorites as db
from app.main import app
from tests.helpers import fetch, run_sql, signup
from tests.road_map import at

FAVORITES = "/favorites"


def add_course(target, place="탄천", kind="out_and_back", region="songpa", far=(0, 1000)) -> str:
    """(0, 0)에서 far까지 갔다가 돌아오는 코스의 번호."""
    id = str(uuid.uuid4())
    points = [[at(*spot)["lng"], at(*spot)["lat"]] for spot in ((0, 0), far, (0, 0))]
    line = json.dumps({"type": "LineString", "coordinates": points})
    asyncio.run(
        run_sql(
            target,
            "INSERT INTO courses (id, region, route_hash, place, kind, distance_m,"
            " elevation_gain_m, unverified_ratio, geometry)"
            f" VALUES ('{id}', '{region}', '{id}', '{place}', '{kind}', 4889.6, 4.4, 0,"
            f" ST_SetSRID(ST_GeomFromGeoJSON('{line}'), 4326))",
        )
    )
    return id


@pytest.fixture
def target(temp_db):
    return temp_db[1]


def save(client, headers, course_id, name="아침 코스"):
    return client.post(FAVORITES, json={"course_id": course_id, "name": name}, headers=headers)


def names(client, headers):
    res = client.get(FAVORITES, headers=headers)
    assert res.status_code == 200, res.text
    return [item["name"] for item in res.json()["items"]]


def test_저장하면_코스_요약과_함께_돌려준다(members, target):
    me, course = signup(members), add_course(target)

    res = save(members, me, course, "  아침 탄천 ")

    assert res.status_code == 201
    body = res.json()
    assert members.get(FAVORITES, headers=me).json() == {"items": [body]}
    assert isinstance(body.pop("id"), int)
    saved_at = datetime.fromisoformat(body.pop("created_at"))
    assert saved_at.utcoffset().total_seconds() == 9 * 3600
    assert body == {
        "name": "아침 탄천",
        "course": {
            "id": course,
            "place": "탄천",
            "kind": "out_and_back",
            "laps": 1,
            "direction": "n",
            "distance_m": 4890,
            "elevation_gain_m": 4,
        },
    }


def test_목록은_최근에_저장한_순서다(members, target):
    me = signup(members)
    assert names(members, me) == []
    for name in ("하나", "둘", "셋"):
        save(members, me, add_course(target, kind="loop"), name)
    assert names(members, me) == ["셋", "둘", "하나"]


def test_같은_코스는_한_번만_저장한다(members, target):
    me, course = signup(members), add_course(target)
    save(members, me, course, "처음")
    res = save(members, me, course, "다시")
    assert res.status_code == 409
    assert res.json()["detail"] == {
        "code": "ALREADY_FAVORITE",
        "message": "이미 저장한 코스예요.",
    }
    assert names(members, me) == ["처음"]


def test_동시에_보내도_하나만_저장된다(members, target):
    me, course = signup(members), add_course(target)

    async def send_together():
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            body = {"course_id": course, "name": "동시"}
            return await asyncio.gather(
                *(client.post(FAVORITES, json=body, headers=me) for _ in range(5))
            )

    codes = sorted(res.status_code for res in asyncio.run(send_together()))
    assert codes == [201, 409, 409, 409, 409]
    assert names(members, me) == ["동시"]


def test_다른_회원은_같은_코스를_따로_저장하고_서로_보지_못한다(members, target):
    me, other = signup(members), signup(members, email="other@example.com")
    course = add_course(target)
    assert save(members, me, course, "내 코스").status_code == 201
    assert save(members, other, course, "남의 코스").status_code == 201
    assert names(members, me) == ["내 코스"]
    assert names(members, other) == ["남의 코스"]


def test_없는_코스와_다른_지역의_코스는_404다(members, target):
    me = signup(members)
    for course in (str(uuid.uuid4()), add_course(target, region="gwangju")):
        res = save(members, me, course)
        assert res.status_code == 404
        assert res.json()["detail"]["code"] == "NOT_FOUND"
    assert names(members, me) == []


@pytest.mark.parametrize("name", ["", "   ", "가" * 31, "아침\n코스", "아침\0코스", "\u200b", None])
def test_이름이_규칙에_맞지_않으면_422다(members, target, name):
    me = signup(members)
    assert save(members, me, add_course(target), name).status_code == 422
    assert names(members, me) == []


@pytest.mark.parametrize("name", ["가" * 30, "🏃" * 30, "'; DROP TABLE users; --"])
def test_쓸_수_있는_이름(members, target, name):
    me = signup(members)
    assert save(members, me, add_course(target), name).status_code == 201
    assert names(members, me) == [name]


def test_지운다(members, target):
    me = signup(members)
    keep, drop = (save(members, me, add_course(target), name).json() for name in ("남길", "지울"))
    res = members.delete(f"{FAVORITES}/{drop['id']}", headers=me)
    assert (res.status_code, res.content) == (204, b"")
    assert names(members, me) == [keep["name"]]
    # 코스는 다른 회원도 쓰므로 남는다.
    assert len(fetch(target, "SELECT id FROM courses")) == 2


def test_남의_것과_없는_번호는_똑같이_404다(members, target):
    me, other = signup(members), signup(members, email="other@example.com")
    theirs = save(members, other, add_course(target)).json()["id"]
    answers = [
        members.delete(f"{FAVORITES}/{number}", headers=me) for number in (theirs, 999_999_999)
    ]
    assert [res.status_code for res in answers] == [404, 404]
    assert answers[0].json() == answers[1].json()
    assert answers[0].json()["detail"]["code"] == "NOT_FOUND"
    assert len(names(members, other)) == 1


@pytest.mark.parametrize("number", ["abc", "9223372036854775808"])
def test_번호_모양이_아니면_422다(members, number):
    assert members.delete(f"{FAVORITES}/{number}", headers=signup(members)).status_code == 422


def test_로그인하지_않으면_401이다(members, target):
    course = add_course(target)
    for res in (
        members.get(FAVORITES),
        save(members, {}, course),
        members.delete(f"{FAVORITES}/1"),
    ):
        assert res.status_code == 401
        assert res.json()["detail"]["code"] == "TOKEN_INVALID"


def test_저장하는_사이에_탈퇴했으면_다시_로그인하라고_한다(members, target, monkeypatch):
    me, course = signup(members), add_course(target)
    add = db.add

    async def withdraw_first(engine, region, user_id, course_id, name):
        async with engine.begin() as conn:
            await conn.exec_driver_sql("DELETE FROM users")
        return await add(engine, region, user_id, course_id, name)

    monkeypatch.setattr(db, "add", withdraw_first)
    res = save(members, me, course)
    assert res.status_code == 401
    assert res.json()["detail"]["code"] == "TOKEN_INVALID"
