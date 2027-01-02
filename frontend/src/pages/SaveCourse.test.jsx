import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, test } from 'vitest'
import {
  deferred,
  DETAILS,
  failure,
  fakeApi,
  favorite,
  logIn,
  ME,
  REGION,
  renderApp,
  TOKEN,
} from '../test/helpers.jsx'

const SAVE = 'POST /favorites'
const LIST = 'GET /favorites'
const LAKE = DETAILS[0]
const RESULT = {
  rank: 1,
  score: 71.5,
  reason: '석촌호수에서 세 바퀴 도는 5.0km 코스예요.',
  access_m: 12,
  start: REGION.start,
}
const FROM_RESULTS = {
  pathname: '/courses/lake',
  state: { cameFrom: 'courses', name: '석촌호수 3바퀴', result: RESULT },
}
const SAVED = { body: { items: [favorite(LAKE)] } }

const button = (name) => screen.findByRole('button', { name })
const press = async (name) => userEvent.click(await button(name))
const dialog = () => screen.findByRole('dialog', { name: '코스 저장' })
const nameField = async () => within(await dialog()).getByLabelText('코스 이름')
const saved = (name) => screen.findByText(new RegExp(`“${name}”.*저장했어요`))

function open(replies, ...entries) {
  const calls = fakeApi({
    'GET /courses/lake': { body: LAKE },
    'GET /users/me': { body: ME },
    [SAVE]: ({ body }) => ({ status: 201, body: favorite(LAKE, { name: body.name }) }),
    'POST /auth/login': { body: TOKEN },
    'POST /auth/signup': { status: 201, body: TOKEN },
    ...replies,
  })
  const router = renderApp(...(entries.length ? entries : [FROM_RESULTS]))
  return { calls, router }
}

const sent = (calls, path, method = 'POST') =>
  calls.filter((call) => call.path === path && call.method === method)

async function retype(input, text) {
  await userEvent.clear(input)
  if (text) await userEvent.type(input, text)
}

async function logInOnPage() {
  await screen.findByRole('heading', { level: 1, name: '로그인' })
  await userEvent.type(screen.getByLabelText('이메일'), 'runner@example.com')
  await userEvent.type(screen.getByLabelText('비밀번호'), 'password1')
  await press('로그인')
}

