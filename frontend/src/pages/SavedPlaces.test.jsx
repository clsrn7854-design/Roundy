import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test } from 'vitest'
import {
  deferred,
  FOUND_ADDRESSES,
  failure,
  fakeApi,
  logIn,
  ME,
  REGION,
  renderApp,
  SAVED_PLACES,
} from '../test/helpers.jsx'

const LIST = 'GET /users/me/places'
const ADD = 'POST /users/me/places'
const FIND = 'POST /addresses/search'
const [HOME, OFFICE] = SAVED_PLACES
const [TOWER, MALL] = FOUND_ADDRESSES
const CAFE = { id: 9, label: '카페', address: TOWER.address, location: HOME.location }
const NOT_FOUND =
  '시험구에서 찾지 못했어요. 동·호수를 빼고 도로명과 건물 번호로 찾아 보세요.'

const card = () => screen.findByRole('region', { name: '저장된 장소' })
const rows = async () =>
  within(await card())
    .queryAllByRole('listitem')
    .map((row) => row.textContent)
const button = (name) => screen.getByRole('button', { name })
const press = async (name) => userEvent.click(await screen.findByRole('button', { name }))
const dialog = () => screen.queryByRole('dialog')
const label = () => screen.getByLabelText('이름')
const address = () => screen.getByLabelText('주소')
const sent = (calls, method) => calls.filter((call) => call.method === method)
const saves = (calls) => calls.filter(({ path, method }) => path.includes('places') && method !== 'GET')

beforeEach(() => logIn())

function open(replies) {
  return fakeApi({
    'GET /users/me': { body: ME },
    [LIST]: { body: { items: SAVED_PLACES } },
    [FIND]: { body: { items: FOUND_ADDRESSES, has_more: false } },
    ...replies,
  })
}

async function show(replies) {
  const calls = open(replies)
  const router = renderApp('/mypage')
  await card()
  return { calls, router }
}

async function find(text = '올림픽로 300') {
  await userEvent.clear(address())
  await userEvent.type(address(), `${text}{Enter}`)
}

test('저장한 순서대로 이름과 주소, 몇 곳인지 보여준다', async () => {
  await show()
  await screen.findByText('5곳 중 2곳')
  expect(await rows()).toEqual([
    `집${HOME.address}수정삭제`,
    `회사${OFFICE.address}수정삭제`,
  ])
})

test('저장한 곳이 없으면 무엇에 쓰는지 알리고, 추가할 수 있다', async () => {
  await show({ [LIST]: { body: { items: [] } } })
  await screen.findByText('집이나 회사를 저장하면 출발지로 바로 고를 수 있어요.')
  button('장소 추가')
})

test('다섯 곳이면 더 추가할 수 없다고 알린다', async () => {
  const items = [1, 2, 3, 4, 5].map((id) => ({ ...HOME, id, label: `장소${id}` }))
  await show({ [LIST]: { body: { items } } })
  await screen.findByText('5곳까지 저장할 수 있어요. 하나를 지우면 더 추가할 수 있어요.')
  screen.getByText('5곳 중 5곳')
  expect(screen.queryByRole('button', { name: '장소 추가' })).toBeNull()
})

test('주소를 찾아 고르고 저장하면 목록에 나오고, 커서가 새 장소로 간다', async () => {
  const { calls } = await show({ [ADD]: { status: 201, body: CAFE } })
  await press('장소 추가')
  expect(document.activeElement).toBe(label())
  await userEvent.type(label(), ' 카페 ')
  await find(' 올림픽로 300 ')
  await screen.findByText('2곳을 찾았어요')
  // Enter는 찾기만 한다.
  expect(saves(calls)).toEqual([])
  expect(calls.at(-1).body).toEqual({ query: '올림픽로 300' })

  await userEvent.click(screen.getByRole('radio', { name: TOWER.address }))
  await press('장소 저장')
  await screen.findByText('“카페”를 저장했어요')
  expect(saves(calls).map(({ body }) => body)).toEqual([
    { label: '카페', address: TOWER.address, code: TOWER.code },
  ])
  expect(dialog()).toBeNull()
  expect(await rows()).toHaveLength(3)
  screen.getByText('5곳 중 3곳')
  await waitFor(() => expect(document.activeElement).toBe(button('카페 수정')))
})

