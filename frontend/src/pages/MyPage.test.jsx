import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, test } from 'vitest'
import { getSession } from '../lib/session.js'
import { deferred, failure, fakeApi, logIn, ME, renderApp } from '../test/helpers.jsx'

const SAVE = 'PATCH /users/me/preferences'
const DISTANCE_RULE = '2km부터 10km까지, 소수 첫째 자리까지 쓸 수 있어요.'
const PACE_RULE = '3분 0초부터 15분 0초까지 쓸 수 있어요. 초는 0~59예요.'

const button = (name) => screen.getByRole('button', { name })
const pressed = (name) => button(name).getAttribute('aria-pressed')
const save = () => button('선호 조건 저장')
// disabled로 막으면 키보드로 누른 사람의 커서가 사라져서 aria-disabled를 쓴다.
const blocked = () => !save().disabled && save().getAttribute('aria-disabled') === 'true'
// 성공 안내 영역은 늘 있고, 저장하면 글만 바뀐다.
const statusRegion = () =>
  within(screen.getByRole('region', { name: '선호 조건' })).getByRole('status')
const status = () => statusRegion().textContent
const saved = () => waitFor(() => expect(status()).toBe('저장했어요.'))

beforeEach(() => logIn())

/** 서버처럼 보낸 항목만 바꿔 전체를 돌려준다. */
async function open(preferences = {}, replies = {}) {
  let now = { ...ME.preferences, ...preferences }
  const calls = fakeApi({
    'GET /users/me': () => ({ body: { ...ME, preferences: now } }),
    [SAVE]: ({ body }) => {
      now = { ...now, ...body }
      return { body: now }
    },
    ...replies,
  })
  const router = renderApp('/mypage')
  await screen.findByRole('heading', { name: '선호 조건' })
  calls.length = 0
  return { calls, router }
}

async function retype(label, text) {
  const input = screen.getByLabelText(label)
  await userEvent.clear(input)
  if (text) await userEvent.type(input, text)
}

describe('내 정보', () => {
  test('닉네임, 이메일, 선호 조건을 보여준다', async () => {
    await open()
    screen.getByText('러너')
    screen.getByText('runner@example.com')
    expect(pressed('5km')).toBe('true')
    expect(pressed('3km')).toBe('false')
    expect(pressed('정하지 않음')).toBe('false')
    expect(pressed('평지 위주')).toBe('true')
    expect(screen.getByLabelText('페이스 분').value).toBe('6')
    expect(screen.getByLabelText('페이스 초').value).toBe('30')
    expect(blocked()).toBe(true)
    expect(screen.queryByLabelText('직접 입력한 거리 (km)')).toBeNull()
  })

  test('새 회원은 거리가 정해져 있지 않다', async () => {
    await open({ distance_km: null, flat: false })
    expect(pressed('정하지 않음')).toBe('true')
    expect(pressed('평지 위주')).toBe('false')
  })

  test('3, 5, 10이 아닌 거리는 직접 입력으로 보여준다', async () => {
    await open({ distance_km: 7.5 })
    expect(pressed('직접 입력')).toBe('true')
    expect(screen.getByLabelText('직접 입력한 거리 (km)').value).toBe('7.5')
    expect(blocked()).toBe(true)
  })

  test('받는 동안과 실패했을 때를 알리고 다시 시도할 수 있다', async () => {
    const { promise, resolve } = deferred()
    fakeApi({ 'GET /users/me': () => promise })
    renderApp('/mypage')
    await screen.findByText('불러오는 중…')
    await act(async () => resolve(failure(500, 'INTERNAL_ERROR', '문제가 생겼어요.')))
    expect(screen.getByRole('alert').textContent).toBe('문제가 생겼어요.')
    fakeApi({ 'GET /users/me': { body: ME } })
    await userEvent.click(button('다시 시도'))
    await screen.findByText('runner@example.com')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  test('다시 시도해도 커서가 사라지지 않고, 받아 오면 닉네임으로 간다', async () => {
    fakeApi({ 'GET /users/me': failure(500, 'INTERNAL_ERROR') })
    renderApp('/mypage')
    const retry = await screen.findByRole('button', { name: '다시 시도' })
    const { promise, resolve } = deferred()
    const calls = fakeApi({ 'GET /users/me': () => promise })
    await userEvent.click(retry)
    expect(document.activeElement).toBe(button('불러오는 중…'))
    expect(screen.queryByRole('alert')).toBeNull()
    await userEvent.click(button('불러오는 중…'))
    expect(calls).toHaveLength(1)
    await act(async () => resolve({ body: ME }))
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: '러너' }))
  })

  test('다시 실패하면 커서가 버튼에 남아 있다', async () => {
    fakeApi({ 'GET /users/me': failure(500, 'INTERNAL_ERROR') })
    renderApp('/mypage')
    await userEvent.click(await screen.findByRole('button', { name: '다시 시도' }))
    await screen.findByRole('alert')
    expect(document.activeElement).toBe(button('다시 시도'))
  })

  test('기다리는 동안 다른 곳으로 옮긴 커서는 그대로 둔다', async () => {
    fakeApi({ 'GET /users/me': failure(500, 'INTERNAL_ERROR') })
    renderApp('/mypage')
    const retry = await screen.findByRole('button', { name: '다시 시도' })
    const { promise, resolve } = deferred()
    fakeApi({ 'GET /users/me': () => promise })
    await userEvent.click(retry)
    const back = screen.getByRole('link', { name: '뒤로' })
    act(() => back.focus())
    await act(async () => resolve({ body: ME }))
    await screen.findByText('runner@example.com')
    expect(document.activeElement).toBe(back)
  })

  test('다른 탭에서 다른 계정으로 로그인하면 새 정보를 불러온다', async () => {
    await open()
    fakeApi({ 'GET /users/me': { body: { ...ME, nickname: '새 러너', email: 'new@example.com' } } })
    localStorage.setItem(
      'roundy.session',
      JSON.stringify({ token: 'token-b', expiresAt: Date.now() + 60_000 }),
    )
    act(() => window.dispatchEvent(new StorageEvent('storage', { key: 'roundy.session' })))
    await screen.findByText('새 러너')
    expect(screen.queryByText('runner@example.com')).toBeNull()
  })

  test('아직 없는 기능은 보여주지 않는다', async () => {
    await open()
    expect(document.body.textContent).not.toMatch(/준비 중/)
  })

  test('로그아웃하면 토큰이 지워지고 지도로 간다', async () => {
    const { router } = await open()
    await userEvent.click(button('로그아웃'))
    await waitFor(() => expect(router.state.location.pathname).toBe('/'))
    expect(getSession()).toBeNull()
    expect(localStorage.length).toBe(0)
  })
})

