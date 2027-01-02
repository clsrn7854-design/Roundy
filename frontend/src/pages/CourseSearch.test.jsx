import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, test, vi } from 'vitest'
import { loadKakaoMap } from '../lib/kakaoMap.js'
import {
  COURSES,
  deferred,
  failure,
  fakeApi,
  fakeKakao,
  logIn,
  ME,
  REGION,
  renderApp,
} from '../test/helpers.jsx'

const FIND = 'POST /courses/generate'
const LAKE = REGION.start.location
const PARK = { lat: 37.5206, lng: 127.1214 }
const FOUND = { body: { courses: COURSES, suggestion: null } }
const ENTRY = {
  id: 1,
  start: REGION.start,
  conditions: { distance_km: 5, flat: false, toilet: false },
  data: FOUND.body,
  selected: 1,
}

const button = (name) => screen.findByRole('button', { name })
const press = async (name) => userEvent.click(await button(name))
const heading = (name) => screen.findByRole('heading', { level: 2, name })
const RESULTS = '추천 코스 3개를 찾았어요'
const SEARCHING = '코스를 만들고 있어요'
const back = (router) => act(() => router.navigate(-1))
const pressed = () =>
  screen
    .getAllByRole('listitem')
    .map((card) => within(card).queryByRole('button')?.getAttribute('aria-pressed'))
    .filter(Boolean)
const generated = (calls) => calls.filter(({ path }) => path === '/courses/generate')

async function open(replies = { [FIND]: FOUND }, ...entries) {
  const calls = fakeApi(replies)
  const kakao = fakeKakao()
  const router = renderApp(...(entries.length ? entries : ['/']))
  await waitFor(() => expect(kakao.marker).not.toBeNull())
  return { calls, kakao, router }
}

/** 코스를 찾아 결과까지 온 화면. */
async function find(replies) {
  const opened = await open(replies)
  await press('코스 찾기')
  await heading(RESULTS)
  return opened
}