test('이름이 없거나 주소를 고르지 않으면 보내지 않고 이유를 보여준다', async () => {
  const { calls } = await show()
  await press('장소 추가')
  await press('장소 저장')
  screen.getByText('이름은 1자 이상 20자 이하로 써 주세요.')
  screen.getByText('주소를 찾아서 골라 주세요.')
  await waitFor(() => expect(document.activeElement).toBe(label()))

  await userEvent.type(label(), '카페')
  await press('장소 저장')
  expect(document.activeElement).toBe(address())
  expect(address().getAttribute('aria-invalid')).toBe('true')

  await find()
  await screen.findByText('2곳을 찾았어요')
  expect(screen.queryByText('주소를 찾아서 골라 주세요.')).toBeNull()
  await press('장소 저장')
  screen.getByText('찾은 주소 중에서 하나를 골라 주세요.')
  await userEvent.click(screen.getByRole('radio', { name: MALL.address }))
  expect(screen.queryByText('찾은 주소 중에서 하나를 골라 주세요.')).toBeNull()
  expect(saves(calls)).toEqual([])
})

test('찾을 주소가 비었으면 부르지 않는다', async () => {
  const { calls } = await show()
  await press('장소 추가')
  await find('   ')
  screen.getByText('찾을 주소를 적어 주세요.')
  expect(calls.filter(({ path }) => path === '/addresses/search')).toEqual([])
})

test('없을 때, 더 있을 때, 찾을 수 없을 때를 다르게 알린다', async () => {
  let reply = { body: { items: [], has_more: false } }
  await show({ [FIND]: () => reply })
  await press('장소 추가')
  await userEvent.type(label(), '카페')
  await find()
  await screen.findByText(NOT_FOUND)

  reply = { body: { items: FOUND_ADDRESSES, has_more: true } }
  await find()
  await screen.findByText('더 많이 있어요. 건물 번호까지 적으면 정확해요.')
  expect(screen.queryByText(NOT_FOUND)).toBeNull()

  reply = failure(503, 'EXTERNAL_UNAVAILABLE', '지금은 주소를 찾을 수 없어요.')
  await find()
  expect((await within(dialog()).findByRole('alert')).textContent).toBe(
    '지금은 주소를 찾을 수 없어요.',
  )
  expect(screen.queryAllByRole('radio')).toEqual([])
  expect(label().value).toBe('카페')
})

test('다시 찾으면 앞의 선택과 늦게 온 답을 버린다', async () => {
  const late = deferred()
  const answers = {
    하나: { body: { items: [TOWER], has_more: false } },
    늦음: late.promise,
    둘째: { body: { items: [MALL], has_more: false } },
  }
  const { calls } = await show({ [FIND]: ({ body }) => answers[body.query] })
  await press('장소 추가')
  await userEvent.type(label(), '카페')
  await find('하나')
  await userEvent.click(await screen.findByRole('radio', { name: TOWER.address }))
  await find('늦음')
  await press('장소 저장')
  expect(saves(calls)).toEqual([])
  await find('둘째')
  const mall = await screen.findByRole('radio', { name: MALL.address })
  await act(async () => late.resolve(answers.하나))
  expect(screen.getAllByRole('radio')).toEqual([mall])
  expect(mall.checked).toBe(false)
})