describe('로그인한 회원', () => {
  test('코스 이름을 채워 두고, 저장하면 안내로 바뀐다', async () => {
    logIn()
    const { calls } = open()
    await press('이 코스 저장')
    const box = await dialog()
    within(box).getByText('석촌호수 3바퀴 · 5.0km')
    const input = await nameField()
    expect(input.value).toBe('석촌호수 3바퀴')
    expect(document.activeElement).toBe(input)

    await retype(input, ' 아침 호수 ')
    await press('저장')

    await saved('아침 호수')
    expect(sent(calls, '/favorites')[0].body).toEqual({ course_id: 'lake', name: '아침 호수' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.queryByRole('button', { name: '이 코스 저장' })).toBeNull()
    const link = screen.getByRole('link', { name: '즐겨찾기에서 보기' })
    expect(link.getAttribute('href')).toBe('/mypage')
    await waitFor(() => expect(document.activeElement).toBe(link))
  })

  test('조사는 이름의 받침에 맞춘다', async () => {
    logIn()
    open({ [LIST]: { body: { items: [favorite(LAKE, { name: '성내천 왕복 · 북쪽' })] } } })
    await screen.findByText('“성내천 왕복 · 북쪽”으로 저장했어요')
  })

  test('이미 저장한 코스는 처음부터 저장한 이름을 보여주고 커서를 옮기지 않는다', async () => {
    logIn()
    open({
      [LIST]: { body: { items: [favorite(DETAILS[1], { id: 8, name: '한강' }), ...SAVED.body.items] } },
    })
    await saved('아침 호수 두 바퀴')
    expect(screen.queryByRole('button', { name: '이 코스 저장' })).toBeNull()
    expect(document.activeElement).toBe(document.body)
  })

  test('저장 목록을 읽지 못해도 저장할 수 있다', async () => {
    logIn()
    open({ [LIST]: failure(500, 'INTERNAL_ERROR') })
    await press('이 코스 저장')
    await press('저장')
    await saved('석촌호수 3바퀴')
  })

  test('다른 곳에서 이미 저장했으면 저장한 이름을 보여준다', async () => {
    logIn()
    let list = { body: { items: [] } }
    open({ [LIST]: () => list, [SAVE]: failure(409, 'ALREADY_FAVORITE', '이미 저장한 코스예요.') })
    await press('이 코스 저장')
    list = SAVED
    await press('저장')
    await saved('아침 호수 두 바퀴')
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  test('저장한 이름까지 읽지 못하면 이미 저장했다고만 알린다', async () => {
    logIn()
    let list = { body: { items: [] } }
    open({ [LIST]: () => list, [SAVE]: failure(409, 'ALREADY_FAVORITE', '이미 저장한 코스예요.') })
    await press('이 코스 저장')
    list = failure(500, 'INTERNAL_ERROR')
    await press('저장')
    expect((await screen.findByRole('alert')).textContent).toBe('이미 저장한 코스예요.')
  })

  test.each(['', '   ', '가'.repeat(31)])('이름 "%s"은 보내지 않는다', async (name) => {
    logIn()
    const { calls } = open()
    await press('이 코스 저장')
    const input = await nameField()
    await retype(input, name)
    await press('저장')
    screen.getByText('이름은 1자 이상 30자 이하로 써 주세요.')
    expect(document.activeElement).toBe(input)
    expect(sent(calls, '/favorites')).toEqual([])
  })

  test('쓸 수 없는 글자는 이름 칸 아래에 알린다', async () => {
    logIn()
    open({ [SAVE]: { status: 422, body: { detail: [{ loc: ['body', 'name'] }] } } })
    await press('이 코스 저장')
    await press('저장')
    await screen.findByText('쓸 수 없는 글자가 있어요. 다른 이름을 써 주세요.')
  })

  test('두 번 눌러도 한 번만 보내고, 보내는 동안에는 닫히지 않는다', async () => {
    logIn()
    const { promise, resolve } = deferred()
    const { calls } = open({ [SAVE]: () => promise })
    await press('이 코스 저장')
    await userEvent.dblClick(await button('저장'))
    await button('저장 중…')
    act(() => {
      screen.getByRole('dialog').dispatchEvent(new Event('cancel', { cancelable: true }))
    })
    await dialog()
    await act(async () => resolve({ status: 201, body: favorite(LAKE) }))
    await saved('아침 호수 두 바퀴')
    expect(sent(calls, '/favorites')).toHaveLength(1)
  })

  test('지워진 코스와 연결 실패는 창 안에 알리고 적은 이름을 남긴다', async () => {
    logIn()
    let reply = failure(404, 'NOT_FOUND')
    open({ [SAVE]: () => reply })
    await press('이 코스 저장')
    await retype(await nameField(), '아침 호수')
    await press('저장')
    await screen.findByText('지워진 코스라 저장할 수 없어요. 코스를 다시 찾아 주세요.')
    reply = failure(500, 'INTERNAL_ERROR', '문제가 생겼어요.')
    await press('저장')
    await screen.findByText('문제가 생겼어요.')
    expect((await nameField()).value).toBe('아침 호수')
  })

  test('취소하면 누른 버튼으로 돌아온다', async () => {
    logIn()
    open()
    await press('이 코스 저장')
    await press('취소')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(await button('이 코스 저장'))
  })
})

describe('로그인하러 가는 흐름', () => {
  const results = { pathname: '/', state: null }

  test('로그인하면 돌아와서 저장 창이 한 번 열리고, 뒤로 가면 추천 결과다', async () => {
    const { calls, router } = open({}, results, FROM_RESULTS)
    await press('로그인하고 저장')
    await logInOnPage()

    expect((await nameField()).value).toBe('석촌호수 3바퀴')
    screen.getByText('1위 · 71.5점')
    expect(router.state.location.state).toEqual(FROM_RESULTS.state)
    await press('저장')
    await saved('석촌호수 3바퀴')
    expect(sent(calls, '/favorites')).toHaveLength(1)

    await act(() => router.navigate(-1))
    expect(router.state.location.pathname).toBe('/')
  })

  test('가입해도 돌아와서 저장 창이 열린다', async () => {
    open()
    await press('로그인하고 저장')
    await userEvent.click(await screen.findByRole('link', { name: '회원가입' }))
    await screen.findByRole('heading', { level: 1, name: '회원가입' })
    await userEvent.type(screen.getByLabelText('이메일'), 'runner@example.com')
    await userEvent.type(screen.getByLabelText('비밀번호'), 'password1')
    await userEvent.type(screen.getByLabelText('닉네임'), '러너')
    await press('가입하고 시작하기')
    await dialog()
    screen.getByText('1위 · 71.5점')
  })

  test('이미 저장한 코스면 창 대신 저장한 이름을 보여준다', async () => {
    const { router } = open({ [LIST]: SAVED })
    await press('로그인하고 저장')
    await logInOnPage()
    await saved('아침 호수 두 바퀴')
    await waitFor(() => expect(router.state.location.state).not.toHaveProperty('save'))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  test('저장 목록을 확인하기 전에는 창을 열지 않는다', async () => {
    const { promise, resolve } = deferred()
    open({ [LIST]: () => promise })
    await press('로그인하고 저장')
    await logInOnPage()
    await button('이 코스 저장')
    expect(screen.queryByRole('dialog')).toBeNull()
    await act(async () => resolve({ body: { items: [] } }))
    await dialog()
  })

  test('로그인 화면에서 뒤로 가면 보던 상세로 돌아가고 창은 열리지 않는다', async () => {
    const { router } = open()
    await press('로그인하고 저장')
    await screen.findByRole('heading', { level: 1, name: '로그인' })
    await userEvent.click(screen.getByRole('link', { name: '뒤로' }))
    await screen.findByText('1위 · 71.5점')
    expect(router.state.location.state).toEqual(FROM_RESULTS.state)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  test('주소로 들어왔어도 로그인하고 돌아온다', async () => {
    open({}, '/courses/lake')
    await press('로그인하고 저장')
    await logInOnPage()
    await dialog()
    // 되돌릴 곳이 이 사이트가 아니므로 뒤로 버튼은 여전히 지도로 간다.
    screen.getByRole('link', { name: '지도로' })
  })

  test('저장하다가 로그인이 만료되면 적은 이름으로 이어서 저장한다', async () => {
    logIn()
    let reply = failure(401, 'TOKEN_INVALID')
    const { calls } = open({
      [SAVE]: (call) => reply ?? { status: 201, body: favorite(LAKE, { name: call.body.name }) },
    })
    await press('이 코스 저장')
    await retype(await nameField(), '아침 호수')
    await press('저장')
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toBe(
      '로그인이 만료됐어요. 다시 로그인하면 이어서 저장할 수 있어요.',
    )
    expect(screen.queryByRole('dialog')).toBeNull()

    reply = null
    await press('로그인하고 저장')
    await logInOnPage()
    expect((await nameField()).value).toBe('아침 호수')
    await press('저장')
    await saved('아침 호수')
    expect(sent(calls, '/favorites').at(-1).body.name).toBe('아침 호수')
  })
})
