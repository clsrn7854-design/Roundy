"""docs/specs/members.md의 가입과 로그인. 실제 PostgreSQL 임시 DB를 쓴다."""

import asyncio
import json
import logging

import httpx
import pytest
from fastapi.testclient import TestClient

from app.core import security
from app.core.security import read_token
from app.db import users
from app.main import app
from tests.helpers import fetch, signup

SIGNUP = {"email": "runner@example.com", "password": "password1", "nickname": "러너"}
LOGIN = {"email": "runner@example.com", "password": "password1"}


def test_가입하면_토큰을_받는다(members, temp_db):
    res = members.post("/auth/signup", json=SIGNUP)

    assert res.status_code == 201
    body = res.json()
    assert (body["token_type"], body["expires_in"]) == ("bearer", 3600)
    [user] = fetch(temp_db[1], "SELECT id, nickname FROM users")
    assert read_token(body["access_token"]) == user["id"]
    assert user["nickname"] == "러너"


def test_이메일은_다듬어_저장하고_대문자로도_로그인한다(members, temp_db):
    signup(members, email=" Runner@Example.COM ")

    assert fetch(temp_db[1], "SELECT email FROM users") == [{"email": "runner@example.com"}]
    res = members.post("/auth/login", json=LOGIN | {"email": "RUNNER@example.com"})
    assert res.status_code == 200
    assert read_token(res.json()["access_token"]) is not None


def test_닉네임은_앞뒤_공백을_지운다(members, temp_db):
    signup(members, nickname="  러너 하나 ")

    assert fetch(temp_db[1], "SELECT nickname FROM users") == [{"nickname": "러너 하나"}]


def test_이미_가입한_이메일은_409(members, temp_db):
    signup(members)

    res = members.post("/auth/signup", json=SIGNUP | {"email": "RUNNER@example.com"})

    assert res.status_code == 409
    assert res.json()["detail"]["code"] == "EMAIL_TAKEN"
    assert len(fetch(temp_db[1], "SELECT id FROM users")) == 1


def test_동시에_가입하면_한_명만_성공한다(members, temp_db):
    async def signup_five_times():
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            tasks = [client.post("/auth/signup", json=SIGNUP) for _ in range(5)]
            return [res.status_code for res in await asyncio.gather(*tasks)]

    assert sorted(asyncio.run(signup_five_times())) == [201, 409, 409, 409, 409]
    assert len(fetch(temp_db[1], "SELECT id FROM users")) == 1


@pytest.mark.parametrize(
    ("field", "value"),
    [
        ("password", "1234567"),
        ("password", "가" * 65),
        ("password", "\ud800" * 8),
        ("password", None),
        ("nickname", "   "),
        ("nickname", "가" * 21),
        ("nickname", "러\u0000너"),
        ("nickname", "러\n너"),
        ("nickname", "러\u2028너"),
        ("nickname", "\u200b"),
        ("nickname", "\ud800"),
        ("email", "a@b"),
        ("email", "a b@c.kr"),
        ("email", "러너@example.com"),
        ("email", "a" * 243 + "@example.com"),
    ],
)
def test_규칙에_맞지_않으면_422(members, temp_db, field, value):
    # json=은 깨진 유니코드를 보내지 못해서 JSON 글을 직접 만든다.
    content = json.dumps(SIGNUP | {field: value})
    res = members.post(
        "/auth/signup", content=content, headers={"Content-Type": "application/json"}
    )

    assert res.status_code == 422
    assert res.json()["detail"][0]["loc"] == ["body", field]
    assert fetch(temp_db[1], "SELECT id FROM users") == []


@pytest.mark.parametrize(
    ("field", "value"),
    [
        ("password", "12345678"),
        ("password", "가" * 64),
        ("password", "        "),
        ("nickname", "가" * 20),
        ("nickname", "🏃\u200d♀️"),
        ("email", "a" * 242 + "@example.com"),
    ],
)
def test_경계값은_가입하고_로그인할_수_있다(members, field, value):
    account = SIGNUP | {field: value}

    signup(members, **account)

    login = {"email": account["email"], "password": account["password"]}
    assert members.post("/auth/login", json=login).status_code == 200


def test_DB에_비밀번호_원문이_없다(members, temp_db):
    signup(members, password="my-secret-password")

    [user] = fetch(temp_db[1], "SELECT * FROM users")
    assert user["password_hash"].startswith("$argon2id$")
    assert "my-secret-password" not in str(user)


