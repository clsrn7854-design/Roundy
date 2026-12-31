import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test } from 'vitest'
import { deferred, failure, fakeApi, fakeKakao, renderApp } from '../test/helpers.jsx'

const SEARCH = 'POST /places/search'
const PARK = {
  name: '올림픽공원',
  address: '서울 송파구 올림픽로 424',
  location: { lat: 37.5206, lng: 127.1214 },
}
const HOME = { name: '서울 송파구 가락동 100', address: null, location: { lat: 37.4922, lng: 127.1181 } }

const openButton = (name = '석촌호수') =>
  screen.findByRole('button', { name: `출발지 ${name} 바꾸기` })
const dialog = () => screen.queryByRole('dialog', { name: '출발지 검색' })
const input = () => screen.getByLabelText('장소 이름이나 주소')

async function openSearch(reply) {
  const calls = fakeApi(reply ? { [SEARCH]: reply } : {})
  // 앞에 다른 화면이 있어야 뒤로 가기가 두 번 되는지 알 수 있다.
  const router = renderApp('/before', '/')
  await userEvent.click(await openButton())
  await waitFor(() => expect(dialog()).not.toBeNull())
  return { calls, router }
}

const closed = () => waitFor(() => expect(dialog()).toBeNull())

test('결과를 고르면 창이 닫히고 이름과 핀, 지도가 바뀐다', async () => {
  const kakao = fakeKakao()
  const { calls } = await openSearch({ body: { items: [HOME, PARK] } })
  expect(document.activeElement).toBe(input())
  await userEvent.type(input(), '올림픽공원')
  expect(calls).toEqual([])
  await userEvent.keyboard('{Enter}')

  const park = await screen.findByRole('button', { name: /올림픽공원/ })
  expect(park.textContent).toContain(PARK.address)
  expect(calls.map(({ body }) => body)).toEqual([{ query: '올림픽공원' }])

  await userEvent.click(park)
  await closed()
  expect(document.activeElement).toBe(await openButton('올림픽공원'))
  expect(kakao.marker.position).toEqual(PARK.location)
  expect(kakao.map.center).toEqual(PARK.location)
  expect(screen.queryByRole('button', { name: '되돌리기' })).toBeNull()
})

test('뒤로 가기를 누르면 검색 창만 닫힌다', async () => {
  const { router } = await openSearch()
  await act(() => router.navigate(-1))
  await closed()
  expect(router.state.location.pathname).toBe('/')
  await openButton()
})

test('Esc와 닫기로 닫히고, 연달아 눌러도 사이트를 떠나지 않는다', async () => {
  const { router } = await openSearch()
  const close = screen.getByRole('button', { name: '닫기' })
  act(() => {
    close.click()
    close.click()
    dialog().dispatchEvent(new Event('cancel', { cancelable: true }))
  })
  await closed()
  expect(router.state.location.pathname).toBe('/')

  await userEvent.click(await openButton())
  act(() => {
    dialog().dispatchEvent(new Event('cancel', { cancelable: true }))
  })
  await closed()
  expect(router.state.location.pathname).toBe('/')
})

test('빈칸만 적으면 보내지 않고 알린다', async () => {
  const { calls } = await openSearch()
  await userEvent.type(input(), '  {Enter}')
  screen.getByText('찾을 장소나 주소를 적어 주세요.')
  expect(calls).toEqual([])
})

test.each([
  [
    '결과 없음',
    { body: { items: [] } },
    '시험구에서 찾지 못했어요. 다른 이름이나 주소로 찾아보세요.',
  ],
  ['503', failure(503, 'EXTERNAL_UNAVAILABLE', '지금은 검색할 수 없어요.'), '지금은 검색할 수 없어요.'],
  [
    '429',
    failure(429, 'TOO_MANY_REQUESTS', '요청이 많아요.', { 'Retry-After': '20' }),
    '요청이 많아요. 20초 후 다시 시도해 주세요.',
  ],
])('%s이면 그에 맞는 안내가 나온다', async (_, reply, text) => {
  await openSearch(reply)
  await userEvent.type(input(), '없는 곳{Enter}')
  await within(dialog()).findByText(text)
})

test('앞 검색의 늦은 응답은 버린다', async () => {
  const first = deferred()
  await openSearch(({ body }) => (body.query === '앞' ? first.promise : { body: { items: [PARK] } }))
  await userEvent.type(input(), '앞{Enter}')
  await userEvent.clear(input())
  await userEvent.type(input(), '뒤{Enter}')
  await screen.findByRole('button', { name: /올림픽공원/ })
  await act(async () => first.resolve({ body: { items: [HOME] } }))
  expect(screen.queryByRole('button', { name: /가락동/ })).toBeNull()
  screen.getByRole('button', { name: /올림픽공원/ })
})

test('새로 찾는 동안에는 앞 결과를 고를 수 없다', async () => {
  const second = deferred()
  await openSearch(({ body }) => (body.query === '뒤' ? second.promise : { body: { items: [PARK] } }))
  await userEvent.type(input(), '앞{Enter}')
  await screen.findByRole('button', { name: /올림픽공원/ })
  await userEvent.clear(input())
  await userEvent.type(input(), '뒤{Enter}')
  expect(screen.queryByRole('button', { name: /올림픽공원/ })).toBeNull()
  screen.getByText('찾고 있어요…')
})
