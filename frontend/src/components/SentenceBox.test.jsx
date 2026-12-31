// docs/specs/ai.md의 "화면: 문장으로 찾기". 조건 판에서 문장을 적용한다.
import { act, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test } from 'vitest'
import { COURSES, deferred, failure, fakeApi, fakeKakao, renderApp } from '../test/helpers.jsx'

const PARSE = 'POST /ai/parse'
const FIND = 'POST /courses/generate'
const TEXT = '퇴근 후 5km 평지 화장실'

const ok = (part) => ({
  body: { status: 'ok', conditions: { distance_km: null, flat: null, toilet: null, ...part } },
})
const status = (name) => ({ body: { status: name, conditions: null } })

const button = (name) => screen.getByRole('button', { name })
const press = (name) => userEvent.click(button(name))
const pressed = (name) => button(name).getAttribute('aria-pressed') === 'true'
const field = () => screen.queryByLabelText('원하는 코스')
const kept = () => JSON.parse(sessionStorage.getItem('roundy.conditions'))

async function open(reply, replies) {
  const calls = fakeApi({ [PARSE]: reply, ...replies })
  const kakao = fakeKakao()
  renderApp('/')
  await waitFor(() => expect(kakao.marker).not.toBeNull())
  await press('문장으로')
  return calls
}

async function apply(text = TEXT) {
  await userEvent.type(field(), text)
  await press('적용')
}

test('누르면 칸이 열려 커서가 가고, 닫으면 커서가 돌아온다', async () => {
  await open(ok())
  expect(document.activeElement).toBe(field())
  expect(field().getAttribute('maxlength')).toBe('200')
  await press('문장 칸 닫기')
  expect(field()).toBeNull()
  expect(document.activeElement).toBe(button('문장으로'))
})

test('적용하면 거리와 조건 버튼이 바뀌고 이해한 것을 알린다', async () => {
  const calls = await open(ok({ distance_km: 10, flat: true, toilet: true }))
  await apply()
  await screen.findByText('10km, 평지 위주, 화장실 포함으로 이해했어요. 아래에서 바꿀 수 있어요.')
  expect([pressed('5km'), pressed('10km')]).toEqual([false, true])
  expect([pressed('평지 위주'), pressed('화장실 포함')]).toEqual([true, true])
  expect(calls.map(({ path, body }) => [path, body])).toEqual([['/ai/parse', { text: TEXT }]])
  expect(kept()).toEqual({ choice: 10, customDistance: '', flat: true, toilet: true })
})

test('말하지 않은 조건은 그대로 두고, 끈 조건도 알린다', async () => {
  await open(ok({ toilet: false }))
  await press('10km')
  await press('평지 위주')
  await press('화장실 포함')
  await apply('화장실 없어도 돼')
  await screen.findByText('화장실 상관없음으로 이해했어요. 아래에서 바꿀 수 있어요.')
  expect([pressed('10km'), pressed('평지 위주'), pressed('화장실 포함')]).toEqual([
    true,
    true,
    false,
  ])
})

test('버튼에 없는 거리는 직접 입력에 채우고 커서를 옮기지 않는다', async () => {
  await open(ok({ distance_km: 7.5 }))
  await apply('7.5km')
  await screen.findByText('7.5km로 이해했어요. 아래에서 바꿀 수 있어요.')
  expect(screen.getByLabelText('직접 입력한 거리 (km)').value).toBe('7.5')
  expect(document.activeElement).toBe(button('적용'))
})

test('Enter를 누르면 적용만 하고 코스를 찾지 않는다', async () => {
  const calls = await open(ok({ distance_km: 3 }))
  await userEvent.type(field(), '3km{Enter}')
  await screen.findByText(/^3km로 이해했어요/)
  expect(calls.map(({ path }) => path)).toEqual(['/ai/parse'])
})

const unreachable = () => {
  throw new Error('끊김')
}

test.each([
  ['찾지 못하면', status('not_understood'), /^거리나 조건을 찾지 못했어요\. .*2~10km까지 돼요\.$/],
  [
    'AI를 쓸 수 없으면',
    status('unavailable'),
    '지금은 문장으로 찾을 수 없어요. 거리와 조건을 직접 골라 주세요.',
  ],
  [
    '횟수를 넘으면',
    failure(429, 'TOO_MANY_REQUESTS', '많아요', { 'Retry-After': '42' }),
    '요청이 많아요. 42초 후 다시 시도해 주세요.',
  ],
  ['연결하지 못하면', unreachable, '서버에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.'],
])('%s 이유를 알리고, 직접 골라 찾을 수 있다', async (_, reply, text) => {
  const calls = await open(reply, {
    [FIND]: { body: { courses: COURSES, suggestion: null } },
  })
  await apply()
  const message = await screen.findByText(text)
  expect(message.getAttribute('role')).toBe('status')
  expect(field().value).toBe(TEXT)
  await press('3km')
  await press('코스 찾기')
  await screen.findByText('추천 코스 3개를 찾았어요')
  expect(calls.at(-1).body.distance_km).toBe(3)
})

test('빈칸이면 보내지 않고 알리며, 적기 시작하면 사라진다', async () => {
  const calls = await open(ok())
  await userEvent.type(field(), '  {Enter}')
  screen.getByText('원하는 코스를 적어 주세요.')
  expect(document.activeElement).toBe(field())
  await userEvent.type(field(), '5km')
  expect(screen.queryByText('원하는 코스를 적어 주세요.')).toBeNull()
  expect(calls).toEqual([])
})

test('기다리는 동안 다시 눌러도 한 번만 보낸다', async () => {
  const { promise, resolve } = deferred()
  const calls = await open(() => promise)
  await apply()
  const waiting = button('읽는 중…')
  expect(waiting.getAttribute('aria-disabled')).toBe('true')
  await userEvent.click(waiting)
  expect(calls).toHaveLength(1)
  await act(async () => resolve(ok({ distance_km: 3 })))
  expect(pressed('3km')).toBe(true)
  button('적용')
})

test.each([
  ['조건을 고치면', () => press('화장실 포함')],
  ['문장 칸을 닫으면', () => press('문장 칸 닫기')],
])('기다리는 동안 %s 늦은 답을 버린다', async (_, act_) => {
  const { promise, resolve } = deferred()
  await open(() => promise)
  await apply()
  await act_()
  await act(async () => resolve(ok({ distance_km: 10, toilet: false })))
  expect([pressed('5km'), pressed('10km')]).toEqual([true, false])
  expect(screen.queryByText(/이해했어요/)).toBeNull()
  expect(screen.queryByRole('button', { name: '읽는 중…' })).toBeNull()
})

test('기다리는 동안 코스를 찾으면 늦은 답이 조건을 바꾸지 않는다', async () => {
  const { promise, resolve } = deferred()
  await open(() => promise, { [FIND]: { body: { courses: COURSES, suggestion: null } } })
  await apply()
  await press('코스 찾기')
  await screen.findByText('추천 코스 3개를 찾았어요')
  await act(async () => resolve(ok({ distance_km: 10 })))
  expect(sessionStorage.getItem('roundy.conditions')).toBeNull()
})

test('다시 적용하면 새 답의 안내로 바뀐다', async () => {
  const replies = [status('not_understood'), ok({ distance_km: 3 })]
  await open(() => replies.shift())
  await apply('기분 좋은 데로')
  await screen.findByText(/찾지 못했어요/)
  await userEvent.clear(field())
  await apply('3km')
  await screen.findByText(/^3km로 이해했어요/)
  expect(screen.queryByText(/찾지 못했어요/)).toBeNull()
})
