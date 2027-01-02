import { act, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test } from 'vitest'
import { getSession } from '../lib/session.js'
import { failure, fakeApi, ME, renderApp, TOKEN } from '../test/helpers.jsx'

const SIGNUP = 'POST /auth/signup'
const API = { [SIGNUP]: { status: 201, body: TOKEN }, 'GET /users/me': { body: ME } }

const email = () => screen.getByLabelText('이메일')
const password = () => screen.getByLabelText('비밀번호')
const nickname = () => screen.getByLabelText('닉네임')
const path = (router) => router.state.location.pathname

async function fillAndSend({ mail = 'runner@example.com', pass = 'password-1', name = '러너' } = {}) {
  await userEvent.type(email(), mail)
  await userEvent.type(password(), pass)
  if (name) await userEvent.type(nickname(), name)
  await userEvent.click(screen.getByRole('button', { name: '가입하고 시작하기' }))
}

test('가입하면 로그인되고 보던 화면으로 돌아가며, 뒤로 가도 로그인 화면이 없다', async () => {
  const calls = fakeApi(API)
  const router = renderApp('/', '/mypage')
  await userEvent.click(await screen.findByRole('link', { name: '회원가입' }))
  await fillAndSend({ mail: ' runner@example.com ' })
  await waitFor(() => expect(path(router)).toBe('/mypage'))
  expect(calls[0].body).toEqual({
    email: 'runner@example.com',
    password: 'password-1',
    nickname: '러너',
  })
  expect(getSession().token).toBe('token-a')
  await act(() => router.navigate(-1))
  expect(path(router)).toBe('/')
})

test('규칙에 맞지 않으면 보내지 않고 칸마다 이유를 보여준다', async () => {
  const calls = fakeApi(API)
  renderApp('/signup')
  await fillAndSend({ mail: 'runner', pass: '1234567', name: '' })
  screen.getByText('이메일 모양을 확인해 주세요. 예: runner@example.com')
  screen.getByText('비밀번호는 8자 이상 64자 이하로 써 주세요.')
  screen.getByText('닉네임은 1자 이상 20자 이하로 써 주세요.')
  expect(document.activeElement).toBe(email())
  expect(calls).toEqual([])
})

test('비밀번호를 되찾을 수 없다고 미리 알린다', () => {
  fakeApi(API)
  renderApp('/signup')
  const hint = document.getElementById(password().getAttribute('aria-describedby'))
  expect(hint.textContent).toBe('8자 이상. 잊으면 되찾을 수 없으니 꼭 기억해 두세요.')
})

test('이미 가입한 이메일이면 이메일 칸 아래에 로그인 링크를 보여준다', async () => {
  fakeApi({ ...API, [SIGNUP]: failure(409, 'EMAIL_TAKEN', '이미 가입한 이메일이에요.') })
  const router = renderApp({ pathname: '/signup', state: { from: '/mypage' } })
  await fillAndSend()
  await screen.findByText(/이미 가입한 이메일이에요\./)
  await waitFor(() => expect(document.activeElement).toBe(email()))
  await userEvent.click(screen.getByRole('link', { name: '로그인하기' }))
  expect(path(router)).toBe('/login')
  expect(router.state.location.state).toEqual({ from: '/mypage' })
})

test('서버가 닉네임을 받지 않으면 닉네임 칸 아래에 알린다', async () => {
  fakeApi({ [SIGNUP]: { status: 422, body: { detail: [{ loc: ['body', 'nickname'] }] } } })
  renderApp('/signup')
  await fillAndSend()
  await screen.findByText('쓸 수 없는 글자가 있어요. 다른 닉네임을 써 주세요.')
  await waitFor(() => expect(document.activeElement).toBe(nickname()))
})

test('모르는 칸이 틀렸다고 하면 버튼 위에 알린다', async () => {
  fakeApi({ [SIGNUP]: { status: 422, body: { detail: [{ loc: ['body'] }] } } })
  renderApp('/signup')
  await fillAndSend()
  expect((await screen.findByRole('alert')).textContent).toBe('입력한 내용을 확인해 주세요.')
})

test('비밀번호 관리 앱이 알아볼 수 있다', () => {
  fakeApi(API)
  renderApp('/signup')
  expect(email().autocomplete).toBe('email')
  expect(password().autocomplete).toBe('new-password')
  expect(nickname().autocomplete).toBe('nickname')
})

test('이모지 닉네임은 20개까지 보낼 수 있다', async () => {
  const calls = fakeApi(API)
  renderApp('/signup')
  await fillAndSend({ name: '👟'.repeat(21) })
  screen.getByText('닉네임은 1자 이상 20자 이하로 써 주세요.')
  expect(calls).toEqual([])
  await userEvent.clear(nickname())
  await userEvent.type(nickname(), '👟'.repeat(20))
  await userEvent.click(screen.getByRole('button', { name: '가입하고 시작하기' }))
  await waitFor(() => expect(getSession()).not.toBeNull())
  expect(calls[0].body.nickname).toBe('👟'.repeat(20))
})