describe('찾기', () => {
  test('출발지와 고른 조건을 그대로 보내고, 1위를 고른 결과를 보여준다', async () => {
    const { calls, kakao } = await open()
    kakao.drag(PARK)
    await press('10km')
    await press('화장실 포함')
    await press('코스 찾기')
    await heading(RESULTS)
    expect(generated(calls).map(({ body }) => body)).toEqual([
      { start: PARK, distance_km: 10, flat: false, toilet: true },
    ])
    expect(pressed()).toEqual(['true', 'false', 'false'])
    await waitFor(() => expect(kakao.shown().lines).toHaveLength(5))
    await button('조건 바꾸기: 지도에서 고른 곳 · 10km · 화장실')
    expect(screen.queryByRole('button', { name: '코스 찾기' })).toBeNull()
  })

  test('찾는 동안 진행을 알리고, 빠르게 두 번 눌러도 한 번만 보낸다', async () => {
    const { promise, resolve } = deferred()
    const { calls, router } = await open({ [FIND]: () => promise })
    await userEvent.dblClick(await button('코스 찾기'))
    await heading(SEARCHING)
    expect(generated(calls)).toHaveLength(1)
    await act(async () => resolve(FOUND))
    await heading(RESULTS)
    await back(router)
    await button('코스 찾기')
  })

  test.each([
    ['취소를 누르면', () => press('취소')],
    ['뒤로 가면', (router) => back(router)],
    ['위쪽 줄을 누르면', () => press(/^조건 바꾸기:/)],
  ])('찾는 중에 %s 조건으로 돌아오고 늦은 답은 버린다', async (_, leave) => {
    const { promise, resolve } = deferred()
    const { router } = await open({ [FIND]: () => promise })
    await press('코스 찾기')
    await heading(SEARCHING)
    await leave(router)
    await button('코스 찾기')
    await act(async () => resolve(FOUND))
    await button('코스 찾기')
    expect(screen.queryByRole('heading', { name: RESULTS })).toBeNull()
  })

  test('취소하고 다시 찾으면 앞 요청의 답이 새 결과를 덮지 않는다', async () => {
    const first = deferred()
    const replies = [first.promise, FOUND]
    await open({ [FIND]: () => replies.shift() })
    await press('코스 찾기')
    await press('취소')
    await press('코스 찾기')
    await heading(RESULTS)
    await act(async () => first.resolve({ body: { courses: [COURSES[2]], suggestion: null } }))
    await heading(RESULTS)
  })

  test('코스 요청은 15초까지 기다린다', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout')
    await find()
    expect(timeout.mock.calls.filter(([ms]) => ms === 15_000)).toHaveLength(1)
  })

  test.each([
    [
      '429',
      failure(429, 'TOO_MANY_REQUESTS', '많아요', { 'Retry-After': '42' }),
      '요청이 많아요. 42초 후 다시 시도해 주세요.',
    ],
    ['503', failure(503, 'COURSES_UNAVAILABLE', '오래 걸리고 있어요.'), '오래 걸리고 있어요.'],
    [
      '연결 실패',
      () => {
        throw new TypeError('Failed to fetch')
      },
      '서버에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.',
    ],
  ])('%s면 이유를 보여주고 같은 조건으로 다시 찾는다', async (_, reply, message) => {
    let answer = reply
    const { calls } = await open({
      [FIND]: (call) => (typeof answer === 'function' ? answer(call) : answer),
    })
    await press('3km')
    await press('코스 찾기')
    await heading(message)
    answer = FOUND
    await press('다시 시도')
    await heading(RESULTS)
    expect(generated(calls).map(({ body }) => body.distance_km)).toEqual([3, 3])
  })

  test('실패한 뒤 조건 바꾸기를 누르면 고른 조건이 남아 있다', async () => {
    await open({ [FIND]: failure(400, 'OUT_OF_SERVICE_AREA', '지역 밖이에요') })
    await press('3km')
    await press('코스 찾기')
    await heading('지역 밖이에요')
    expect(screen.queryByRole('button', { name: '다시 시도' })).toBeNull()
    await press('조건 바꾸기')
    expect((await button('3km')).getAttribute('aria-pressed')).toBe('true')
  })

  test('찾기를 누르면 되돌리기 안내가 사라진다', async () => {
    const { kakao } = await open()
    kakao.drag(PARK)
    await button('되돌리기')
    await press('코스 찾기')
    await heading(RESULTS)
    expect(screen.queryByRole('button', { name: '되돌리기' })).toBeNull()
  })
})

