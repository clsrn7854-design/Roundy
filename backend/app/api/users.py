from fastapi import APIRouter, Depends, Request

from app.api.deps import CurrentUser, limit_auth, token_invalid
from app.core.errors import ApiError
from app.core.security import verify_password
from app.db import users
from app.db.users import User
from app.schemas.members import MeOut, PreferencesIn, PreferencesOut, WithdrawIn

router = APIRouter(prefix="/users/me")


def _preferences(user: User) -> PreferencesOut:
    distance = user.pref_distance_km
    return PreferencesOut(
        # DB의 real은 3.3을 3.2999…로 돌려준다.
        distance_km=None if distance is None else round(distance, 1),
        flat=user.pref_flat,
        pace_sec_per_km=user.pace_sec_per_km,
    )


@router.get("")
async def get_me(user: CurrentUser) -> MeOut:
    return MeOut(
        id=user.id, email=user.email, nickname=user.nickname, preferences=_preferences(user)
    )


@router.patch("/preferences")
async def patch_preferences(
    request: Request, user: CurrentUser, body: PreferencesIn
) -> PreferencesOut:
    updated = await users.update_preferences(
        request.app.state.connections.postgres, user.id, body.model_dump(exclude_unset=True)
    )
    if updated is None:
        raise token_invalid()
    return _preferences(updated)


@router.post("/withdraw", status_code=204, dependencies=[Depends(limit_auth)])
async def withdraw(request: Request, user: CurrentUser, body: WithdrawIn) -> None:
    if not await verify_password(body.password, user.password_hash):
        # 401이면 화면이 로그인이 만료된 것으로 본다.
        raise ApiError(403, "PASSWORD_MISMATCH", "비밀번호가 맞지 않아요.")
    await users.delete_user(request.app.state.connections.postgres, user.id)