test('로그아웃하면 고른 출발지를 지운다', async () => {
  sessionStorage.setItem('roundy.start', '{}')
  await open()
  await userEvent.click(button('로그아웃'))
  await waitFor(() => expect(sessionStorage.getItem('roundy.start')).toBeNull())
})

describe('지도에서 고친 조건', () => {
  const edited = () => sessionStorage.getItem('roundy.conditions')

  test('로그아웃하면 지운다', async () => {
    sessionStorage.setItem('roundy.conditions', '{}')
    await open()
    await userEvent.click(button('로그아웃'))
    expect(edited()).toBeNull()
  })

  test('선호 조건을 저장하면 지우고, 저장하지 못하면 남긴다', async () => {
    sessionStorage.setItem('roundy.conditions', '{}')
    let reply = failure(500, 'INTERNAL_ERROR')
    await open({}, { [SAVE]: () => reply })
    await userEvent.click(button('10km'))
    await userEvent.click(save())
    await screen.findByRole('alert')
    expect(edited()).toBe('{}')
    reply = { body: { ...ME.preferences, distance_km: 10 } }
    await userEvent.click(save())
    await saved()
    expect(edited()).toBeNull()
  })
})

describe('선호 조건 저장', () => {
  test('바꾼 항목만 보내고 저장했다고 알린다', async () => {
    const { calls } = await open()
    await userEvent.click(button('평지 위주'))
    await userEvent.click(save())
    await saved()
    expect(calls).toMatchObject([{ method: 'PATCH', body: { flat: false } }])
    expect(blocked()).toBe(true)
    await userEvent.click(button('10km'))
    expect(status()).toBe('')
  })

  // 영역이 글과 함께 새로 생기면 화면 낭독기가 읽지 않을 수 있다.
  test('저장했다는 안내가 들어갈 영역은 저장하기 전부터 있다', async () => {
    await open()
    const region = statusRegion()
    expect(region.textContent).toBe('')
    await userEvent.click(button('3km'))
    await userEvent.click(save())
    await waitFor(() => expect(region.textContent).toBe('저장했어요.'))
    expect(statusRegion()).toBe(region)
  })

  // 혼자 있는 버튼이라 색만으로는 켜졌는지 알기 어렵다.
  test('평지 위주가 켜졌을 때만 체크 표시가 보인다', async () => {
    await open()
    const check = () => button('평지 위주').querySelector('svg')
    expect(check()).not.toBeNull()
    await userEvent.click(button('평지 위주'))
    expect(check()).toBeNull()
  })

  test('여러 항목을 함께 바꿀 수 있다', async () => {
    const { calls } = await open()
    await userEvent.click(button('직접 입력'))
    await retype('직접 입력한 거리 (km)', '3.3')
    await retype('페이스 분', '3')
    await retype('페이스 초', '0')
    await userEvent.click(save())
    await saved()
    expect(calls[0].body).toEqual({ distance_km: 3.3, pace_sec_per_km: 180 })
  })

  test('원래대로 되돌리면 저장할 수 없다', async () => {
    await open()
    await userEvent.click(button('3km'))
    expect(blocked()).toBe(false)
    await userEvent.click(button('5km'))
    expect(blocked()).toBe(true)
  })

  test('거리를 정하지 않음으로 되돌리면 null을 보낸다', async () => {
    const { calls } = await open()
    await userEvent.click(button('정하지 않음'))
    await userEvent.click(save())
    await saved()
    expect(calls[0].body).toEqual({ distance_km: null })
  })

  test.each(['', '1.9', '10.1', '3.33', '３', '3,5', '-3', '5km'])(
    '거리 "%s"은 보내지 않고 이유를 보여준다',
    async (text) => {
      const { calls } = await open()
      await userEvent.click(button('직접 입력'))
      await retype('직접 입력한 거리 (km)', text)
      await userEvent.click(save())
      const input = screen.getByLabelText('직접 입력한 거리 (km)')
      expect(document.getElementById(input.getAttribute('aria-describedby')).textContent).toBe(
        DISTANCE_RULE,
      )
      expect(document.activeElement).toBe(input)
      expect(calls).toEqual([])
    },
  )

  test.each([
    ['2', '59'],
    ['15', '1'],
    ['6', '60'],
    ['6', ''],
    ['', '30'],
    ['6.5', '0'],
  ])('페이스 %s분 %s초는 보내지 않고 이유를 보여준다', async (minutes, seconds) => {
    const { calls } = await open()
    await retype('페이스 분', minutes)
    await retype('페이스 초', seconds)
    await userEvent.click(save())
    screen.getByText(PACE_RULE)
    expect(document.activeElement).toBe(screen.getByLabelText('페이스 분'))
    expect(calls).toEqual([])
    await retype('페이스 분', '7')
    expect(screen.queryByText(PACE_RULE)).toBeNull()
  })

  test('한 항목을 고치면 그 항목의 오류만 사라진다', async () => {
    await open()
    await userEvent.click(button('직접 입력'))
    await retype('페이스 분', '2')
    await userEvent.click(save())
    screen.getByText(DISTANCE_RULE)
    screen.getByText(PACE_RULE)
    await userEvent.click(button('평지 위주'))
    screen.getByText(DISTANCE_RULE)
    await retype('직접 입력한 거리 (km)', '4')
    expect(screen.queryByText(DISTANCE_RULE)).toBeNull()
    screen.getByText(PACE_RULE)
  })

  test('안내가 나온 뒤에 커서를 옮긴다', async () => {
    await open()
    await userEvent.click(button('직접 입력'))
    let described
    screen
      .getByLabelText('직접 입력한 거리 (km)')
      .addEventListener('focus', (event) => {
        described = event.target.getAttribute('aria-describedby')
      })
    await userEvent.click(save())
    expect(document.getElementById(described).textContent).toBe(DISTANCE_RULE)
  })

  test('바뀐 것이 없으면 Enter를 눌러도 보내지 않는다', async () => {
    const { calls } = await open()
    await userEvent.type(screen.getByLabelText('페이스 분'), '{Enter}')
    await userEvent.click(save())
    expect(calls).toEqual([])
  })

  test('저장하지 못하면 이유를 보여주고 고른 값이 남는다', async () => {
    const { calls } = await open({}, { [SAVE]: failure(500, 'INTERNAL_ERROR', '문제가 생겼어요.') })
    await userEvent.click(button('3km'))
    await userEvent.click(save())
    expect((await screen.findByRole('alert')).textContent).toBe('문제가 생겼어요.')
    expect(pressed('3km')).toBe('true')
    await userEvent.click(save())
    expect(calls).toHaveLength(2)
  })

  test('저장하는 동안 바꾼 값은 답이 와도 남는다', async () => {
    const { promise, resolve } = deferred()
    await open({}, { [SAVE]: () => promise })
    await userEvent.click(button('3km'))
    await userEvent.click(save())
    expect(button('저장 중…').getAttribute('aria-disabled')).toBe('true')
    await userEvent.click(button('10km'))
    await act(async () => resolve({ body: { ...ME.preferences, distance_km: 3 } }))
    expect(pressed('10km')).toBe('true')
    expect(blocked()).toBe(false)
    // 저장된 값은 3km인데 10km가 저장된 것처럼 보이면 안 된다.
    expect(status()).toBe('')
  })

  test('고르는 버튼은 이름 있는 묶음 안에 있다', async () => {
    await open()
    within(screen.getByRole('group', { name: '기본 거리' })).getByRole('button', { name: '5km' })
    within(screen.getByRole('group', { name: '길' })).getByRole('button', { name: '평지 위주' })
    within(screen.getByRole('group', { name: /평소 페이스/ })).getByLabelText('페이스 분')
  })
})
