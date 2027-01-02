import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, test } from 'vitest'
import { loadKakaoMap } from '../lib/kakaoMap.js'
import {
  COURSES,
  DETAILS,
  failure,
  fakeApi,
  fakeKakao,
  logIn,
  ME,
  REGION,
  renderApp,
} from '../test/helpers.jsx'

const [LAKE, RIVER, STREAM] = COURSES
const FIND = 'POST /courses/generate'
const RESULT = {
  rank: 1,
  score: 71.5,
  reason: LAKE.reason,
  access_m: 12,
  start: REGION.start,
}
const FROM_RESULTS = {
  pathname: '/courses/lake',
  state: { cameFrom: 'courses', name: '석촌호수 3바퀴', result: RESULT },
}

const title = (name) => screen.findByRole('heading', { level: 1, name })
/** 값의 이름과 글. 예: { 거리: '5.0km한 바퀴 1.7km' } */
const values = () =>
  Object.fromEntries(
    [...document.querySelectorAll('dl > div')].map((row) => [
      row.querySelector('dt').textContent,
      [...row.querySelectorAll('dd')].map(({ textContent }) => textContent).join(' / '),
    ]),
  )

let kakao
beforeEach(() => {
  kakao = fakeKakao()
})

async function open(entry, { course = DETAILS[0], ...replies } = {}) {
  const calls = fakeApi({ [`GET /courses/${course.id}`]: { body: course }, ...replies })
  const router = renderApp(entry ?? `/courses/${course.id}`)
  await waitFor(() => expect(document.querySelector('dl')).not.toBeNull())
  return { calls, router }
}

describe('추천 결과에서 열기', () => {
  async function find() {
    const calls = fakeApi({
      [FIND]: { body: { courses: COURSES, suggestion: null } },
      'GET /courses/river': { body: DETAILS[1] },
    })
    const router = renderApp('/')
    await userEvent.click(await screen.findByRole('button', { name: '코스 찾기' }))
    return { calls, router }
  }
  const more = () => screen.findByRole('link', { name: '한강 왕복 · 서쪽 자세히 보기' })
  const generated = (calls) => calls.filter(({ path }) => path === '/courses/generate')

  test('뒤로 가면 다시 찾지 않고 눌렀던 카드로 돌아온다', async () => {
    const { calls, router } = await find()
    await userEvent.click(await more())
    await title('한강 왕복 · 서쪽')
    expect(router.state.location.pathname).toBe('/courses/river')
    await screen.findByText('2위 · 69.0점')

    await userEvent.click(screen.getByRole('button', { name: '추천 코스로' }))
    const link = await more()
    await waitFor(() => expect(document.activeElement).toBe(link))
    const card = within(link.closest('li')).getByRole('button')
    await waitFor(() => expect(card.getAttribute('aria-pressed')).toBe('true'))
    expect(generated(calls)).toHaveLength(1)
  })

  test('뒤로 버튼을 두 번 눌러도 한 번만 간다', async () => {
    const { router } = await find()
    await userEvent.click(await more())
    await title('한강 왕복 · 서쪽')
    await userEvent.dblClick(screen.getByRole('button', { name: '추천 코스로' }))
    await more()
    expect(router.state.location.state.courses.data.courses).toHaveLength(3)
  })
})

