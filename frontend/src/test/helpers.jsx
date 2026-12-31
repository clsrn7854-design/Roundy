import { render } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { vi } from 'vitest'
import { startSession } from '../lib/session.js'
import { routes } from '../routes.jsx'

export const TOKEN = { access_token: 'token-a', token_type: 'bearer', expires_in: 3600 }

export const ME = {
  id: 1,
  email: 'runner@example.com',
  nickname: '러너',
  preferences: { distance_km: 5, flat: true, pace_sec_per_km: 390 },
}

export function logIn(token = 'token-a') {
  startSession({ ...TOKEN, access_token: token })
}

/** 답을 원하는 때에 보내고 싶을 때 쓴다. */
export function deferred() {
  let resolve
  const promise = new Promise((done) => {
    resolve = done
  })
  return { promise, resolve }
}

/**
 * fetch를 가짜로 바꾸고, 보낸 요청 목록을 돌려준다.
 * replies는 { 'POST /auth/login': { status, body, headers } } 또는 요청을 받아 답을 돌려주는 함수.
 */
export function fakeApi(replies = {}) {
  const calls = []
  const all = {
    'GET /health': { body: { status: 'ok', services: {} } },
    ...replies,
  }
  vi.stubGlobal('fetch', async (url, { method = 'GET', headers = {}, body } = {}) => {
    const { pathname } = new URL(url)
    const call = { method, path: pathname, headers, body: body && JSON.parse(body) }
    if (pathname !== '/health') calls.push(call)
    const reply = all[`${method} ${pathname}`]
    if (!reply) throw new Error(`정하지 않은 요청: ${method} ${pathname}`)
    const { status = 200, body: answer, headers: extra } = await (typeof reply === 'function'
      ? reply(call)
      : reply)
    return status === 204
      ? new Response(null, { status })
      : new Response(typeof answer === 'string' ? answer : JSON.stringify(answer), {
          status,
          headers: extra,
        })
  })
  return calls
}

/** 서버의 ApiError와 같은 모양의 답. backend/app/core/errors.py */
export function failure(status, code, message = '서버가 준 문장', headers) {
  return { status, body: { detail: { code, message } }, headers }
}

/** 실제 라우트를 메모리에서 띄운다. router로 지금 주소를 확인하고 뒤로 갈 수 있다. */
export function renderApp(...entries) {
  const router = createMemoryRouter(routes, { initialEntries: entries })
  render(<RouterProvider router={router} />)
  return router
}
