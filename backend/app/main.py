import asyncio
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy.exc import DBAPIError

from app.api import (
    ai,
    auth,
    conditions,
    courses,
    favorites,
    places,
    region,
    saved_places,
    users,
)
from app.core.config import get_settings
from app.core.errors import database_error, validation_error
from app.core.logs import protect_logs
from app.db.connections import Connections

HEALTH_TIMEOUT_SEC = 3


@asynccontextmanager
async def lifespan(app: FastAPI):
    settings = get_settings()
    settings.check_jwt_secret()
    conns = Connections(settings)
    app.state.connections = conns
    yield
    # 테스트가 app.state.connections를 가짜로 바꿔도 실제 연결은 닫는다.
    await conns.close()


protect_logs()

app = FastAPI(title="Roundy API", lifespan=lifespan)
app.include_router(region.router)
app.include_router(places.router)
app.include_router(conditions.router)
app.include_router(courses.router)
app.include_router(ai.router)
app.include_router(favorites.router)
app.include_router(auth.router)
app.include_router(users.router)
app.include_router(saved_places.router)
app.add_exception_handler(RequestValidationError, validation_error)
app.add_exception_handler(DBAPIError, database_error)

app.add_middleware(
    CORSMiddleware,
    allow_origins=get_settings().cors_origin_list,
    allow_methods=["*"],
    allow_headers=["*"],
    # 다른 주소의 화면은 여기에 적은 응답 헤더만 읽을 수 있다.
    expose_headers=["Retry-After"],
)


async def _check(probe) -> str:
    try:
        await asyncio.wait_for(probe(), timeout=HEALTH_TIMEOUT_SEC)
        return "ok"
    except Exception as e:
        return f"error: {type(e).__name__}"


@app.get("/health")
async def health(request: Request) -> dict:
    conns: Connections = request.app.state.connections
    postgres, redis = await asyncio.gather(_check(conns.check_postgres), _check(conns.check_redis))
    services = {"postgres": postgres, "redis": redis}
    status = "ok" if all(v == "ok" for v in services.values()) else "degraded"
    return {"status": status, "services": services}