describe('보여주는 것', () => {
  test('추천 결과에서 왔으면 순위, 이유, 입구까지와 출발지를 함께 보여준다', async () => {
    await open(FROM_RESULTS)
    await title('석촌호수 3바퀴')
    screen.getByText('1위 · 71.5점')
    expect(values()).toEqual({
      거리: '5.0km / 한 바퀴 1.7km',
      '예상 시간': '33분 / 1km 6분 30초 기준',
      오르막: '19m / 모든 바퀴 합계',
      '추천 이유': LAKE.reason,
      입구까지: '바로 앞 / 코스 거리에 넣지 않았어요',
      화장실: '코스 100m 안에 2곳',
      '길 상태': '모두 확인된 보행로',
      공원: '송파나루공원, 아시아공원',
    })
    await waitFor(() => expect(kakao.marker?.position).toEqual(REGION.start.location))
    expect(document.title).toBe('석촌호수 3바퀴 | Roundy')
  })

  test('주소로 들어오면 출발지마다 다른 값과 핀을 뺀다', async () => {
    await open()
    await title('석촌호수 3바퀴')
    expect(Object.keys(values())).toEqual([
      '거리',
      '예상 시간',
      '오르막',
      '화장실',
      '길 상태',
      '공원',
    ])
    expect(screen.queryByText(/위 · /)).toBeNull()
    await waitFor(() => expect(kakao.shown().areas).toHaveLength(2))
    expect(kakao.marker).toBeNull()
  })

  test.each([
    ['순위', { ...RESULT, rank: '1' }],
    ['출발지', { ...RESULT, start: { name: '집', location: { lat: null, lng: 127 } } }],
    ['이유', { ...RESULT, reason: undefined }],
    ['전체', 'x'],
  ])('방문 기록의 %s가 망가졌으면 주소로 들어온 것처럼 보여준다', async (_, result) => {
    await open({ pathname: '/courses/lake', state: { cameFrom: 'courses', result } })
    expect(Object.keys(values())).not.toContain('추천 이유')
    expect(kakao.marker).toBeNull()
  })

  test('왕복은 한 바퀴를 적지 않고, 확인할 길과 화장실이 없는 것을 알린다', async () => {
    const course = { ...DETAILS[1], toilet_count: 0, toilets: [], unverified_ratio: 0.37 }
    await open(null, { course })
    expect(values()).toMatchObject({
      거리: '5.0km',
      오르막: '9m',
      화장실: '확인된 화장실 없음',
      '길 상태': '보행로 확인 필요 37% / 걸어도 되는 길인지 표시가 없는 자전거도로예요',
    })
  })

  test('1%가 안 되면 확인된 길이고, 이름 있는 공원이 없으면 줄을 뺀다', async () => {
    await open(null, { course: DETAILS[2] })
    expect(DETAILS[2].unverified_ratio).toBe(STREAM.unverified_ratio)
    expect(values()['길 상태']).toBe('모두 확인된 보행로')
    expect(values()).not.toHaveProperty('공원')
    await waitFor(() => expect(kakao.shown().areas).toHaveLength(1))
  })

  test('회원이면 회원의 페이스로 계산한다', async () => {
    logIn()
    const me = { ...ME, preferences: { ...ME.preferences, pace_sec_per_km: 330 } }
    await open(null, { 'GET /users/me': { body: me } })
    await waitFor(() => expect(values()['예상 시간']).toBe('28분 / 1km 5분 30초 기준'))
  })

  test('데이터 출처와 고도의 면책 문장을 적는다', async () => {
    await open()
    const sources = screen.getByRole('region', { name: '데이터 출처' })
    within(sources).getByRole('link', { name: '© OpenStreetMap 기여자 (ODbL)' })
    expect(sources.textContent).toContain(
      'produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved',
    )
    expect(sources.textContent).toContain(
      'Copernicus 프로그램을 맡은 기관은 Copernicus WorldDEM-30의 이용에 대해 어떤 책임도 지지 않습니다.',
    )
  })

  test('지도를 불러오지 못해도 글과 저장 버튼을 쓸 수 있다', async () => {
    loadKakaoMap.mockRejectedValue(new Error('차단'))
    await open()
    await screen.findByText('지도를 불러오지 못했어요')
    await title('석촌호수 3바퀴')
    screen.getByRole('button', { name: '로그인하고 저장' })
  })
})

describe('이동과 실패', () => {
  test('주소로 들어왔으면 뒤로 버튼은 지도로 간다', async () => {
    const { router } = await open()
    await userEvent.click(screen.getByRole('link', { name: '지도로' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/'))
  })

  test('받는 동안에도 넘겨받은 이름을 제목으로 쓴다', async () => {
    fakeApi({ 'GET /courses/lake': () => new Promise(() => {}) })
    renderApp(FROM_RESULTS)
    await title('석촌호수 3바퀴')
    screen.getByText('불러오는 중…')
  })

  test.each([
    ['없는 코스', failure(404, 'NOT_FOUND')],
    ['잘못된 주소', { status: 422, body: { detail: [{ loc: ['path', 'id'] }] } }],
  ])('%s면 다시 찾게 한다', async (_, reply) => {
    fakeApi({ 'GET /courses/lake': reply })
    renderApp('/courses/lake')
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toBe('없거나 지워진 코스예요. 코스를 다시 찾아 주세요.')
    screen.getByRole('link', { name: '코스 찾으러 가기' })
    expect(screen.queryByRole('button', { name: '다시 시도' })).toBeNull()
  })

  test('연결하지 못했으면 다시 시도할 수 있고, 커서는 제목으로 간다', async () => {
    fakeApi({ 'GET /courses/lake': failure(500, 'INTERNAL_ERROR', '문제가 생겼어요.') })
    renderApp('/courses/lake')
    const retry = await screen.findByRole('button', { name: '다시 시도' })
    screen.getByText('문제가 생겼어요.')
    fakeApi({ 'GET /courses/lake': { body: DETAILS[0] } })
    await userEvent.click(retry)
    const heading = await title('석촌호수 3바퀴')
    await waitFor(() => expect(document.activeElement).toBe(heading))
  })

  test('다른 코스로 옮기면 앞 코스가 남지 않는다', async () => {
    const { router } = await open(null, { 'GET /courses/river': { body: DETAILS[1] } })
    await title('석촌호수 3바퀴')
    await act(() => router.navigate('/courses/river'))
    await title('한강 왕복 · 서쪽')
    expect(values()['거리']).toBe('5.0km')
    expect(RIVER.laps).toBe(1)
  })
})
