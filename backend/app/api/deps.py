"""여러 API가 함께 쓰는 의존성."""

from typing import Annotated

from fastapi import Depends, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.core.errors import ApiError
from app.core.rate_limit import seconds_to_wait
from app.core.security import read_token
from app.db.users import User, find_by_id

AUTH_LIMIT = 10
SEARCH_LIMIT = 60
GENERATE_LIMIT = 10
AI_LIMIT = 10

bearer = HTTPBearer(auto_error=False)


async def _limit(request: Request, name: str, limit: int) -> None:
    wait = await seconds_to_wait(
        request.app.state.connections.redis, name, request.client.host, limit
    )
    if wait:
        raise ApiError(
            429,
            "TOO_MANY_REQUESTS",
            "요청이 많아요. 잠시 후 다시 시도해 주세요.",
            {"Retry-After": str(wait)},
        )


async def limit_auth(request: Request) -> None:
    """가입, 로그인, 탈퇴를 합쳐서 IP마다 1분에 10회."""
    await _limit(request, "auth", AUTH_LIMIT)


async def limit_search(request: Request) -> None:
    """출발지 검색, 주소 찾기, 장소 저장을 합쳐서 IP마다 1분에 60회."""
    await _limit(request, "search", SEARCH_LIMIT)


async def limit_generate(request: Request) -> None:
    """코스 생성은 IP마다 1분에 10회."""
    await _limit(request, "generate", GENERATE_LIMIT)


async def limit_parse(request: Request) -> None:
    """문장으로 찾기는 IP마다 1분에 10회."""
    await _limit(request, "ai_parse", AI_LIMIT)


async def limit_explain(request: Request) -> None:
    """추천 이유는 IP마다 1분에 10회. 코스를 찾을 때마다 부르므로 문장과 따로 센다."""
    await _limit(request, "ai_explain", AI_LIMIT)


def token_invalid() -> ApiError:
    return ApiError(401, "TOKEN_INVALID", "다시 로그인해 주세요.", {"WWW-Authenticate": "Bearer"})


async def current_user(
    request: Request,
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)],
) -> User:
    """로그인한 회원. 탈퇴한 회원의 토큰을 거르려고 요청마다 DB에서 찾는다."""
    user_id = credentials and read_token(credentials.credentials)
    user = user_id and await find_by_id(request.app.state.connections.postgres, user_id)
    if not user:
        raise token_invalid()
    return user


CurrentUser = Annotated[User, Depends(current_user)]
