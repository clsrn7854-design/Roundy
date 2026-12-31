import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import {
  CONDITIONS,
  DETAILS,
  failure,
  fakeApi,
  favorite,
  logIn,
  ME,
  REGION,
  renderApp,
} from '../test/helpers.jsx'

const [LAKE, RIVER] = DETAILS
const ITEMS = [
  favorite(LAKE, { id: 2 }),
  favorite(RIVER, { id: 1, name: '주말 한강', created_at: '2025-12-27T23:30:00+09:00' }),
]

const card = () => screen.findByRole('region', { name: '즐겨찾기 코스' })
const rows = async () =>
  within(await card())
    .queryAllByRole('listitem')
    .map((row) => row.textContent)
const removed = (calls) => calls.filter(({ method }) => method === 'DELETE')
const press = async (name) => userEvent.click(await screen.findByRole('button', { name }))

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-31T12:00:00+09:00'), toFake: ['Date'] })
  logIn()
})

function open(replies) {
  const calls = fakeApi({
    'GET /users/me': { body: ME },
    'GET /favorites': { body: { items: ITEMS } },
    'GET /region': { body: REGION },
    'GET /conditions': { body: CONDITIONS },
    'GET /courses/lake': { body: LAKE },
    ...replies,
  })
  return { calls, router: renderApp('/mypage') }
}

test('받은 순서대로 이름, 코스, 저장한 날을 보여준다. 올해가 아니면 연도도 쓴다', async () => {
  open()
  await screen.findByRole('link', { name: '주말 한강' })
  expect(await rows()).toEqual([
    '아침 호수 두 바퀴석촌호수 3바퀴 · 5.0km · 오르막 19m12월 28일 저장삭제',
    '주말 한강한강 왕복 · 서쪽 · 5.0km · 오르막 9m2025년 12월 27일 저장삭제',
  ])
})

test('이름을 누르면 상세가, 뒤로 가면 마이페이지가 나온다', async () => {
  const { router } = open()
  await userEvent.click(await screen.findByRole('link', { name: '아침 호수 두 바퀴' }))
  await screen.findByRole('heading', { level: 1, name: '석촌호수 3바퀴' })
  expect(router.state.location.pathname).toBe('/courses/lake')
  // 어디서 출발하는지 모르므로 추천 이유와 입구까지는 없다.
  await screen.findByText('모두 확인된 보행로')
  expect(screen.queryByText('입구까지')).toBeNull()
  await press('마이페이지로')
  await screen.findByRole('heading', { level: 1, name: '마이페이지' })
})

test('저장한 코스가 없으면 코스를 찾으러 가게 하고, 러닝 지수는 부르지 않는다', async () => {
  const { calls } = open({ 'GET /favorites': { body: { items: [] } } })
  await screen.findByText('저장한 코스가 없어요')
  const link = screen.getByRole('link', { name: '코스 찾으러 가기' })
  expect(link.getAttribute('href')).toBe('/')
  expect(calls.map(({ path }) => path)).not.toContain('/conditions')
})

test('러닝 지수는 코스가 여러 개여도 마지막 출발지로 한 번만 부른다', async () => {
  const start = { name: '올림픽공원', location: { lat: 37.5206, lng: 127.1214 } }
  sessionStorage.setItem('roundy.start', JSON.stringify(start))
  const { calls } = open()
  await screen.findByText('올림픽공원 기준 · 주의 40.5 · 30°C')
  const asked = calls.filter(({ path }) => path === '/conditions')
  expect(asked.map(({ search }) => search)).toEqual(['?lat=37.52&lng=127.12'])
})

test.each(['GET /region', 'GET /conditions'])('%s가 실패해도 목록이 보인다', async (name) => {
  open({ [name]: failure(503, 'UNAVAILABLE') })
  await screen.findByText('러닝 지수를 불러오지 못했어요')
  expect(await rows()).toHaveLength(2)
})

test('목록을 불러오지 못해도 선호 조건을 쓸 수 있고, 다시 부를 수 있다', async () => {
  let reply = failure(500, 'INTERNAL_ERROR', '문제가 생겼어요.')
  open({ 'GET /favorites': () => reply })
  const retry = await within(await card()).findByRole('button', { name: '다시 시도' })
  screen.getByText('문제가 생겼어요.')
  screen.getByRole('button', { name: '평지 위주' })
  screen.getByText('runner@example.com')
  reply = { body: { items: ITEMS } }
  await userEvent.click(retry)
  await screen.findByRole('link', { name: '주말 한강' })
  expect(document.activeElement).toBe(screen.getByRole('heading', { name: '즐겨찾기 코스' }))
})

test('확인 창에서 취소하면 그대로 두고, 삭제하면 그 줄만 없앤다', async () => {
  const { calls } = open({ 'DELETE /favorites/2': { status: 204 } })
  await press('아침 호수 두 바퀴 삭제')
  await screen.findByRole('dialog', { name: '“아침 호수 두 바퀴”를 즐겨찾기에서 지울까요?' })
  await press('취소')
  expect(removed(calls)).toEqual([])
  expect(await rows()).toHaveLength(2)
  expect(document.activeElement).toBe(
    screen.getByRole('button', { name: '아침 호수 두 바퀴 삭제' }),
  )

  await press('아침 호수 두 바퀴 삭제')
  await press('삭제')
  await screen.findByText('“아침 호수 두 바퀴”를 지웠어요')
  expect(removed(calls)).toHaveLength(1)
  expect((await rows()).map((text) => text.slice(0, 5))).toEqual(['주말 한강'])
  expect(screen.queryByRole('dialog')).toBeNull()
  await waitFor(() =>
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: '즐겨찾기 코스' })),
  )
})

test('다른 탭에서 이미 지웠으면 지운 것으로 본다', async () => {
  open({ 'DELETE /favorites/1': failure(404, 'NOT_FOUND') })
  await press('주말 한강 삭제')
  await press('삭제')
  await screen.findByText('“주말 한강”을 지웠어요')
  expect(await rows()).toHaveLength(1)
})

test('지우지 못하면 창 안에 이유를 보여주고 줄은 남는다', async () => {
  open({ 'DELETE /favorites/1': failure(500, 'INTERNAL_ERROR', '문제가 생겼어요.') })
  await press('주말 한강 삭제')
  await press('삭제')
  const dialog = screen.getByRole('dialog')
  expect((await within(dialog).findByRole('alert')).textContent).toBe('문제가 생겼어요.')
  await act(async () => {})
  expect(await rows()).toHaveLength(2)
})

test('마지막 코스를 지우면 빈 목록 안내가 나온다', async () => {
  open({
    'GET /favorites': { body: { items: [ITEMS[1]] } },
    'DELETE /favorites/1': { status: 204 },
  })
  await press('주말 한강 삭제')
  await press('삭제')
  await screen.findByText('저장한 코스가 없어요')
})
