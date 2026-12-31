"""docs/specs/members.md의 내 정보, 선호 조건, 탈퇴. 실제 PostgreSQL 임시 DB를 쓴다."""

from datetime import UTC, datetime, timedelta

import pytest

from app.core.security import create_token
from tests.helpers import fetch, signup

ME = "/users/me"
PREFERENCES = "/users/me/preferences"
DEFAULTS = {"distance_km": None, "flat": False, "pace_sec_per_km": 390}


def test_새_회원의_정보(members):
    me = signup(members)

    res = members.get(ME, headers=me)

    assert res.status_code == 200
    body = res.json()
    assert isinstance(body.pop("id"), int)
    assert body == {"email": "runner@example.com", "nickname": "러너", "preferences": DEFAULTS}


@pytest.mark.parametrize(
    "header",
    [
        None,
        "Bearer abc",
        "Basic abc",
        "Bearer ",
        "Bearer " + create_token(1, now=datetime.now(UTC) - timedelta(minutes=61)),
        "Bearer " + create_token(999999),
    ],
    ids=["없음", "토큰이 아님", "Basic", "빈 토큰", "만료", "없는 회원"],
)
def test_토큰이_없거나_틀리면_401(members, header):
    headers = {"Authorization": header} if header else {}

    for res in (
        members.get(ME, headers=headers),
        members.patch(PREFERENCES, json={"flat": True}, headers=headers),
    ):
        assert res.status_code == 401
        assert res.json()["detail"]["code"] == "TOKEN_INVALID"
        assert res.headers["WWW-Authenticate"] == "Bearer"


def test_보낸_항목만_바꾼다(members):
    me = signup(members)

    def patch(body):
        res = members.patch(PREFERENCES, json=body, headers=me)
        assert res.status_code == 200, res.text
        return res.json()

    assert patch({}) == DEFAULTS
    # DB의 real은 3.3을 3.2999…로 돌려준다.
    assert patch({"distance_km": 3.3}) == DEFAULTS | {"distance_km": 3.3}
    changed = DEFAULTS | {"distance_km": 3.3, "flat": True}
    assert patch({"flat": True}) == changed
    assert patch({}) == changed
    assert members.get(ME, headers=me).json()["preferences"] == changed
    assert patch({"distance_km": None, "pace_sec_per_km": 300}) == {
        "distance_km": None,
        "flat": True,
        "pace_sec_per_km": 300,
    }


@pytest.mark.parametrize(
    ("name", "values"),
    [("distance_km", [2, 10, 9.9, 2.1]), ("pace_sec_per_km", [180, 900])],
)
def test_경계값은_저장한다(members, name, values):
    me = signup(members)

    for value in values:
        assert members.patch(PREFERENCES, json={name: value}, headers=me).json()[name] == value


@pytest.mark.parametrize(
    "body",
    [
        {"distance_km": 1.9},
        {"distance_km": 10.1},
        {"distance_km": 3.33},
        {"pace_sec_per_km": 179},
        {"pace_sec_per_km": 901},
        {"pace_sec_per_km": 390.5},
        {"pace_sec_per_km": None},
        {"flat": None},
        {"flat": True, "pace_sec_per_km": 0},
    ],
    ids=str,
)
def test_범위를_벗어나면_422(members, body):
    me = signup(members)

    assert members.patch(PREFERENCES, json=body, headers=me).status_code == 422
    assert members.get(ME, headers=me).json()["preferences"] == DEFAULTS


def test_남의_선호_조건은_바뀌지_않는다(members):
    me, other = signup(members), signup(members, email="other@example.com")

    members.patch(PREFERENCES, json={"flat": True}, headers=me)

    assert members.get(ME, headers=other).json()["preferences"] == DEFAULTS


WITHDRAW = "/users/me/withdraw"
POINT = "ST_SetSRID(ST_MakePoint(127.1, 37.5), 4326)"
LINE = "ST_GeomFromText('LINESTRING(127.1 37.5, 127.11 37.51)', 4326)"


