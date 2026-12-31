"""docs/specs/saved-places.md의 "저장된 장소". 실제 PostgreSQL 임시 DB를 쓴다."""

import asyncio
import logging

import httpx
import pytest

from app.core.config import get_settings
from app.db import saved_places as db
from app.main import app
from tests.helpers import fetch, signup
from tests.juso import ADDRESS, CODE, COORD_KEY, SEARCH_KEY, FakeJuso, results

PLACES = "/users/me/places"
OTHER_ADDRESS = "서울특별시 송파구 올림픽로 435 (신천동)"
# 송파구 안의 다른 곳 (37.5200, 127.1100)
OTHER_SPOT = results([{"entX": "965535.0", "entY": "1946816.0"}])
# 서울시청
CITY_HALL = results([{"entX": "953935.5", "entY": "1952044.1"}])


@pytest.fixture
def fake(members, monkeypatch):
    monkeypatch.setattr(get_settings(), "juso_search_key", SEARCH_KEY)
    monkeypatch.setattr(get_settings(), "juso_coord_key", COORD_KEY)
    fake = FakeJuso()
    app.state.connections.http = fake.client()
    return fake


def save(client, headers, label="집", **part):
    body = {"label": label, "address": ADDRESS, "code": CODE, **part}
    return client.post(PLACES, json=body, headers=headers)


def change(client, headers, id, **body):
    return client.patch(f"{PLACES}/{id}", json=body, headers=headers)


def places(client, headers):
    res = client.get(PLACES, headers=headers)
    assert res.status_code == 200, res.text
    return res.json()["items"]


def labels(client, headers):
    return [place["label"] for place in places(client, headers)]


def error(res):
    return res.status_code, res.json()["detail"]["code"]


def test_좌표를_받아_바꿔서_저장한다(members, fake):
    me = signup(members)
    res = save(members, me, "  집 ")

    assert res.status_code == 201, res.text
    body = res.json()
    assert places(members, me) == [body]
    location = body.pop("location")
    assert location == {
        "lat": pytest.approx(37.5096, abs=1e-5),
        "lng": pytest.approx(127.1028, abs=1e-5),
    }
    assert isinstance(body.pop("id"), int)
    assert body == {"label": "집", "address": ADDRESS}

    [(name, request, form)] = fake.requests
    assert (name, request.method, request.url.query) == ("addrCoordApi.do", "POST", b"")
    assert form == {
        "confmKey": COORD_KEY,
        "resultType": "json",
        "admCd": "1171010200",
        "rnMgtSn": "117103123001",
        "udrtYn": "0",
        "buldMnnm": "300",
        "buldSlno": "0",
    }


def test_저장한_순서로_나온다(members, fake):
    me = signup(members)
    assert places(members, me) == []
    for label in ("집", "회사", "가"):
        save(members, me, label)
    assert labels(members, me) == ["집", "회사", "가"]


def test_요청에_넣은_좌표는_쓰지_않는다(members, fake):
    me = signup(members)
    saved = save(members, me, location={"lat": 37.5, "lng": 127.0}, lat=1, lng=1).json()
    assert saved["location"]["lat"] == pytest.approx(37.5096, abs=1e-5)


def test_6번째는_저장하지_않는다(members, fake):
    me = signup(members)
    for i in range(5):
        assert save(members, me, f"장소{i}").status_code == 201
    assert error(save(members, me, "여섯째")) == (409, "PLACE_LIMIT")
    assert len(places(members, me)) == 5


def test_동시에_보내도_5곳을_넘지_않는다(members, fake):
    me = signup(members)
    for i in range(4):
        save(members, me, f"장소{i}")

    async def send_together():
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            return await asyncio.gather(
                *(
                    client.post(
                        PLACES,
                        json={"label": f"동시{i}", "address": ADDRESS, "code": CODE},
                        headers=me,
                    )
                    for i in range(4)
                )
            )

    codes = sorted(res.status_code for res in asyncio.run(send_together()))
    assert codes == [201, 409, 409, 409]
    assert len(places(members, me)) == 5


