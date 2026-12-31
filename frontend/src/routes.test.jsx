import { act, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, test } from 'vitest'
import { endSession } from './lib/session.js'
import { fakeApi, logIn, ME, renderApp } from './test/helpers.jsx'

const EXPIRED_NOTICE = '로그인이 만료됐어요. 다시 로그인하면 보던 화면으로 돌아가요.'

const heading = (name) => screen.findByRole('heading', { level: 1, name })
const path = (router) => router.state.location.pathname

beforeEach(() => {
  fakeApi({ 'GET /users/me': { body: ME } })
})

describe('지도 화면', () => {
  test('로그인 전에는 로그인 링크가 있다', async () => {
    renderApp('/')
    await userEvent.click(screen.getByRole('link', { name: '로그인' }))
    await heading('로그인')
    expect(document.title).toBe('로그인 | Roundy')
  })

  test('로그인하면 마이페이지 링크로 바뀐다', async () => {
    renderApp('/')
    expect(document.title).toBe('Roundy')
    act(() => logIn())
    expect(screen.queryByRole('link', { name: '로그인' })).toBeNull()
    await userEvent.click(screen.getByRole('link', { name: '마이페이지' }))
    await heading('마이페이지')
  })

  test('안내는 한 번만 보여주고 이동 정보에서 지운다', async () => {
    const router = renderApp({ pathname: '/', state: { notice: '안내예요.' } })
    expect((await screen.findByRole('status')).textContent).toBe('안내예요.')
    expect(router.state.location.state).toBeNull()
  })
})

describe('화면을 옮길 때의 커서', () => {
  const focused = (name) =>
    waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1, name })),
    )

  test('링크로 옮기면 새 화면의 제목으로 간다', async () => {
    renderApp('/login')
    await userEvent.click(screen.getByRole('link', { name: '회원가입' }))
    await focused('회원가입')
    await userEvent.click(screen.getByRole('link', { name: '뒤로' }))
    await focused('로그인')
  })

  test('로그인해서 지도로 가도 제목으로 간다', async () => {
    renderApp('/login')
    act(() => logIn())
    await focused('Roundy')
  })

  test('처음 열었을 때는 옮기지 않는다', async () => {
    renderApp('/login')
    await heading('로그인')
    expect(document.activeElement).toBe(document.body)
  })
})

describe('로그인이 필요한 화면', () => {
  test('로그인하지 않았으면 만료 안내 없이 로그인으로 보낸다', async () => {
    const router = renderApp('/mypage')
    await heading('로그인')
    expect(router.state.location.state).toEqual({ from: '/mypage' })
    expect(screen.queryByText(EXPIRED_NOTICE)).toBeNull()
  })

  test('보던 중 만료되면 안내와 함께 로그인으로 보낸다', async () => {
    logIn()
    const router = renderApp('/mypage?a=1')
    await heading('마이페이지')
    act(() => endSession('expired'))
    await heading('로그인')
    screen.getByText(EXPIRED_NOTICE)
    expect(router.state.location.state.from).toBe('/mypage?a=1')
  })

  test('로그아웃하면 지도로 가고, 다시 들어오면 로그인으로 보낸다', async () => {
    logIn()
    const router = renderApp('/mypage')
    await heading('마이페이지')
    act(() => endSession('logout'))
    await heading('Roundy')
    expect(path(router)).toBe('/')
    await act(() => router.navigate('/mypage'))
    await heading('로그인')
  })

  test('탈퇴하면 지도에서 안내를 보여준다', async () => {
    logIn()
    renderApp('/mypage')
    await heading('마이페이지')
    act(() => endSession('withdrawn'))
    await heading('Roundy')
    expect(screen.getByRole('status').textContent).toBe('탈퇴했어요. 그동안 고마웠어요.')
  })

  test('다른 탭에서 로그아웃하면 로그인으로 보낸다', async () => {
    logIn()
    renderApp('/mypage')
    await heading('마이페이지')
    localStorage.clear()
    act(() => window.dispatchEvent(new StorageEvent('storage', { key: 'roundy.session' })))
    await heading('로그인')
    expect(screen.queryByText(EXPIRED_NOTICE)).toBeNull()
  })
})

describe('로그인하지 않은 사람의 화면', () => {
  test.each(['/login', '/signup'])('로그인한 채로 %s에 가면 지도로 보낸다', async (entry) => {
    logIn()
    const router = renderApp(entry)
    await heading('Roundy')
    expect(path(router)).toBe('/')
  })

  test('가려던 곳이 있으면 그곳으로 보낸다', async () => {
    logIn()
    renderApp({ pathname: '/login', state: { from: '/mypage' } })
    await heading('마이페이지')
  })
})

test('없는 주소에서 처음으로 돌아갈 수 있다', async () => {
  const router = renderApp('/nothing/here')
  await heading('없는 화면이에요')
  await userEvent.click(screen.getByRole('link', { name: '처음으로' }))
  expect(path(router)).toBe('/')
})
