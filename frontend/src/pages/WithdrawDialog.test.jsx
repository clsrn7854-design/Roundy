import { act, createEvent, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test } from 'vitest'
import { getSession } from '../lib/session.js'
import { deferred, failure, fakeApi, logIn, ME, renderApp } from '../test/helpers.jsx'

const WITHDRAW = 'POST /users/me/withdraw'

const dialog = () => screen.getByRole('dialog', { name: '정말 탈퇴할까요?' })
const password = () => screen.getByLabelText('비밀번호')
const button = (name) => within(dialog()).getByRole('button', { name })

beforeEach(() => logIn())

async function open(reply = { status: 204 }) {
  const calls = fakeApi({ 'GET /users/me': { body: ME }, [WITHDRAW]: reply })
  const router = renderApp('/mypage')
  await userEvent.click(await screen.findByRole('button', { name: '회원 탈퇴' }))
  calls.length = 0
  return { calls, router }
}

/** 브라우저는 Esc를 누르면 dialog에 cancel 이벤트를 보낸다. */
function pressEscape() {
  const event = createEvent('cancel', dialog(), { cancelable: true })
  fireEvent(dialog(), event)
  return event
}

test('무엇이 지워지는지 알린다', async () => {
  await open()
  within(dialog()).getByText(
    '계정과 저장한 장소, 즐겨찾기가 모두 지워지고 되돌릴 수 없어요.',
  )
  expect(password().autocomplete).toBe('current-password')
})

// 창이 열리면 커서가 바로 비밀번호 칸으로 가서, 연결하지 않으면 화면 낭독기가 경고를 건너뛴다.
test('되돌릴 수 없다는 문장이 창의 설명으로 연결되어 있다', async () => {
  await open()
  const described = document.getElementById(dialog().getAttribute('aria-describedby'))
  expect(described?.textContent).toMatch(/되돌릴 수 없어요/)
})

test.each([
  ['취소', () => userEvent.click(button('취소'))],
  ['Esc', async () => pressEscape()],
])('%s로 닫으면 보내지 않고, 다시 열면 비밀번호가 비어 있다', async (_, close) => {
  const { calls } = await open()
  await userEvent.type(password(), 'password-1')
  await close()
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(document.activeElement).toBe(screen.getByRole('button', { name: '회원 탈퇴' }))
  await userEvent.click(screen.getByRole('button', { name: '회원 탈퇴' }))
  expect(password().value).toBe('')
  expect(calls).toEqual([])
  expect(getSession()).not.toBeNull()
})

test('탈퇴하면 고른 출발지를 지운다', async () => {
  sessionStorage.setItem('roundy.start', '{}')
  await open()
  await userEvent.type(password(), 'password-1{Enter}')
  await screen.findByText('탈퇴했어요. 그동안 고마웠어요.')
  expect(sessionStorage.getItem('roundy.start')).toBeNull()
})

test('비밀번호가 비었으면 보내지 않는다', async () => {
  const { calls } = await open()
  await userEvent.click(button('탈퇴하기'))
  within(dialog()).getByText('비밀번호를 입력해 주세요.')
  expect(calls).toEqual([])
})

test('비밀번호가 틀리면 창을 연 채로 이유를 보여주고 로그인은 유지된다', async () => {
  const message = '비밀번호가 맞지 않아요.'
  await open(failure(403, 'PASSWORD_MISMATCH', message))
  await userEvent.type(password(), 'wrong-password')
  await userEvent.click(button('탈퇴하기'))
  await within(dialog()).findByText(message)
  await waitFor(() => expect(document.activeElement).toBe(password()))
  expect(getSession().token).toBe('token-a')
})

test('다른 실패는 버튼 위에 알린다', async () => {
  await open(failure(429, 'TOO_MANY_REQUESTS', '-', { 'Retry-After': '7' }))
  await userEvent.type(password(), 'password-1')
  await userEvent.click(button('탈퇴하기'))
  expect((await within(dialog()).findByRole('alert')).textContent).toBe(
    '요청이 많아요. 7초 후 다시 시도해 주세요.',
  )
})

test('보내는 동안에는 닫을 수 없고, 끝나면 지도에서 안내를 보여준다', async () => {
  const { promise, resolve } = deferred()
  const { calls, router } = await open(() => promise)
  await userEvent.type(password(), 'password-1')
  const form = button('탈퇴하기').closest('form')
  act(() => {
    form.requestSubmit()
    form.requestSubmit()
  })
  expect(button('취소').disabled).toBe(true)
  expect(button('탈퇴 중…').getAttribute('aria-disabled')).toBe('true')
  expect(pressEscape().defaultPrevented).toBe(true)
  // Esc를 연달아 누르면 브라우저가 막아도 닫는다. 그때는 바로 다시 연다.
  await act(async () => dialog().close())
  expect(dialog().open).toBe(true)
  expect(password().value).toBe('password-1')

  await act(async () => resolve({ status: 204 }))
  await waitFor(() => expect(router.state.location.pathname).toBe('/'))
  expect(screen.getByRole('status').textContent).toBe('탈퇴했어요. 그동안 고마웠어요.')
  expect(getSession()).toBeNull()
  expect(localStorage.length).toBe(0)
  expect(calls).toMatchObject([{ method: 'POST', body: { password: 'password-1' } }])
})

test('탈퇴하면 지도에서 고친 조건도 지운다', async () => {
  sessionStorage.setItem('roundy.conditions', '{}')
  await open()
  await userEvent.type(password(), 'password-1')
  await userEvent.click(button('탈퇴하기'))
  await waitFor(() => expect(getSession()).toBeNull())
  expect(sessionStorage.getItem('roundy.conditions')).toBeNull()
})

test('너무 긴 비밀번호도 틀린 비밀번호로 알린다', async () => {
  await open({ status: 422, body: { detail: [{ loc: ['body', 'password'] }] } })
  await userEvent.type(password(), 'password-1')
  await userEvent.click(button('탈퇴하기'))
  await within(dialog()).findByText('비밀번호가 맞지 않아요.')
})

test('늦게 온 탈퇴 성공이 다른 계정의 새 로그인을 풀지 않는다', async () => {
  const { promise, resolve } = deferred()
  await open(() => promise)
  await userEvent.type(password(), 'password-1')
  await userEvent.click(button('탈퇴하기'))
  act(() => logIn('token-b'))
  await act(async () => resolve({ status: 204 }))
  expect(getSession().token).toBe('token-b')
})