def test_이름은_한_회원_안에서만_겹칠_수_없다(members, fake):
    me, other = signup(members), signup(members, email="other@example.com")
    save(members, me, "집")
    assert error(save(members, me, "집")) == (409, "PLACE_LABEL_TAKEN")
    assert save(members, other, "집").status_code == 201
    assert labels(members, me) == labels(members, other) == ["집"]


@pytest.mark.parametrize(
    ("reply", "answer"),
    [
        (CITY_HALL, (400, "OUT_OF_SERVICE_AREA")),
        (results([], total=0), (400, "ADDRESS_NOT_LOCATED")),
        (results(None, total=0), (400, "ADDRESS_NOT_LOCATED")),
        (results([{"entX": "", "entY": ""}]), (400, "ADDRESS_NOT_LOCATED")),
        (results([{"entX": None, "entY": None}]), (400, "ADDRESS_NOT_LOCATED")),
        (results(None, code="E0001"), (503, "EXTERNAL_UNAVAILABLE")),
        # 검색 API에서는 검색어 문제지만 좌표제공 API에서는 다른 뜻이다.
        (results(None, code="E0006"), (503, "EXTERNAL_UNAVAILABLE")),
        (results([{"entX": "모름", "entY": "1"}]), (503, "EXTERNAL_UNAVAILABLE")),
        (results([{"entX": "nan", "entY": "nan"}]), (503, "EXTERNAL_UNAVAILABLE")),
        (httpx.ConnectError("끊김"), (503, "EXTERNAL_UNAVAILABLE")),
        (httpx.Response(200, text="<html>"), (503, "EXTERNAL_UNAVAILABLE")),
    ],
)
def test_쓸_수_있는_좌표가_없으면_저장도_수정도_하지_않는다(members, fake, reply, answer):
    me = signup(members)
    before = save(members, me).json()
    fake.coord = reply
    assert error(save(members, me, "회사")) == answer
    res = change(members, me, before["id"], label="새집", address=OTHER_ADDRESS, code=CODE)
    assert error(res) == answer
    assert places(members, me) == [before]


def test_키가_없으면_부르지_않고_503이다(members, fake, monkeypatch):
    monkeypatch.setattr(get_settings(), "juso_coord_key", "")
    assert error(save(members, signup(members))) == (503, "EXTERNAL_UNAVAILABLE")
    assert fake.requests == []


def test_이름만_고치면_밖의_API를_부르지_않고_세지_않는다(members, fake, redis):
    me = signup(members)
    before = save(members, me).json()
    fake.requests.clear()
    redis.counts["rate:search:testclient"] = {"count": 60, "ttl": 60}

    res = change(members, me, before["id"], label="우리 집")

    assert (res.status_code, res.json()) == (200, {**before, "label": "우리 집"})
    assert places(members, me) == [res.json()]
    assert fake.requests == []


def test_주소를_고치면_좌표도_바뀐다(members, fake):
    me = signup(members)
    before = save(members, me).json()
    fake.coord = OTHER_SPOT

    after = change(members, me, before["id"], address=OTHER_ADDRESS, code=CODE).json()

    assert (after["id"], after["label"], after["address"]) == (before["id"], "집", OTHER_ADDRESS)
    assert after["location"] != before["location"]
    assert places(members, me) == [after]


def test_다른_장소의_이름으로는_고칠_수_없다(members, fake):
    me = signup(members)
    home, _ = save(members, me, "집").json(), save(members, me, "회사")
    assert error(change(members, me, home["id"], label="회사")) == (409, "PLACE_LABEL_TAKEN")
    assert change(members, me, home["id"], label="집").status_code == 200
    assert labels(members, me) == ["집", "회사"]


@pytest.mark.parametrize(
    "body", [{}, {"address": ADDRESS}, {"code": CODE}, {"label": "집", "code": CODE}]
)
def test_고칠_것이_맞지_않으면_422다(members, fake, body):
    me = signup(members)
    id = save(members, me).json()["id"]
    assert change(members, me, id, **body).status_code == 422


WRONG = [
    *({"label": label} for label in ("", "  ", "가" * 21, "우리\n집", "집\0", "\u200b", None)),
    *({"address": address} for address in ("", " ", "가" * 201, "주소\0", None)),
    *(
        {"code": {**CODE, **part}}
        for part in (
            {"adm_cd": "117101020"},
            {"adm_cd": "١١٧١٠١٠٢٠٠"},
            {"rn_mgt_sn": "1171031230011"},
            {"udrt_yn": "2"},
            {"buld_mnnm": -1},
            {"buld_mnnm": 100_000},
            {"buld_slno": None},
        )
    ),
    {"code": None},
]


