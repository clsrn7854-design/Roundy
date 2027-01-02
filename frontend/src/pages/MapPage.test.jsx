import { act, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, test, vi } from 'vitest'
import { loadKakaoMap } from '../lib/kakaoMap.js'
import { endSession } from '../lib/session.js'
import {
  CONDITIONS,
  failure,
  fakeApi,
  fakeKakao,
  logIn,
  ME,
  REGION,
  renderApp,
} from '../test/helpers.jsx'

const LAKE = REGION.start.location
const PARK = { lat: 37.5206, lng: 127.1214 }
const MARKET = { lat: 37.4922, lng: 127.1181 }
const OUTSIDE = { lat: 37.5404, lng: 127.0692 }
const OUTSIDE_TEXT = '지금은 시험구에서 출발하는 코스만 찾을 수 있어요.'

const startButton = (name) => screen.findByRole('button', { name: `출발지 ${name} 바꾸기` })
const undoButton = () => screen.queryByRole('button', { name: '되돌리기' })
const status = () => screen.getByRole('status').textContent

/** 지도까지 준비된 화면. 시간은 멈춰 있고 pass로만 흐른다. */
async function openMap(replies) {
  const calls = fakeApi(replies)
  const kakao = fakeKakao()
  vi.useFakeTimers({ shouldAdvanceTime: true })
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  const router = renderApp('/')
  await startButton('석촌호수')
  await waitFor(() => expect(kakao.marker).not.toBeNull())
  return { calls, kakao, user, router }
}

const pass = (ms) => act(() => vi.advanceTimersByTimeAsync(ms))

describe('출발지', () => {
  test('처음에는 지역의 출발지와 경계를 보여주고 그곳의 러닝 지수를 부른다', async () => {
    const { calls, kakao } = await openMap({ 'GET /conditions': { body: CONDITIONS } })
    expect(kakao.marker.position).toEqual(LAKE)
    expect(kakao.map.center).toEqual(LAKE)
    expect(kakao.lines).toHaveLength(1)
    expect(kakao.lines[0][0]).toEqual({ lat: 37.47, lng: 127.07 })
    expect(calls.map(({ search }) => search)).toEqual(['?lat=37.51&lng=127.10'])
  })

  test('지도를 한 번 누르면 0.3초 뒤에 바뀌고 지도는 움직이지 않는다', async () => {
    const { kakao } = await openMap()
    kakao.click(PARK)
    await pass(200)
    await startButton('석촌호수')
    await pass(150)
    await startButton('지도에서 고른 곳')
    expect(kakao.marker.position).toEqual(PARK)
    expect(kakao.map.center).toEqual(LAKE)
    expect(status()).toContain('출발지를 옮겼어요')
  })

  test.each([2, 3])('지도를 빠르게 %i번 누르면 바뀌지 않는다', async (times) => {
    const { kakao } = await openMap()
    for (let i = 0; i < times; i += 1) {
      kakao.click(PARK)
      await pass(100)
    }
    await pass(1000)
    await startButton('석촌호수')
    expect(kakao.marker.position).toEqual(LAKE)
  })

  test('핀을 끌어 놓으면 그 자리가 출발지가 된다', async () => {
    const { kakao } = await openMap()
    kakao.drag(PARK)
    await startButton('지도에서 고른 곳')
    expect(kakao.marker.position).toEqual(PARK)
    expect(undoButton()).not.toBeNull()
  })

  test('되돌리면 바로 앞 출발지로 가고 커서는 출발지 칸으로 간다', async () => {
    const { kakao, user } = await openMap()
    kakao.drag(PARK)
    kakao.drag(MARKET)
    expect(kakao.marker.position).toEqual(MARKET)
    await user.click(undoButton())
    expect(kakao.marker.position).toEqual(PARK)
    expect(kakao.map.center).toEqual(PARK)
    expect(undoButton()).toBeNull()
    expect(document.activeElement).toBe(await startButton('지도에서 고른 곳'))
  })

  test('처음 출발지로 되돌리면 이름도 돌아온다', async () => {
    const { kakao, user } = await openMap()
    kakao.drag(PARK)
    await user.click(undoButton())
    await startButton('석촌호수')
  })

  test('되돌리기는 10초 뒤에 사라지고, 커서가 있으면 남는다', async () => {
    const { kakao } = await openMap()
    kakao.drag(PARK)
    await pass(9000)
    expect(undoButton()).not.toBeNull()
    await pass(1500)
    expect(undoButton()).toBeNull()

    kakao.drag(MARKET)
    act(() => undoButton().focus())
    await pass(30_000)
    expect(undoButton()).not.toBeNull()
    act(() => undoButton().blur())
    await pass(10_500)
    expect(undoButton()).toBeNull()
  })

  test('지역 밖을 누르거나 핀을 밖으로 끌면 그대로 두고 알린다', async () => {
    const { kakao } = await openMap()
    kakao.click(OUTSIDE)
    await pass(350)
    expect(status()).toBe(OUTSIDE_TEXT)
    await startButton('석촌호수')

    kakao.drag(PARK)
    kakao.drag(OUTSIDE)
    expect(kakao.marker.position).toEqual(PARK)
    expect(status()).toBe(OUTSIDE_TEXT)
    await startButton('지도에서 고른 곳')
  })

  test('휴대폰을 돌려 화면 크기가 바뀌어도 보던 곳이 가운데에 있다', async () => {
    const { kakao } = await openMap()
    kakao.pan(MARKET)
    // 카카오맵은 크기가 바뀌면 왼쪽 위를 기준으로 남아서 가운데가 달라지고, 그 신호를 먼저 보낸다.
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(812)
    kakao.pan(PARK)
    kakao.resize(812)
    expect(kakao.map.center).toEqual(MARKET)
  })

  test('마이페이지에 다녀와도 고른 출발지가 남는다', async () => {
    logIn()
    const { kakao, router } = await openMap({ 'GET /users/me': { body: ME } })
    kakao.drag(PARK)
    await act(() => router.navigate('/mypage'))
    await screen.findByRole('heading', { level: 1, name: '마이페이지' })
    await act(() => router.navigate(-1))
    await startButton('지도에서 고른 곳')
    await waitFor(() => expect(kakao.marker.position).toEqual(PARK))
    expect(kakao.map.center).toEqual(PARK)
  })

  test('다른 탭에서 로그아웃하면 처음 출발지로 돌아가고 되돌릴 수 없다', async () => {
    logIn()
    const { kakao } = await openMap({ 'GET /users/me': { body: ME } })
    kakao.drag(PARK)
    kakao.drag(MARKET)
    await startButton('지도에서 고른 곳')
    localStorage.clear()
    act(() => window.dispatchEvent(new StorageEvent('storage', { key: 'roundy.session' })))
    await startButton('석촌호수')
    expect(kakao.marker.position).toEqual(LAKE)
    expect(kakao.map.center).toEqual(LAKE)
    expect(screen.queryByRole('button', { name: '되돌리기' })).toBeNull()
    expect(sessionStorage.getItem('roundy.start')).toBeNull()
  })

  test('이 탭에서 만료되면 고른 출발지가 남는다', async () => {
    logIn()
    const { kakao } = await openMap({ 'GET /users/me': { body: ME } })
    kakao.drag(PARK)
    act(() => endSession('expired'))
    await screen.findByRole('link', { name: '로그인' })
    await startButton('지도에서 고른 곳')
    expect(kakao.marker.position).toEqual(PARK)
    expect(sessionStorage.getItem('roundy.start')).not.toBeNull()
  })

  test('저장된 값이 망가졌으면 처음 출발지로 연다', async () => {
    sessionStorage.setItem('roundy.start', '{')
    await openMap()
  })
})