test('이름이 겹치면 이름 칸에 알리고, 고른 주소는 남는다', async () => {
  await show({ [ADD]: failure(409, 'PLACE_LABEL_TAKEN') })
  await press('장소 추가')
  await userEvent.type(label(), '집')
  await find()
  await userEvent.click(await screen.findByRole('radio', { name: TOWER.address }))
  await press('장소 저장')
  await screen.findByText('이미 있는 이름이에요. 다른 이름을 써 주세요.')
  await waitFor(() => expect(document.activeElement).toBe(label()))
  expect(screen.getByRole('radio', { name: TOWER.address }).checked).toBe(true)
})

test('저장하지 못하면 창 안에 이유를 보여주고, 두 번 눌러도 한 번만 보낸다', async () => {
  const { promise, resolve } = deferred()
  const { calls } = await show({ [ADD]: () => promise })
  await press('장소 추가')
  await userEvent.type(label(), '카페')
  await find()
  await userEvent.click(await screen.findByRole('radio', { name: TOWER.address }))
  await press('장소 저장')
  await userEvent.click(button('저장 중…'))
  act(() => dialog().dispatchEvent(new Event('cancel', { cancelable: true })))
  expect(dialog()).not.toBeNull()
  expect(saves(calls)).toHaveLength(1)
  await act(async () => resolve(failure(503, 'EXTERNAL_UNAVAILABLE', '위치를 확인할 수 없어요.')))
  expect(within(dialog()).getByRole('alert').textContent).toBe('위치를 확인할 수 없어요.')
  expect(screen.getByRole('radio', { name: TOWER.address }).checked).toBe(true)
})

test('저장하지 못한 이유는 다른 주소를 고르거나 다시 찾으면 사라진다', async () => {
  const reason = '이 주소의 위치를 찾지 못했어요. 가까운 다른 주소를 골라 주세요.'
  await show({ [ADD]: failure(400, 'ADDRESS_NOT_LOCATED', reason) })
  await press('장소 추가')
  await userEvent.type(label(), '카페')
  await find()
  await userEvent.click(await screen.findByLabelText(TOWER.address))
  await press('장소 저장')
  await screen.findByText(reason)

  await userEvent.click(screen.getByLabelText(MALL.address))
  expect(screen.queryByText(reason)).toBeNull()

  await press('장소 저장')
  await screen.findByText(reason)
  await find('송파대로 345')
  await screen.findByLabelText(TOWER.address)
  expect(screen.queryByText(reason)).toBeNull()
})

test('다른 탭에서 다섯 곳을 채웠으면, 창을 닫을 때 목록을 다시 부른다', async () => {
  const { calls } = await show({ [ADD]: failure(409, 'PLACE_LIMIT', '5곳까지 저장할 수 있어요.') })
  await press('장소 추가')
  await userEvent.type(label(), '카페')
  await find()
  await userEvent.click(await screen.findByRole('radio', { name: TOWER.address }))
  await press('장소 저장')
  await screen.findByText('5곳까지 저장할 수 있어요.')
  const before = calls.filter(({ path, method }) => method === 'GET' && path.includes('places'))
  await press('취소')
  await waitFor(() =>
    expect(
      calls.filter(({ path, method }) => method === 'GET' && path.includes('places')),
    ).toHaveLength(before.length + 1),
  )
})

test('수정 창에 지금 값이 있고, 이름만 바꾸면 이름만 보낸다', async () => {
  const PATCH = `PATCH /users/me/places/${HOME.id}`
  const { calls } = await show({ [PATCH]: { body: { ...HOME, label: '우리 집' } } })
  await press('집 수정')
  await screen.findByRole('dialog', { name: '장소 수정' })
  expect(label().value).toBe('집')
  expect(address().value).toBe('서울특별시 송파구 올림픽로 435')
  await userEvent.clear(label())
  await userEvent.type(label(), '우리 집{Enter}')
  await screen.findByText('“우리 집”을 저장했어요')
  expect(sent(calls, 'PATCH').map(({ body }) => body)).toEqual([{ label: '우리 집' }])
  expect(await rows()).toEqual([
    `우리 집${HOME.address}수정삭제`,
    `회사${OFFICE.address}수정삭제`,
  ])
  await waitFor(() => expect(document.activeElement).toBe(button('우리 집 수정')))
})