describe('결과', () => {
  test('카드나 지도의 번호를 고르면 그 코스로 바뀐다', async () => {
    const { kakao } = await find()
    await press('2위 한강 왕복 · 서쪽')
    await waitFor(() => expect(pressed()).toEqual(['false', 'true', 'false']))
    expect(kakao.map.bounds.points).toContainEqual({ lat: 37.519, lng: 127.075 })
    const third = kakao.shown().marks.find(({ text }) => text === '3')
    await userEvent.click(third.content)
    await waitFor(() => expect(pressed()).toEqual(['false', 'false', 'true']))
  })

  test('보는 동안에는 핀을 끌 수 없고, 뒤로 가면 다시 고를 수 있다', async () => {
    const { kakao, router } = await find()
    expect(kakao.marker.draggable).toBe(false)
    kakao.drag(PARK)
    expect(kakao.marker.position).toEqual(LAKE)
    await press('3위 성내천 순환')
    await back(router)
    await button('코스 찾기')
    expect(kakao.shown().marks).toEqual([])
    expect(kakao.map).toMatchObject({ center: LAKE, level: 5 })
    kakao.drag(PARK)
    await button('출발지 지도에서 고른 곳 바꾸기')
  })

  test('위쪽 줄을 빠르게 두 번 눌러도 사이트를 떠나지 않는다', async () => {
    const { router } = await open({ [FIND]: FOUND }, '/nowhere', '/')
    await press('코스 찾기')
    await heading(RESULTS)
    await userEvent.dblClick(await button(/^조건 바꾸기:/))
    await button('코스 찾기')
    expect(router.state.location.pathname).toBe('/')
  })

  test('새로고침하면 다시 요청하지 않고 고르던 카드까지 보여준다', async () => {
    const { calls } = await open(undefined, { pathname: '/', state: { courses: ENTRY } })
    await heading(RESULTS)
    expect(pressed()).toEqual(['false', 'true', 'false'])
    expect(calls).toEqual([])
  })

  test('찾는 중에 새로고침하면 조건 고르기가 나오고 요청하지 않는다', async () => {
    const pending = { ...ENTRY, data: null, selected: 0 }
    const { calls, router } = await open(undefined, { pathname: '/', state: { courses: pending } })
    await button('코스 찾기')
    expect(calls).toEqual([])
    expect(router.state.location.state).toBeNull()
  })

  test('기록이 망가졌으면 조건 고르기가 나온다', async () => {
    await open(undefined, { pathname: '/', state: { courses: { ...ENTRY, selected: 9 } } })
    await button('코스 찾기')
  })

  test('로그인 화면에 갔다가 뒤로 오면 그대로 있다', async () => {
    const { calls, router } = await find()
    await press('2위 한강 왕복 · 서쪽')
    await waitFor(() => expect(pressed()[1]).toBe('true'))
    await userEvent.click(screen.getByRole('link', { name: '로그인' }))
    await screen.findByRole('heading', { level: 1, name: '로그인' })
    await back(router)
    await heading(RESULTS)
    expect(pressed()).toEqual(['false', 'true', 'false'])
    expect(generated(calls)).toHaveLength(1)
  })

  test('출발지를 바꾼 뒤 앞으로 가면 찾을 때의 출발지로 보인다', async () => {
    const { kakao, router } = await find()
    await back(router)
    await button('코스 찾기')
    kakao.drag(PARK)
    await press('10km')
    await act(() => router.navigate(1))
    await button('조건 바꾸기: 석촌호수 · 5km')
    expect(kakao.marker.position).toEqual(LAKE)
    expect(kakao.map.bounds.points[0]).toEqual(LAKE)
    await back(router)
    await button('출발지 지도에서 고른 곳 바꾸기')
    expect(kakao.marker.position).toEqual(PARK)
  })

  test('회원의 페이스로 시간을 계산한다', async () => {
    logIn()
    const preferences = { distance_km: 10, flat: true, pace_sec_per_km: 300 }
    const { calls } = await open({
      [FIND]: FOUND,
      'GET /users/me': { body: { ...ME, preferences } },
    })
    await waitFor(async () =>
      expect((await button('10km')).getAttribute('aria-pressed')).toBe('true'),
    )
    await press('코스 찾기')
    await screen.findByText(/1km 5분 기준/)
    expect(screen.getAllByText('25분')).toHaveLength(2)
    expect(generated(calls)[0].body).toMatchObject({ distance_km: 10, flat: true })
  })

  test('로그인이 만료돼도 지도 화면에서 계속 찾는다', async () => {
    logIn()
    const { router } = await open({
      [FIND]: FOUND,
      'GET /users/me': failure(401, 'TOKEN_INVALID'),
    })
    await screen.findByRole('link', { name: '로그인' })
    await press('코스 찾기')
    await heading(RESULTS)
    expect(router.state.location.pathname).toBe('/')
  })

  test('보는 동안에도 러닝 지수 한 줄이 있다', async () => {
    await find()
    await button(/주의 40.5/)
    expect(document.querySelector('.index-compact')).not.toBeNull()
  })
})