def test_로그인_실패는_이유를_구분하지_않는다(members):
    signup(members)

    wrong_password = members.post("/auth/login", json=LOGIN | {"password": "password2"})
    no_such_email = members.post("/auth/login", json=LOGIN | {"email": "nobody@example.com"})

    assert wrong_password.status_code == no_such_email.status_code == 401
    assert wrong_password.json() == no_such_email.json()
    assert wrong_password.json()["detail"]["code"] == "LOGIN_FAILED"


def test_로그인할_때_짧은_비밀번호도_틀린_비밀번호로_답한다(members):
    signup(members)

    res = members.post("/auth/login", json=LOGIN | {"password": "short"})

    assert (res.status_code, res.json()["detail"]["code"]) == (401, "LOGIN_FAILED")


def test_응답과_로그에_비밀번호와_이메일이_없다(members, caplog):
    with caplog.at_level(logging.DEBUG):
        too_short = members.post("/auth/signup", json=SIGNUP | {"password": "SECRET7"})
        missing = members.post("/auth/signup", json={"password": "SECRET-PASSWORD"})
        members.post("/auth/signup", json=SIGNUP | {"password": "SECRET-PASSWORD"})
        members.post("/auth/signup", json=SIGNUP | {"password": "SECRET-PASSWORD"})
        members.post("/auth/login", json=LOGIN | {"password": "SECRET-WRONG"})
        login = members.post("/auth/login", json=LOGIN | {"password": "SECRET-PASSWORD"})

    assert too_short.status_code == missing.status_code == 422
    assert "SECRET" not in too_short.text + missing.text
    assert "SECRET" not in caplog.text
    assert "runner@example.com" not in caplog.text
    assert "$argon2id$" not in caplog.text
    assert login.json()["access_token"] not in caplog.text


def test_DB_오류가_나도_이메일과_해시를_로그에_남기지_않는다(members, monkeypatch, caplog):
    real = users.create_user

    async def broken(engine, email, password_hash, nickname):
        # 입력 검사가 뚫려 DB 제약에 걸린 상황. 대문자 이메일은 CHECK에 걸린다.
        return await real(engine, "LEAKED@example.com", password_hash, nickname)

    monkeypatch.setattr(users, "create_user", broken)

    with caplog.at_level(logging.DEBUG):
        res = members.post("/auth/signup", json=SIGNUP)

    assert res.status_code == 500
    assert res.json()["detail"]["code"] == "INTERNAL_ERROR"
    assert "LEAKED" not in caplog.text + res.text
    assert "$argon2id$" not in caplog.text + res.text
    # 원인을 찾을 수 있게 종류와 주소는 남긴다.
    assert "CheckViolation" in caplog.text
    assert "/auth/signup" in caplog.text


@pytest.fixture
def verify_calls(monkeypatch):
    """비밀번호를 비교한 횟수."""
    calls = []
    real = security._password_hash

    class Counting:
        hash = staticmethod(real.hash)

        def verify(self, password, password_hash):
            calls.append(password_hash)
            return real.verify(password, password_hash)

    monkeypatch.setattr(security, "_password_hash", Counting())
    return calls


def test_없는_이메일로_로그인해도_비밀번호를_비교한다(members, verify_calls):
    members.post("/auth/login", json=LOGIN)

    assert len(verify_calls) == 1


def test_횟수를_넘으면_비밀번호를_비교하지_않는다(members, verify_calls):
    for _ in range(11):
        res = members.post("/auth/login", json=LOGIN)

    assert res.status_code == 429
    assert len(verify_calls) == 10


def test_가입과_로그인을_합쳐_11번째는_429(members):
    signup(members)
    for _ in range(9):
        assert members.post("/auth/login", json=LOGIN).status_code == 200

    res = members.post("/auth/login", json=LOGIN)

    assert res.status_code == 429
    assert res.json()["detail"]["code"] == "TOO_MANY_REQUESTS"
    assert 1 <= int(res.headers["Retry-After"]) <= 60
    other_ip = TestClient(app, client=("2.2.2.2", 1234))
    assert other_ip.post("/auth/login", json=LOGIN).status_code == 200


def test_Redis가_꺼져_있어도_로그인한다(members, redis):
    signup(members)
    redis.broken = True

    assert members.post("/auth/login", json=LOGIN).status_code == 200