test('바꾼 것이 없으면 보내지 않고 닫는다', async () => {
  const { calls } = await show()
  await press('집 수정')
  await press('장소 저장')
  await waitFor(() => expect(dialog()).toBeNull())
  expect(saves(calls)).toEqual([])
  expect(document.activeElement).toBe(button('집 수정'))
})

test('주소를 다시 골라 고치면 주소와 코드를 보낸다', async () => {
  const PATCH = `PATCH /users/me/places/${HOME.id}`
  const { calls } = await show({ [PATCH]: { body: { ...HOME, address: MALL.address } } })
  await press('집 수정')
  await find()
  await userEvent.click(await screen.findByRole('radio', { name: MALL.address }))
  await press('장소 저장')
  await screen.findByText('“집”을 저장했어요')
  expect(sent(calls, 'PATCH').map(({ body }) => body)).toEqual([
    { address: MALL.address, code: MALL.code },
  ])
})

test('주소 글만 고치고 찾지 않았으면 옛 주소로 저장하지 않는다', async () => {
  const { calls } = await show()
  await press('집 수정')
  await userEvent.type(address(), '1')
  await press('장소 저장')
  screen.getByText('주소를 찾아서 골라 주세요.')
  expect(saves(calls)).toEqual([])
})

test('수정하던 장소가 지워졌으면 알리고, 닫으면 목록을 다시 부른다', async () => {
  let items = SAVED_PLACES
  await show({
    [LIST]: () => ({ body: { items } }),
    [`PATCH /users/me/places/${HOME.id}`]: failure(404, 'NOT_FOUND'),
  })
  await press('집 수정')
  await userEvent.type(label(), '2{Enter}')
  await screen.findByText('지워진 장소예요.')
  items = [OFFICE]
  await press('취소')
  await waitFor(async () => expect(await rows()).toEqual([`회사${OFFICE.address}수정삭제`]))
})

test('확인 창을 거쳐 지우고, 이미 지워졌어도 지운 것으로 본다', async () => {
  const { calls } = await show({
    [`DELETE /users/me/places/${HOME.id}`]: { status: 204 },
    [`DELETE /users/me/places/${OFFICE.id}`]: failure(404, 'NOT_FOUND'),
  })
  await press('집 삭제')
  await screen.findByRole('dialog', { name: '“집”을 저장된 장소에서 지울까요?' })
  await press('취소')
  expect(sent(calls, 'DELETE')).toEqual([])

  await press('집 삭제')
  await press('삭제')
  await screen.findByText('“집”을 지웠어요')
  await waitFor(() =>
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: '저장된 장소' })),
  )
  await press('회사 삭제')
  await press('삭제')
  await screen.findByText('“회사”를 지웠어요')
  expect(await rows()).toEqual([])
})

test('목록을 불러오지 못해도 나머지를 쓸 수 있고, 다시 부를 수 있다', async () => {
  let reply = failure(500, 'INTERNAL_ERROR', '문제가 생겼어요.')
  await show({ [LIST]: () => reply })
  const retry = await within(await card()).findByRole('button', { name: '다시 시도' })
  screen.getByText('문제가 생겼어요.')
  button('평지 위주')
  expect(screen.queryByRole('button', { name: '장소 추가' })).toBeNull()
  reply = { body: { items: SAVED_PLACES } }
  await userEvent.click(retry)
  await screen.findByText('5곳 중 2곳')
  expect(document.activeElement).toBe(screen.getByRole('heading', { name: '저장된 장소' }))
})

test('지역 이름을 불러오지 못해도 주소를 찾을 수 있다', async () => {
  await show({
    'GET /region': failure(500, 'INTERNAL_ERROR'),
    [FIND]: { body: { items: [], has_more: false } },
  })
  await press('장소 추가')
  await find()
  await screen.findByText(NOT_FOUND.replace(REGION.name, '서비스 지역'))
})