describe('일부가 실패했을 때', () => {
  test('지도를 불러오지 못해도 출발지와 러닝 지수가 있고, 다시 불러올 수 있다', async () => {
    fakeApi()
    const kakao = fakeKakao()
    loadKakaoMap.mockRejectedValueOnce(new Error('SDK'))
    renderApp('/')
    await screen.findByText('지도를 불러오지 못했어요')
    await startButton('석촌호수')
    await screen.findByText('가볍게 뛰는 편이 좋아요.')

    await userEvent.click(screen.getByRole('button', { name: '다시 불러오기' }))
    await waitFor(() => expect(kakao.marker?.position).toEqual(LAKE))
    await waitFor(() => expect(screen.queryByText('지도를 불러오지 못했어요')).toBeNull())
    expect(document.activeElement).not.toBe(document.body)
  })

  test('지역을 불러오지 못하면 안내와 다시 시도, 로그인만 보여준다', async () => {
    let reply = failure(500, 'INTERNAL_ERROR')
    fakeApi({ 'GET /region': () => reply })
    renderApp('/')
    expect((await screen.findByRole('alert')).textContent).toBe('서버가 준 문장')
    screen.getByRole('link', { name: '로그인' })
    expect(screen.queryByRole('button', { name: /바꾸기/ })).toBeNull()
    expect(screen.queryByText(/러닝 지수/)).toBeNull()

    reply = { body: REGION }
    await userEvent.click(screen.getByRole('button', { name: '다시 시도' }))
    await startButton('석촌호수')
    expect(screen.queryByRole('alert')).toBeNull()
    expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1 }))
  })
})
