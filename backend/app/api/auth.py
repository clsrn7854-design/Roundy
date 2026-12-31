from fastapi import APIRouter, Depends, Request

from app.api.deps import limit_auth
from app.core.config import get_settings
from app.core.errors import ApiError
from app.core.security import create_token, hash_password, verify_password
from app.db import users
from app.schemas.members import LoginIn, SignupIn, TokenOut

router = APIRouter(prefix="/auth", dependencies=[Depends(limit_auth)])


def _token(user_id: int) -> TokenOut:
    return TokenOut(
        access_token=create_token(user_id), expires_in=get_settings().jwt_expire_minutes * 60
    )


@router.post("/signup", status_code=201)
async def signup(request: Request, body: SignupIn) -> TokenOut:
    password_hash = await hash_password(body.password)
    user_id = await users.create_user(
        request.app.state.connections.postgres, body.email, password_hash, body.nickname
    )
    if user_id is None:
        raise ApiError(409, "EMAIL_TAKEN", "이미 가입한 이메일이에요.")
    return _token(user_id)


@router.post("/login")
async def login(request: Request, body: LoginIn) -> TokenOut:
    user = await users.find_by_email(request.app.state.connections.postgres, body.email)
    # 회원이 없어도 비밀번호를 비교해서 응답 시간을 비슷하게 만든다.
    if not await verify_password(body.password, user and user.password_hash):
        raise ApiError(401, "LOGIN_FAILED", "이메일이나 비밀번호가 맞지 않아요.")
    return _token(user.id)
