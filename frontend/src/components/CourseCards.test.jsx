import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useLayoutEffect, useRef } from 'react'
import { MemoryRouter } from 'react-router'
import { expect, test, vi } from 'vitest'
import { COURSES, REGION } from '../test/helpers.jsx'
import { ResizedWhileLeaving } from '../test/ResizedWhileLeaving.jsx'
import { CourseCards } from './CourseCards.jsx'

function Host(props) {
  return (
    <MemoryRouter>
      <CourseCards
        id={1}
        start={REGION.start}
        courses={COURSES}
        selected={0}
        pace={390}
        title={useRef(null)}
        {...props}
      />
    </MemoryRouter>
  )
}

const cards = () => screen.getAllByRole('listitem')
const values = (card) =>
  Object.fromEntries(
    [...card.querySelectorAll('dl > div')].map((row) => [
      row.querySelector('dt').textContent,
      row.querySelector('dd').textContent,
    ]),
  )

test('점수순 그대로 순위, 이름, 점수와 값을 보여준다', () => {
  render(<Host />)
  screen.getByRole('heading', { name: '추천 코스 3개를 찾았어요' })
  expect(screen.getAllByRole('button').map(({ textContent }) => textContent)).toEqual([
    '1위 석촌호수 3바퀴',
    '2위 한강 왕복 · 서쪽',
    '3위 성내천 순환',
  ])
  const [lake, river, stream] = cards()
  expect(values(lake)).toEqual({
    거리: '5.0km',
    '예상 시간': '33분',
    오르막: '19m',
    입구까지: '바로 앞',
    화장실: '2곳',
  })
  expect(values(river)).toMatchObject({ 오르막: '9m', 입구까지: '1.4km' })
  expect(values(stream)).toMatchObject({ '예상 시간': '31분', 입구까지: '930m', 화장실: '0곳' })
  expect(lake.textContent).toContain('71.5점')
  expect(river.textContent).toContain('69.0점')
  expect(lake.textContent).toContain(COURSES[0].reason)
})

test('확인이 필요한 길을 알린다', () => {
  render(<Host />)
  const [lake, river, stream] = cards().map(({ textContent }) => textContent)
  expect(river).toContain('보행로 확인 필요 15%')
  expect(lake).not.toContain('확인 필요')
  expect(stream).not.toContain('확인 필요')
})

test('무엇을 기준으로 계산했는지 한 번만 적는다', () => {
  render(<Host pace={330} />)
  expect(screen.getByText(/기준/).textContent).toBe(
    '예상 시간은 1km 5분 30초 기준 · 고도 Copernicus DEM',
  )
  expect(values(cards()[0])['예상 시간']).toBe('28분')
})

test('고른 카드를 알리고, 누르면 고른다', async () => {
  const onSelect = vi.fn()
  render(<Host selected={1} onSelect={onSelect} />)
  const buttons = screen.getAllByRole('button')
  expect(buttons.map((button) => button.getAttribute('aria-pressed'))).toEqual([
    'false',
    'true',
    'false',
  ])
  await userEvent.click(buttons[2])
  expect(onSelect.mock.calls).toEqual([[2]])
})

test('자세히 보기는 코스마다 이름이 다르고, 눌러도 카드를 고르지 않는다', async () => {
  const onSelect = vi.fn()
  // 연 카드를 결과의 번호로 기억하므로 다른 테스트와 번호를 나눈다.
  render(<Host id={2} onSelect={onSelect} />)
  const links = screen.getAllByRole('link')
  expect(links.map((link) => [link.getAttribute('aria-label'), link.getAttribute('href')])).toEqual([
    ['석촌호수 3바퀴 자세히 보기', '/courses/lake'],
    ['한강 왕복 · 서쪽 자세히 보기', '/courses/river'],
    ['성내천 순환 자세히 보기', '/courses/stream'],
  ])
  await userEvent.click(links[2])
  expect(onSelect).not.toHaveBeenCalled()
})

/** 375px 화면에 카드가 330px 간격으로 놓여 있고 left만큼 넘긴 모습. */
function layOut(left) {
  const rect = (x, width) => () => ({ left: x, width })
  const list = screen.getByRole('list')
  list.getBoundingClientRect = rect(0, 375)
  cards().forEach((card, i) => {
    card.getBoundingClientRect = rect(32 + i * 323 - left, 311)
  })
  return list
}

test('카드가 나오자마자 자세히 보기를 눌러도 돌아온 것으로 보지 않는다', () => {
  const onSelect = vi.fn()
  function PressedAtOnce() {
    useLayoutEffect(() => {
      screen.getByRole('link', { name: '한강 왕복 · 서쪽 자세히 보기' }).click()
    }, [])
    return <Host id={2} onSelect={onSelect} />
  }
  render(<PressedAtOnce />)
  expect(onSelect).not.toHaveBeenCalled()
})

test('넘기기가 멈추면 가운데에 온 카드 하나만 고른다', () => {
  vi.useFakeTimers()
  const onSelect = vi.fn()
  render(<Host onSelect={onSelect} />)
  for (const left of [200, 323, 500, 646]) {
    fireEvent.scroll(layOut(left))
    act(() => vi.advanceTimersByTime(50))
  }
  expect(onSelect).not.toHaveBeenCalled()
  act(() => vi.advanceTimersByTime(200))
  expect(onSelect.mock.calls).toEqual([[2]])
})

test('제자리로 돌아온 넘기기는 다시 고르지 않는다', () => {
  vi.useFakeTimers()
  const onSelect = vi.fn()
  render(<Host onSelect={onSelect} />)
  fireEvent.scroll(layOut(40))
  act(() => vi.advanceTimersByTime(500))
  expect(onSelect).not.toHaveBeenCalled()
})

test('다른 카드가 골라지면 그 카드가 가운데로 온다', () => {
  const { rerender } = render(<Host />)
  const list = layOut(0)
  list.scrollTo = vi.fn()
  rerender(<Host selected={1} />)
  expect(list.scrollTo).toHaveBeenCalledWith({ left: 323 })
})

test('화면 폭이 바뀌어도 고른 카드가 가운데에 남는다', () => {
  render(<Host selected={2} />)
  const list = layOut(0)
  list.scrollTo = vi.fn()
  act(() => [...ResizeObserver.all].forEach((observer) => observer.notify()))
  expect(list.scrollTo.mock.calls).toEqual([[{ left: 646 }]])
})

test('상세로 넘어가는 순간 크기가 바뀌어도 오류가 나지 않는다', () => {
  const element = (gone) => (
    <ResizedWhileLeaving gone={gone}>
      <Host />
    </ResizedWhileLeaving>
  )
  const { rerender } = render(element(false))
  rerender(element(true))
})