def save_records(target, email):
    """장소 하나와 즐겨찾기 하나를 저장한다. 코스는 여러 회원이 함께 쓴다."""
    fetch(
        target,
        "INSERT INTO courses (region, route_hash, place, kind, distance_m, elevation_gain_m,"
        f" unverified_ratio, geometry) VALUES ('songpa', '{'a' * 64}', '한강', 'loop', 5000, 3, 0,"
        f" {LINE}) ON CONFLICT DO NOTHING",
    )
    fetch(
        target,
        "INSERT INTO saved_places (user_id, label, address, location)"
        f" SELECT id, '집', '서울특별시 송파구 올림픽로 300', {POINT} FROM users WHERE email = $1",
        email,
    )
    fetch(
        target,
        "INSERT INTO favorites (user_id, course_id, name)"
        " SELECT u.id, c.id, '아침 코스' FROM users u, courses c WHERE u.email = $1",
        email,
    )


def owners(target, table):
    rows = fetch(target, f"SELECT email FROM {table} t JOIN users u ON u.id = t.user_id")
    return sorted(row["email"] for row in rows)


def test_탈퇴하면_내_기록만_지운다(members, temp_db):
    target = temp_db[1]
    me = signup(members)
    signup(members, email="other@example.com")
    save_records(target, "runner@example.com")
    save_records(target, "other@example.com")
    assert len(owners(target, "saved_places")) == len(owners(target, "favorites")) == 2

    res = members.post(WITHDRAW, json={"password": "password1"}, headers=me)

    assert (res.status_code, res.content) == (204, b"")
    assert fetch(target, "SELECT email FROM users") == [{"email": "other@example.com"}]
    for table in ("saved_places", "favorites"):
        assert fetch(target, f"SELECT count(*) AS n FROM {table}") == [{"n": 1}]
        assert owners(target, table) == ["other@example.com"]
    assert fetch(target, "SELECT count(*) AS n FROM courses") == [{"n": 1}]


def test_탈퇴한_뒤_전_토큰은_401(members):
    me = signup(members)
    members.post(WITHDRAW, json={"password": "password1"}, headers=me)

    assert members.get(ME, headers=me).status_code == 401
    again = members.post(WITHDRAW, json={"password": "password1"}, headers=me)
    assert (again.status_code, again.json()["detail"]["code"]) == (401, "TOKEN_INVALID")


def test_비밀번호가_틀리면_403이고_지우지_않는다(members, temp_db):
    me = signup(members)
    save_records(temp_db[1], "runner@example.com")

    res = members.post(WITHDRAW, json={"password": "password2"}, headers=me)

    assert (res.status_code, res.json()["detail"]["code"]) == (403, "PASSWORD_MISMATCH")
    assert members.get(ME, headers=me).status_code == 200
    assert owners(temp_db[1], "saved_places") == ["runner@example.com"]


def test_탈퇴는_로그인과_비밀번호가_모두_필요하다(members):
    me = signup(members)

    assert members.post(WITHDRAW, json={"password": "password1"}).status_code == 401
    assert members.post(WITHDRAW, json={}, headers=me).status_code == 422
    assert members.get(ME, headers=me).status_code == 200


def test_탈퇴한_이메일로_다시_가입하면_새_회원이다(members):
    old = signup(members)
    old_id = members.get(ME, headers=old).json()["id"]
    members.post(WITHDRAW, json={"password": "password1"}, headers=old)

    new = signup(members)

    assert members.get(ME, headers=new).json()["id"] != old_id
    assert members.get(ME, headers=old).status_code == 401


def test_탈퇴도_횟수에_함께_센다(members):
    me = signup(members)
    for _ in range(9):
        res = members.post(WITHDRAW, json={"password": "password2"}, headers=me)
        assert res.status_code == 403

    # 맞는 비밀번호라도 횟수를 넘으면 처리하지 않는다.
    assert members.post(WITHDRAW, json={"password": "password1"}, headers=me).status_code == 429
    assert members.get(ME, headers=me).status_code == 200
