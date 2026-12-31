import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test } from 'vitest'
import { endSession } from '../lib/session.js'
import {
  COURSES,
  deferred,
  failure,
  fakeApi,
  fakeKakao,
  logIn,
  ME,
  renderApp,
  SAVED_PLACES,
} from '../test/helpers.jsx'

const LIST = 'GET /users/me/places'
const [HOME, OFFICE] = SAVED_PLACES
const dialog = () => screen.queryByRole('dialog', { name: '출발지 검색' })
const shortcuts = () => within(dialog()).queryByRole('list', { name: '저장된 장소' })
const startButton = (name) => screen.findByRole('button', { name: `출발지 ${name} 바꾸기` })
const input = () => screen.getByLabelText('장소 이름이나 주소')

async function openSearch(replies) {
  const calls = fakeApi({
    'GET /users/me': { body: ME },
    [LIST]: { body: { items: SAVED_PLACES } },
    ...replies,
  })
  const router = renderApp('/before', '/')
  await userEvent.click(await startButton('석촌호수'))
  await waitFor(() => expect(dialog()).not.toBeNull())
  return { calls, router }
}

const asked = (calls) => calls.filter(({ path }) => path === '/users/me/places')

test('집을 누르면 출발지, 핀, 지도가 바뀌고 그곳에서 코스를 찾는다', async () => {
  const kakao = fakeKakao()
  logIn()
  const { calls } = await openSearch({
    'POST /courses/generate': { body: { courses: COURSES, suggestion: null } },
  })
  const home = await screen.findByRole('button', { name: `집, ${HOME.address}` })
  expect(home.textContent).toBe('집')
  expect(document.activeElement).toBe(input())
  await userEvent.click(home)
  await waitFor(() => expect(dialog()).toBeNull())
  expect(document.activeElement).toBe(await startButton('집'))
  expect(kakao.marker.position).toEqual(HOME.location)
  expect(kakao.map.center).toEqual(HOME.location)

  await userEvent.click(screen.getByRole('button', { name: /코스 찾기/ }))
  await waitFor(() =>
    expect(calls.find(({ path }) => path === '/courses/generate')?.body.start).toEqual(
      HOME.location,
    ),
  )
})

test('로그인하지 않았으면 부르지 않고 보여주지 않는다', async () => {
  const { calls } = await openSearch()
  expect(asked(calls)).toEqual([])
  expect(dialog().textContent).not.toContain('저장')
})

test('저장한 곳이 없으면 저장하러 가게 한다', async () => {
  logIn()
  const { router } = await openSearch({ [LIST]: { body: { items: [] } } })
  await userEvent.click(await screen.findByRole('link', { name: '집이나 회사 저장하기' }))
  await screen.findByRole('heading', { level: 1, name: '마이페이지' })
  expect(router.state.location.pathname).toBe('/mypage')
})

test('목록이 늦게 와도 커서를 옮기지 않고, 실패해도 검색할 수 있다', async () => {
  logIn()
  const { promise, resolve } = deferred()
  await openSearch({
    [LIST]: () => promise,
    'POST /places/search': { body: { items: [{ ...OFFICE, name: '석촌역' }] } },
  })
  await userEvent.type(input(), '석촌역')
  await act(async () => resolve(failure(500, 'INTERNAL_ERROR')))
  screen.getByText('저장된 장소를 불러오지 못했어요')
  expect(document.activeElement).toBe(input())
  await userEvent.keyboard('{Enter}')
  await screen.findByRole('button', { name: /석촌역/ })
})

test('서비스 지역 밖이 된 장소는 뺀다', async () => {
  logIn()
  const far = { ...OFFICE, location: { lat: 35.16, lng: 126.85 } }
  await openSearch({ [LIST]: { body: { items: [HOME, far] } } })
  await waitFor(() => expect(shortcuts()).not.toBeNull())
  expect(shortcuts().textContent).toBe('집')
})

test('창을 연 채로 만료되면 이 줄만 사라지고 검색은 된다', async () => {
  logIn()
  await openSearch({ [LIST]: failure(401, 'TOKEN_INVALID') })
  await screen.findByRole('link', { name: '로그인', hidden: true })
  expect(dialog()).not.toBeNull()
  expect(dialog().textContent).not.toContain('저장')
  input()

  act(() => logIn('token-b'))
  act(() => endSession('expired'))
  expect(dialog()).not.toBeNull()
})
