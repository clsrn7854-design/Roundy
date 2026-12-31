"""모든 API가 함께 쓰는 오류 응답. 모양은 docs/specs/api.md의 "공통 규칙"에 있다."""

import logging

from fastapi import HTTPException, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from sqlalchemy.exc import DBAPIError

logger = logging.getLogger(__name__)


class ApiError(HTTPException):
    """화면은 code로 상황을 구분하고 message를 그대로 보여준다."""

    def __init__(self, status: int, code: str, message: str, headers: dict[str, str] | None = None):
        super().__init__(status, {"code": code, "message": message}, headers)


async def validation_error(request: Request, exc: RequestValidationError) -> JSONResponse:
    """FastAPI 기본 형식에서 입력값을 뺀다. 비밀번호가 응답으로 되돌아가는 것을 막는다."""
    errors = [
        {name: value for name, value in error.items() if name not in ("input", "ctx")}
        for error in exc.errors()
    ]
    return JSONResponse({"detail": jsonable_encoder(errors)}, status_code=422)


async def database_error(request: Request, exc: DBAPIError) -> JSONResponse:
    """PostgreSQL의 오류 글에는 저장하려던 행(이메일, 해시)이 들어 있어서 종류만 남긴다."""
    logger.error("DB 오류: %s %s, %s", request.method, request.url.path, type(exc.orig).__name__)
    detail = {"code": "INTERNAL_ERROR", "message": "문제가 생겼어요. 잠시 후 다시 시도해 주세요."}
    return JSONResponse({"detail": detail}, status_code=500)
