import { act, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test } from 'vitest'
import { getSession } from '../lib/session.js'
import { deferred, failure, fakeApi, ME, renderApp, TOKEN } from '../test/helpers.jsx'

const LOGIN = 'POST /auth/login'
const API = { [LOGIN]: { body: TOKEN }, 'GET /users/me': { body: ME } }

const email = () => screen.getByLabelText('이메일')
const password = () => screen.getByLabelText('비밀번호')
const button = () => screen.getByRole('button', { name: '로그인' })
const path = (router) => router.state.location.pathname

async function fillAndSend(user = userEvent) {
  await user.type(email(), 'runner@example.com')
  await user.type(password(), 'password-1')
  await user.click(button())
}

test('로그인하면 보던 화면으로 돌아간다', async () => {
  const calls = fakeApi(API)
  const router = renderApp('/mypage')
  await screen.findByRole('heading', { name: '로그인' })
  await fillAndSend()
  await waitFor(() => expect(path(router)).toBe('/mypage'))
  expect(calls[0].body).toEqual({ email: 'runner@example.com', password: 'password-1' })
  expect(getSession().token).toBe('token-a')
})

test('바로 들어와 로그인하면 지도로 가고, 뒤로 가도 로그인 화면이 없다', async () => {
  fakeApi(API)
  const router = renderApp('/')
  await userEvent.click(screen.getByRole('link', { name: '로그인' }))
  await fillAndSend()
  await waitFor(() => expect(path(router)).toBe('/'))
  await act(() => router.navigate(-1))
  expect(path(router)).toBe('/')
  expect(screen.queryByLabelText('비밀번호')).toBeNull()
})

test('빈 칸이 있으면 보내지 않고 첫 번째 틀린 칸으로 커서를 옮긴다', async () => {
  const calls = fakeApi(API)
  renderApp('/login')
  await userEvent.click(button())
  expect(calls).toEqual([])
  expect(document.activeElement).toBe(email())
  expect(email().getAttribute('aria-invalid')).toBe('true')
  const described = document.getElementById(email().getAttribute('aria-describedby'))
  expect(described.textContent).toBe('이메일을 입력해 주세요.')
  screen.getByText('비밀번호를 입력해 주세요.')
})

test('고치기 시작하면 그 칸의 오류만 사라진다', async () => {
  fakeApi(API)
  renderApp('/login')
  await userEvent.click(button())
  await userEvent.type(email(), 'a')
  expect(screen.queryByText('이메일을 입력해 주세요.')).toBeNull()
  screen.getByText('비밀번호를 입력해 주세요.')
})

test('로그인에 실패하면 서버 안내를 보여주고 적은 내용이 남는다', async () => {
  const message = '이메일이나 비밀번호가 맞지 않아요.'
  fakeApi({ [LOGIN]: failure(401, 'LOGIN_FAILED', message) })
  const router = renderApp('/login')
  await fillAndSend()
  expect((await screen.findByRole('alert')).textContent).toBe(message)
  expect(email().value).toBe('runner@example.com')
  expect(password().value).toBe('password-1')
  expect(email().getAttribute('aria-invalid')).toBeNull()
  expect(path(router)).toBe('/login')
  expect(button().getAttribute('aria-disabled')).toBe('false')
})

test('서버가 이메일 모양이 틀렸다고 하면 이메일 칸 아래에 알린다', async () => {
  fakeApi({ [LOGIN]: { status: 422, body: { detail: [{ loc: ['body', 'email'] }] } } })
  renderApp('/login')
  await fillAndSend()
  await screen.findByText('이메일 모양을 확인해 주세요. 예: runner@example.com')
  await waitFor(() => expect(document.activeElement).toBe(email()))
})

test.each([
  [
    '횟수 제한',
    failure(429, 'TOO_MANY_REQUESTS', '-', { 'Retry-After': '42' }),
    '요청이 많아요. 42초 후 다시 시도해 주세요.',
  ],
  [
    '연결 실패',
    () => Promise.reject(new TypeError('Failed to fetch')),
    '서버에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.',
  ],
])('%s를 알리고 다시 보낼 수 있다', async (_, reply, message) => {
  const calls = fakeApi({ [LOGIN]: reply })
  renderApp('/login')
  await fillAndSend()
  expect((await screen.findByRole('alert')).textContent).toBe(message)
  await userEvent.click(button())
  expect(calls).toHaveLength(2)
})

test('두 번 눌러도 한 번만 보낸다', async () => {
  const { promise, resolve } = deferred()
  const calls = fakeApi({ ...API, [LOGIN]: () => promise })
  renderApp('/login')
  await userEvent.type(email(), 'runner@example.com')
  await userEvent.type(password(), 'password-1')
  const form = button().closest('form')
  act(() => {
    form.requestSubmit()
    form.requestSubmit()
  })
  expect(calls).toHaveLength(1)
  // disabled로 막으면 키보드로 누른 사람의 커서가 사라진다.
  const sending = screen.getByRole('button', { name: '로그인 중…' })
  expect(sending.getAttribute('aria-disabled')).toBe('true')
  expect(sending.disabled).toBe(false)
  await act(async () => resolve({ body: TOKEN }))
  await waitFor(() => expect(getSession()).not.toBeNull())
})

test('보기를 누르면 비밀번호가 보이고 다시 누르면 가려진다', async () => {
  const calls = fakeApi(API)
  renderApp('/login')
  const toggle = screen.getByRole('button', { name: '보기' })
  expect(password().type).toBe('password')
  await userEvent.click(toggle)
  expect(password().type).toBe('text')
  expect(toggle.getAttribute('aria-pressed')).toBe('true')
  await userEvent.click(toggle)
  expect(password().type).toBe('password')
  expect(calls).toEqual([])
  expect(screen.queryByText('비밀번호를 입력해 주세요.')).toBeNull()
})

test('비밀번호 관리 앱이 알아볼 수 있다', () => {
  fakeApi(API)
  renderApp('/login')
  expect(email().autocomplete).toBe('email')
  expect(password().autocomplete).toBe('current-password')
})

test('너무 긴 비밀번호도 틀린 로그인으로 알린다', async () => {
  fakeApi({ [LOGIN]: { status: 422, body: { detail: [{ loc: ['body', 'password'] }] } } })
  renderApp('/login')
  await fillAndSend()
  expect((await screen.findByRole('alert')).textContent).toBe('이메일이나 비밀번호가 맞지 않아요.')
  expect(password().getAttribute('aria-invalid')).toBeNull()
})