@pytest.mark.parametrize("part", WRONG)
def test_규칙에_맞지_않으면_422다(members, fake, part):
    me = signup(members)
    assert save(members, me, **part).status_code == 422
    assert places(members, me) == []
    assert fake.requests == []


@pytest.mark.parametrize("label", ["가" * 20, "🏠" * 20, "'; DROP TABLE users; --"[:20]])
def test_쓸_수_있는_이름(members, fake, label):
    me = signup(members)
    assert save(members, me, label).status_code == 201
    assert labels(members, me) == [label]


def test_지우면_다시_저장할_수_있다(members, fake):
    me = signup(members)
    saved = [save(members, me, f"장소{i}").json() for i in range(5)]
    res = members.delete(f"{PLACES}/{saved[0]['id']}", headers=me)
    assert (res.status_code, res.content) == (204, b"")
    assert save(members, me, "장소0").status_code == 201
    assert labels(members, me) == ["장소1", "장소2", "장소3", "장소4", "장소0"]


def test_남의_것과_없는_번호는_똑같이_404다(members, fake):
    me, other = signup(members), signup(members, email="other@example.com")
    theirs = save(members, other).json()
    for send in (
        lambda id: members.delete(f"{PLACES}/{id}", headers=me),
        lambda id: change(members, me, id, label="빼앗기"),
        lambda id: change(members, me, id, address=OTHER_ADDRESS, code=CODE),
    ):
        answers = [send(id) for id in (theirs["id"], 999_999_999)]
        assert [error(res) for res in answers] == [(404, "NOT_FOUND")] * 2
        assert answers[0].json() == answers[1].json()
    assert places(members, other) == [theirs]
    assert places(members, me) == []


@pytest.mark.parametrize("number", ["abc", "0", "9223372036854775808"])
def test_번호_모양이_아니면_422다(members, fake, number):
    me = signup(members)
    assert members.delete(f"{PLACES}/{number}", headers=me).status_code == 422
    assert change(members, me, number, label="집").status_code == 422


def test_로그인하지_않으면_401이다(members, fake):
    for res in (
        members.get(PLACES),
        save(members, {}),
        change(members, {}, 1, label="집"),
        members.delete(f"{PLACES}/1"),
    ):
        assert error(res) == (401, "TOKEN_INVALID")
    assert fake.requests == []


def test_저장과_주소_수정은_검색_횟수에_넣는다(members, fake, redis):
    me = signup(members)
    id = save(members, me).json()["id"]
    assert redis.counts["rate:search:testclient"]["count"] == 1
    redis.counts["rate:search:testclient"]["count"] = 60
    fake.requests.clear()
    assert save(members, me, "회사").status_code == 429
    assert change(members, me, id, address=OTHER_ADDRESS, code=CODE).status_code == 429
    assert fake.requests == []


def test_저장하는_사이에_탈퇴했으면_다시_로그인하라고_한다(members, fake, monkeypatch):
    me = signup(members)
    add = db.add

    async def withdraw_first(engine, *args):
        async with engine.begin() as conn:
            await conn.exec_driver_sql("DELETE FROM users")
        return await add(engine, *args)

    monkeypatch.setattr(db, "add", withdraw_first)
    assert error(save(members, me)) == (401, "TOKEN_INVALID")


def test_탈퇴하면_함께_지워진다(members, fake, temp_db):
    me = signup(members)
    save(members, me)
    members.post("/users/me/withdraw", json={"password": "password1"}, headers=me)
    assert fetch(temp_db[1], "SELECT id FROM saved_places") == []


def test_주소와_키를_남기지_않는다(members, fake, caplog):
    me = signup(members)
    with caplog.at_level(logging.DEBUG):
        save(members, me)
        fake.coord = httpx.ConnectError("올림픽로")
        save(members, me, "회사")
    for secret in ("올림픽로", "117103123001", COORD_KEY, "37.50"):
        assert secret not in caplog.text
