"""모든 API에 똑같이 적용하는 오류 모양과 서버 설정."""

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.engine import make_url
from sqlalchemy.exc import DBAPIError

from app.core.config import get_settings
from app.db.connections import Connections
from app.main import app


@pytest.fixture
def client():
    with TestClient(app) as c:
        yield c


def test_422_응답에_입력값을_넣지_않는다(client):
    res = client.get("/conditions?lat=SECRET&lng=127.1")

    assert res.status_code == 422
    assert res.json()["detail"][0]["loc"] == ["query", "lat"]
    assert "SECRET" not in res.text


def test_비밀_키가_짧으면_서버가_켜지지_않는다(monkeypatch):
    monkeypatch.setattr(get_settings(), "jwt_secret_key", "x" * 31)
    with pytest.raises(RuntimeError, match="JWT_SECRET_KEY"), TestClient(app):
        pass


def test_화면이_Retry_After를_읽을_수_있다(client):
    res = client.get("/health", headers={"Origin": "http://localhost:5173"})

    assert "Retry-After" in res.headers["access-control-expose-headers"]


async def test_DB_오류_글에_넣은_값을_숨긴다(temp_db):
    url = make_url(temp_db[1]).set(drivername="postgresql+asyncpg")
    settings = get_settings().model_copy(
        update={"database_url": url.render_as_string(hide_password=False)}
    )
    conns = Connections(settings)
    try:
        with pytest.raises(DBAPIError) as error:
            async with conns.postgres.connect() as conn:
                await conn.execute(
                    text("INSERT INTO nowhere (email) VALUES (:email)"),
                    {"email": "secret@example.com"},
                )
    finally:
        await conns.close()

    assert "secret@example.com" not in str(error.value)
