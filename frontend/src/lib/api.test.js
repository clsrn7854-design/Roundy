import { describe, expect, test, vi } from 'vitest'
import { deferred, failure, fakeApi, logIn } from '../test/helpers.jsx'
import { ApiError, request } from './api.js'
import { endSession, getEndReason, getSession } from './session.js'

const UNREACHABLE = '서버에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.'
const EXPIRED = failure(401, 'TOKEN_INVALID')

function fail(replies, path = '/users/me') {
  fakeApi(replies)
  return request(path).then(
    () => expect.unreachable('실패해야 하는 요청이 성공했다'),
    (error) => error,
  )
}

describe('보내기', () => {
  test('로그인했으면 토큰을, 본문이 있으면 JSON을 보낸다', async () => {
    logIn()
    const calls = fakeApi({ 'PATCH /users/me/preferences': { body: { flat: true } } })
    const answer = await request('/users/me/preferences', { method: 'PATCH', body: { flat: true } })
    expect(answer).toEqual({ flat: true })
    expect(calls[0].body).toEqual({ flat: true })
    expect(calls[0].headers).toEqual({
      Authorization: 'Bearer token-a',
      'Content-Type': 'application/json',
    })
  })

  test('로그인 전에는 토큰을 보내지 않는다', async () => {
    const calls = fakeApi({ 'GET /conditions': { body: {} } })
    await request('/conditions')
    expect(calls[0].headers).toEqual({})
  })

  test('204는 null이다', async () => {
    fakeApi({ 'GET /users/me': { status: 204 } })
    expect(await request('/users/me')).toBeNull()
  })
})

describe('실패', () => {
  test('서버가 준 코드와 문장을 그대로 전한다', async () => {
    const error = await fail({
      'GET /users/me': failure(409, 'EMAIL_TAKEN', '이미 가입한 이메일이에요.'),
    })
    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({
      status: 409,
      code: 'EMAIL_TAKEN',
      message: '이미 가입한 이메일이에요.',
      fields: [],
    })
  })

  test('422는 틀린 칸 이름을 알려준다', async () => {
    const error = await fail({
      'GET /users/me': {
        status: 422,
        body: { detail: [{ loc: ['body', 'nickname'], msg: 'bad', type: 'value_error' }] },
      },
    })
    expect(error.fields).toEqual(['nickname'])
    expect(error.message).toBe('입력한 내용을 확인해 주세요.')
  })

  test('429는 기다릴 초를 알려준다', async () => {
    const message = '요청이 많아요. 잠시 후 다시 시도해 주세요.'
    const withSeconds = await fail({
      'GET /users/me': failure(429, 'TOO_MANY_REQUESTS', message, { 'Retry-After': '42' }),
    })
    expect(withSeconds.message).toBe('요청이 많아요. 42초 후 다시 시도해 주세요.')
    const without = await fail({ 'GET /users/me': failure(429, 'TOO_MANY_REQUESTS', message) })
    expect(without.message).toBe(message)
  })

  test('연결하지 못하거나 읽을 수 없는 답이면 연결 안내를 준다', async () => {
    const offline = await fail({
      'GET /users/me': () => {
        throw new TypeError('Failed to fetch')
      },
    })
    expect(offline.message).toBe(UNREACHABLE)
    const html = await fail({ 'GET /users/me': { status: 500, body: '<html>' } })
    expect(html.message).toBe(UNREACHABLE)
    const empty = await fail({ 'GET /users/me': { status: 502, body: 'null' } })
    expect(empty.message).toBe(UNREACHABLE)
  })

  test('10초 안에 답이 없으면 그만둔다', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(AbortSignal.abort())
    vi.stubGlobal('fetch', async (url, { signal }) => {
      signal.throwIfAborted()
    })
    await expect(request('/users/me')).rejects.toThrow(UNREACHABLE)
    expect(timeout).toHaveBeenCalledWith(10_000)
  })
})

test('오래 걸리는 요청은 기다리는 시간을 따로 정한다', async () => {
  const timeout = vi.spyOn(AbortSignal, 'timeout')
  fakeApi({ 'GET /users/me': { body: {} } })
  await request('/users/me', { timeoutMs: 15_000 })
  expect(timeout).toHaveBeenCalledWith(15_000)
})

describe('로그인 만료', () => {
  test('TOKEN_INVALID면 로그인을 끝낸다', async () => {
    logIn()
    await fail({ 'GET /users/me': EXPIRED })
    expect(getSession()).toBeNull()
    expect(getEndReason()).toBe('expired')
  })

  test('다른 401과 403은 로그인을 끝내지 않는다', async () => {
    logIn()
    await fail({ 'GET /users/me': failure(401, 'LOGIN_FAILED') })
    await fail({ 'GET /users/me': failure(403, 'PASSWORD_MISMATCH') })
    expect(getSession().token).toBe('token-a')
  })

  test('늦게 온 401은 새 로그인을 풀지 않는다', async () => {
    logIn('token-a')
    const { promise, resolve } = deferred()
    fakeApi({ 'GET /users/me': () => promise })
    const late = request('/users/me')
    logIn('token-b')
    resolve(EXPIRED)
    await expect(late).rejects.toMatchObject({ code: 'TOKEN_INVALID' })
    expect(getSession().token).toBe('token-b')
  })

  test('로그아웃한 뒤 늦게 온 401은 끝난 이유를 바꾸지 않는다', async () => {
    logIn('token-a')
    const { promise, resolve } = deferred()
    fakeApi({ 'GET /users/me': () => promise })
    const late = request('/users/me')
    endSession('logout')
    resolve(EXPIRED)
    await expect(late).rejects.toMatchObject({ code: 'TOKEN_INVALID' })
    expect(getEndReason()).toBe('logout')
  })
})
