import { beforeEach, describe, expect, test, vi } from 'vitest'

const KEY = 'roundy.session'
const LOGIN = { access_token: 'token-a', token_type: 'bearer', expires_in: 3600 }

/** 새로고침한 것처럼 모듈을 처음부터 다시 부른다. */
async function reload() {
  vi.resetModules()
  return import('./session.js')
}

function save(value) {
  localStorage.setItem(KEY, typeof value === 'string' ? value : JSON.stringify(value))
}

function fromOtherTab(value, key = KEY) {
  if (value) save(value)
  else localStorage.clear()
  window.dispatchEvent(new StorageEvent('storage', { key }))
}

const later = () => Date.now() + 60_000

let session
beforeEach(async () => {
  session = await reload()
})

describe('저장과 새로고침', () => {
  test('새로고침해도 로그인이 유지된다', async () => {
    session.startSession(LOGIN)
    const again = await reload()
    expect(again.getSession().token).toBe('token-a')
  })

  test('토큰과 만료 시각만 저장한다', () => {
    session.startSession({ ...LOGIN, email: 'runner@example.com' })
    const saved = JSON.parse(localStorage.getItem(KEY))
    expect(Object.keys(saved).sort()).toEqual(['expiresAt', 'token'])
    expect(saved.expiresAt).toBeGreaterThan(Date.now() + 3_590_000)
    expect(saved.expiresAt).toBeLessThanOrEqual(Date.now() + 3_600_000)
  })

  test('만료된 값은 로그아웃으로 보고 지운다', async () => {
    save({ token: 'old', expiresAt: Date.now() - 1 })
    const again = await reload()
    expect(again.getSession()).toBeNull()
    expect(localStorage.getItem(KEY)).toBeNull()
  })

  test.each(['{', 'null', '{"token":1}', '{"token":"a"}', '[]'])(
    '깨진 값 %s은 로그아웃으로 본다',
    async (value) => {
      save(value)
      const again = await reload()
      expect(again.getSession()).toBeNull()
    },
  )

  test('저장할 수 없는 브라우저에서도 이 탭에서는 로그인된다', async () => {
    const blocked = () => {
      throw new DOMException('막힘', 'SecurityError')
    }
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(blocked)
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(blocked)
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(blocked)
    const again = await reload()
    again.startSession(LOGIN)
    expect(again.getSession().token).toBe('token-a')
    again.endSession('logout')
    expect(again.getSession()).toBeNull()
  })
})

describe('끝내기', () => {
  test('끝내면 저장한 값을 지우고 이유를 남긴다', () => {
    session.startSession(LOGIN)
    session.endSession('logout')
    expect(session.getSession()).toBeNull()
    expect(session.getEndReason()).toBe('logout')
    expect(localStorage.getItem(KEY)).toBeNull()
  })

  test('다시 로그인하면 끝난 이유가 사라진다', () => {
    session.endSession('expired')
    session.startSession(LOGIN)
    expect(session.getEndReason()).toBeNull()
  })
})

describe('다른 탭', () => {
  test('전 토큰으로 끝내면 새 로그인을 풀지 않는다', () => {
    session.startSession(LOGIN)
    fromOtherTab({ token: 'token-b', expiresAt: later() })
    session.endSession('withdrawn', 'token-a')
    expect(session.getSession().token).toBe('token-b')
    expect(localStorage.getItem(KEY)).toContain('token-b')
  })

  test('신호를 받지 못했어도 다른 탭의 새 로그인을 지우지 않는다', () => {
    session.startSession(LOGIN)
    save({ token: 'token-b', expiresAt: later() })
    session.endSession('expired', 'token-a')
    expect(session.getSession().token).toBe('token-b')
    expect(session.getEndReason()).toBeNull()
    expect(localStorage.getItem(KEY)).toContain('token-b')
  })

  test('뒤로 가기로 되살아난 화면은 저장된 상태를 다시 읽는다', () => {
    session.startSession(LOGIN)
    localStorage.clear()
    const shown = (persisted) =>
      window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted }))
    shown(false)
    expect(session.getSession().token).toBe('token-a')
    shown(true)
    expect(session.getSession()).toBeNull()
  })

  test.each([KEY, null])('로그아웃을 따른다 (key: %s)', (key) => {
    session.startSession(LOGIN)
    fromOtherTab(null, key)
    expect(session.getSession()).toBeNull()
    expect(session.getEndReason()).toBeNull()
  })

  test('로그인을 따른다', () => {
    fromOtherTab({ token: 'token-b', expiresAt: later() })
    expect(session.getSession().token).toBe('token-b')
  })

  test('다른 값이 바뀐 것은 무시한다', () => {
    session.startSession(LOGIN)
    const before = session.getSession()
    fromOtherTab({ token: 'token-b', expiresAt: later() }, 'other')
    expect(session.getSession()).toBe(before)
  })
})