describe('맞는 코스가 없을 때', () => {
  const NONE = (suggestion) => ({ body: { courses: [], suggestion } })
  const RELAXED = { distance_km: 5, flat: false, toilet: false }

  test('제안한 조건으로 다시 찾고, 뒤로 가면 그 조건이 골라져 있다', async () => {
    const replies = [NONE({ message: '있어요.', conditions: RELAXED }), FOUND]
    const { calls, router } = await open({ [FIND]: () => replies.shift() })
    await press('화장실 포함')
    await press('코스 찾기')
    await heading('5km 코스를 찾지 못했어요')
    await press('화장실 조건 빼고 찾기')
    await heading(RESULTS)
    expect(generated(calls)[1].body).toEqual({ start: LAKE, ...RELAXED })
    await back(router)
    expect((await button('화장실 포함')).getAttribute('aria-pressed')).toBe('false')
  })

  test('제안한 거리가 3, 5, 10이 아니어도 직접 입력에 남는다', async () => {
    const conditions = { distance_km: 4.5, flat: false, toilet: false }
    const replies = [NONE({ message: '있어요.', conditions }), FOUND]
    const { router } = await open({ [FIND]: () => replies.shift() })
    await press('코스 찾기')
    await press('4.5km로 찾기')
    await heading(RESULTS)
    await back(router)
    expect((await screen.findByLabelText('직접 입력한 거리 (km)')).value).toBe('4.5')
  })

  test('제안이 없으면 검색 창으로 출발지를 바꾸고, 닫으면 조건 고르기다', async () => {
    const { router } = await open({ [FIND]: NONE(null) }, '/nowhere', '/')
    await press('코스 찾기')
    await press('출발지 바꾸기')
    await screen.findByRole('dialog', { name: '출발지 검색' })
    await press('닫기')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await button('코스 찾기')
    expect(document.activeElement).toBe(await button('출발지 석촌호수 바꾸기'))
    expect(router.state.location.pathname).toBe('/')
  })
})

test('지도를 불러오지 못해도 카드가 나오고, 다시 불러오면 코스를 그린다', async () => {
  fakeApi({ [FIND]: FOUND })
  const kakao = fakeKakao()
  loadKakaoMap.mockRejectedValueOnce(new Error('SDK'))
  renderApp('/')
  await screen.findByText('지도를 불러오지 못했어요')
  await press('코스 찾기')
  await heading(RESULTS)
  await press('다시 불러오기')
  await waitFor(() => expect(kakao.shown().lines).toHaveLength(5))
  expect(document.activeElement).not.toBe(document.body)
})

test('판이 바뀌면 커서가 그 제목으로, 돌아오면 코스 찾기로 간다', async () => {
  const { promise, resolve } = deferred()
  await open({ [FIND]: () => promise })
  await press('코스 찾기')
  expect(document.activeElement).toBe(await heading(SEARCHING))
  await act(async () => resolve(FOUND))
  expect(document.activeElement).toBe(await heading(RESULTS))
  await press(/^조건 바꾸기:/)
  expect(document.activeElement).toBe(await button('코스 찾기'))
})

test('Tab과 Enter만으로 고르고, 찾고, 카드를 바꾸고, 돌아온다', async () => {
  const { calls } = await open()
  const enter = async (name) => {
    const target = await button(name)
    for (let i = 0; i < 30 && document.activeElement !== target; i += 1) await userEvent.tab()
    expect(document.activeElement).toBe(target)
    await userEvent.keyboard('{Enter}')
  }
  await enter('3km')
  await enter('코스 찾기')
  await heading(RESULTS)
  await enter('2위 한강 왕복 · 서쪽')
  await waitFor(() => expect(pressed()).toEqual(['false', 'true', 'false']))
  await enter(/^조건 바꾸기:/)
  await button('코스 찾기')
  expect(generated(calls).map(({ body }) => body.distance_km)).toEqual([3])
})

test('처음 열거나 새로고침했을 때는 커서를 옮기지 않는다', async () => {
  await open(undefined, { pathname: '/', state: { courses: ENTRY } })
  await heading(RESULTS)
  expect(document.activeElement).toBe(document.body)
})

test('PC에서는 거리와 조건이 머리글 안에 있다', async () => {
  vi.spyOn(window, 'matchMedia').mockReturnValue({
    matches: true,
    addEventListener() {},
    removeEventListener() {},
  })
  await open()
  within(screen.getByRole('banner')).getByRole('button', { name: '코스 찾기' })
})
