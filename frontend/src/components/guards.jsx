// 로그인 상태에 따라 어디로 보낼지는 모두 여기서 정한다.
// 각 화면은 startSession과 endSession만 부르고 직접 이동하지 않는다. 둘이 겹치면 다른 화면이 잠깐 보인다.
import { useState } from 'react'
import { Navigate, Outlet, useLocation } from 'react-router'
import { getEndReason, useSession } from '../lib/session.js'

/** 로그인해야 볼 수 있는 화면. */
export function RequireLogin() {
  const session = useSession()
  const { pathname, search } = useLocation()
  // 보던 중에 끝났을 때만 이유를 본다. 예전에 로그아웃한 이유가 다음 방문에 영향을 주지 않게 한다.
  const [cameLoggedIn] = useState(session !== null)
  if (session) return <Outlet />

  const from = pathname + search
  switch (cameLoggedIn && getEndReason()) {
    case 'logout':
      return <Navigate to="/" replace />
    case 'withdrawn':
      return <Navigate to="/" replace state={{ notice: '탈퇴했어요. 그동안 고마웠어요.' }} />
    case 'expired':
      return <Navigate to="/login" replace state={{ from, expired: true }} />
    default:
      return <Navigate to="/login" replace state={{ from }} />
  }
}

/** 로그인과 가입 화면. 로그인되면 보던 화면으로 보내고, 맡겨 둔 방문 기록(fromState)도 돌려준다. */
export function GuestOnly() {
  const session = useSession()
  const { state } = useLocation()
  if (!session) return <Outlet />
  return <Navigate to={state?.from ?? '/'} state={state?.fromState} replace />
}
