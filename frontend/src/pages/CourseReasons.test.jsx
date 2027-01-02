// docs/specs/ai.md의 "화면: 추천 이유"
import { act, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test } from 'vitest'
import {
  COURSES,
  deferred,
  DETAILS,
  failure,
  fakeApi,
  fakeKakao,
  REGION,
  renderApp,
} from '../test/helpers.jsx'

const FIND = 'POST /courses/generate'
const EXPLAIN = 'POST /ai/explain'
const [LAKE, RIVER, STREAM] = COURSES
const BY_AI = '셋 중 오르막이 가장 적고 화장실이 1곳 있어요.'
const NOTE = /추천 이유는 AI가 코스 데이터로 썼어요/
const REASONS = { body: { items: [{ course_id: RIVER.id, reason: BY_AI }] } }

const press = async (name) => userEvent.click(await screen.findByRole('button', { name }))
const asked = (calls) => calls.filter(({ path }) => path === '/ai/explain')
const state = (router) => router.state.location.state.courses

async function find(reply, courses = COURSES) {
  const calls = fakeApi({
    [FIND]: { body: { courses, suggestion: null } },
    [EXPLAIN]: reply,
    [`GET /courses/${RIVER.id}`]: { body: DETAILS[1] },
  })
  const kakao = fakeKakao()
  const router = renderApp('/')
  await waitFor(() => expect(kakao.marker).not.toBeNull())
  await press('코스 찾기')
  await screen.findByRole('heading', { level: 2, name: /^추천 코스|코스를 찾지 못했어요/ })
  return { calls, router, kakao }
}

test('기본 문구를 먼저 보여주고, 답이 오면 그 코스의 글만 바꾼다', async () => {
  const { promise, resolve } = deferred()
  const { calls } = await find(() => promise)
  for (const { reason } of COURSES) screen.getByText(reason)
  expect(screen.queryByText(NOTE)).toBeNull()
  await act(async () => resolve(REASONS))
  await screen.findByText(BY_AI)
  screen.getByText(LAKE.reason)
  screen.getByText(STREAM.reason)
  expect(screen.queryByText(RIVER.reason)).toBeNull()
  screen.getByText(NOTE)
  expect(asked(calls).map(({ body }) => body)).toEqual([
    {
      course_ids: [LAKE.id, RIVER.id, STREAM.id],
      conditions: { distance_km: 5, flat: false, toilet: false },
    },
  ])
})

test.each([
  ['빈 목록이면', { body: { items: [] } }],
  ['오류면', failure(429, 'TOO_MANY_REQUESTS')],
])('%s 기본 문구를 그대로 두고 다시 부르지 않는다', async (_, reply) => {
  const { calls, router } = await find(reply)
  await waitFor(() => expect(state(router).reasons).toEqual({}))
  for (const { reason } of COURSES) screen.getByText(reason)
  expect(screen.queryByText(NOTE)).toBeNull()
  expect(screen.queryByRole('alert')).toBeNull()
  expect(asked(calls)).toHaveLength(1)
})

test('답을 기다리는 동안 고른 카드가 그대로다', async () => {
  const { promise, resolve } = deferred()
  const { router, calls } = await find(() => promise)
  await press(/^3위/)
  await act(async () => resolve(REASONS))
  await screen.findByText(BY_AI)
  expect(state(router).selected).toBe(2)
  await press(/^1위/)
  expect(state(router).selected).toBe(0)
  screen.getByText(BY_AI)
  expect(asked(calls)).toHaveLength(1)
})

test('글이 바뀌어도 사용자가 옮긴 지도를 다시 맞추지 않는다', async () => {
  const { promise, resolve } = deferred()
  const { kakao } = await find(() => promise)
  // 지도는 결과가 화면에 나온 다음에 맞춰진다.
  await waitFor(() => expect(kakao.map.bounds).toBeDefined())
  const { bounds } = kakao.map
  await act(async () => resolve(REASONS))
  await screen.findByText(BY_AI)
  expect(kakao.map.bounds).toBe(bounds)
})

test('상세에도 같은 글이 나오고, 돌아와도 다시 부르지 않는다', async () => {
  const { calls, router } = await find(REASONS)
  await screen.findByText(BY_AI)
  await userEvent.click(screen.getByRole('link', { name: '한강 왕복 · 서쪽 자세히 보기' }))
  await screen.findByText('9m')
  screen.getByText(BY_AI)
  await act(() => router.navigate(-1))
  await screen.findByText(LAKE.reason)
  screen.getByText(BY_AI)
  expect(asked(calls)).toHaveLength(1)
})

test('답이 오기 전에 화면을 떠나면 버리고, 돌아오면 다시 부른다', async () => {
  const first = deferred()
  const replies = [first.promise, REASONS]
  const { calls, router } = await find(() => replies.shift())
  await userEvent.click(screen.getByRole('link', { name: '한강 왕복 · 서쪽 자세히 보기' }))
  await screen.findByText(RIVER.reason)
  await act(async () => first.resolve({ body: { items: [{ course_id: LAKE.id, reason: '늦은 글' }] } }))
  expect(router.state.location.pathname).toBe(`/courses/${RIVER.id}`)
  await act(() => router.navigate(-1))
  await screen.findByText(BY_AI)
  expect(screen.queryByText('늦은 글')).toBeNull()
  expect(asked(calls)).toHaveLength(2)
})

test('상세로 넘어가는 순간에 온 답도 버린다', async () => {
  const { promise, resolve } = deferred()
  const { router } = await find(() => promise)
  const link = screen.getByRole('link', { name: '한강 왕복 · 서쪽 자세히 보기' })
  // 주소는 바뀌었지만 상세를 아직 그리지 않았을 때 답이 온다.
  await act(async () => {
    link.click()
    resolve(REASONS)
    await new Promise((done) => setTimeout(done))
  })
  await screen.findByRole('heading', { level: 1, name: '한강 왕복 · 서쪽' })
  expect(router.state.location.pathname).toBe(`/courses/${RIVER.id}`)
})

test('새로고침하면 바뀐 글을 그대로 보여주고 부르지 않는다', async () => {
  const entry = {
    id: 1,
    start: REGION.start,
    conditions: { distance_km: 5, flat: false, toilet: false },
    data: { courses: [LAKE], suggestion: null },
    selected: 0,
    reasons: { [LAKE.id]: BY_AI },
  }
  const calls = fakeApi({ [EXPLAIN]: REASONS })
  fakeKakao()
  renderApp({ pathname: '/', state: { courses: entry } })
  await screen.findByText(BY_AI)
  screen.getByText(NOTE)
  expect(calls).toEqual([])
})

test('코스가 없으면 부르지 않는다', async () => {
  const { calls } = await find(REASONS, [])
  expect(asked(calls)).toEqual([])
})

test('조건으로 돌아간 뒤에 온 답은 결과를 다시 열지 않는다', async () => {
  const { promise, resolve } = deferred()
  const { router } = await find(() => promise)
  await act(() => router.navigate(-1))
  await screen.findByRole('button', { name: '코스 찾기' })
  await act(async () => resolve(REASONS))
  screen.getByRole('button', { name: '코스 찾기' })
  expect(router.state.location.state).toBeNull()
})
