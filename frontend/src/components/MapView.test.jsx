import { act, render, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { COURSES, fakeKakao, REGION } from '../test/helpers.jsx'
import { ResizedWhileLeaving } from '../test/ResizedWhileLeaving.jsx'
import { MapView } from './MapView.jsx'

const START = REGION.start.location
const PARK = { lat: 37.5206, lng: 127.1214 }
const toPoints = (course) => course.path.coordinates.map(([lng, lat]) => ({ lat, lng }))

async function open(first) {
  const kakao = fakeKakao()
  const props = { onPick: vi.fn(() => true), onSelect: vi.fn() }
  const element = ({ gone = false, ...part } = {}) => (
    <ResizedWhileLeaving gone={gone}>
      <MapView
        boundary={REGION.boundary}
        location={START}
        center={START}
        courses={null}
        selected={0}
        locked={false}
        {...props}
        {...part}
      />
    </ResizedWhileLeaving>
  )
  const { rerender } = render(element(first))
  await waitFor(() => expect(kakao.marker).not.toBeNull())
  // 코스는 핀이 생긴 다음에 그리고, 마지막에 맞춘다.
  if (first?.courses) await waitFor(() => expect(kakao.map.bounds).toBeDefined())
  return { ...props, kakao, change: (part) => rerender(element(part)) }
}

const SHOWN = { courses: COURSES, locked: true }
const texts = (kakao) => kakao.shown().marks.map(({ text }) => text)
const mark = (kakao, text) => kakao.shown().marks.find((one) => one.text === text)
/** 경계 선을 뺀 코스 선. 고른 코스는 흰 테두리까지 두 개다. */
const styles = (kakao, course) =>
  kakao
    .shown()
    .lines.filter(({ path }) => JSON.stringify(path) === JSON.stringify(toPoints(course)))
    .map(({ style }) => style)

test('고른 코스는 실선, 나머지는 점선으로 그린다', async () => {
  const { kakao, change } = await open(SHOWN)
  expect(COURSES.map((course) => styles(kakao, course))).toEqual([
    ['solid', 'solid'],
    ['shortdash'],
    ['shortdash'],
  ])
  change({ ...SHOWN, selected: 1 })
  expect(COURSES.map((course) => styles(kakao, course))).toEqual([
    ['shortdash'],
    ['solid', 'solid'],
    ['shortdash'],
  ])
})

test('번호는 입구에서 가장 먼 점에 있고, 누르면 그 코스를 고른다', async () => {
  const { kakao, onSelect } = await open(SHOWN)
  expect(mark(kakao, '1').position).toEqual({ lat: 37.51, lng: 127.107 })
  expect(mark(kakao, '2').position).toEqual({ lat: 37.519, lng: 127.075 })
  expect(mark(kakao, '3').position).toEqual({ lat: 37.519, lng: 127.13 })
  await userEvent.click(mark(kakao, '3').content)
  expect(onSelect.mock.calls).toEqual([[2]])
})

test('구 경계는 코스가 보이는 동안 코스와 헷갈리지 않게 가늘고 옅어진다', async () => {
  const { kakao, change } = await open()
  const boundary = () => kakao.shown().lines[0].options
  const before = { ...boundary() }
  change(SHOWN)
  expect(boundary().strokeWeight).toBeLessThan(before.strokeWeight)
  expect(boundary().strokeOpacity).toBeLessThan(before.strokeOpacity)
  change()
  expect(boundary()).toEqual(before)
})

test('화장실과 입구는 고른 코스에만 있고, 바로 앞인 입구는 그리지 않는다', async () => {
  const { kakao, change } = await open(SHOWN)
  expect(texts(kakao).sort()).toEqual(['1', '2', '3', 'WC', 'WC'])
  change({ ...SHOWN, selected: 1 })
  expect(texts(kakao).sort()).toEqual(['1', '2', '3', 'WC', '입구'])
  expect(mark(kakao, '입구').position).toEqual({ lat: 37.52, lng: 127.095 })
  expect(mark(kakao, 'WC').position).toEqual(COURSES[1].toilets[0])
})

test('출발지와 고른 코스가 모두 보이게 맞춘다', async () => {
  const { kakao, change } = await open(SHOWN)
  expect(kakao.map.bounds.points).toEqual([START, ...toPoints(COURSES[0])])
  change({ ...SHOWN, selected: 2 })
  expect(kakao.map.bounds.points).toEqual([START, ...toPoints(COURSES[2])])
})

test('코스가 보이는 동안 크기가 바뀌면 다시 맞춘다', async () => {
  const { kakao } = await open(SHOWN)
  kakao.map.bounds = null
  kakao.resize(812)
  expect(kakao.map.bounds.points).toEqual([START, ...toPoints(COURSES[0])])
})

test('코스가 없어지면 모두 지우고 출발지로 돌아간다', async () => {
  const { kakao, change } = await open(SHOWN)
  kakao.pan(PARK)
  kakao.map.level = 8
  change()
  expect(kakao.shown().marks).toEqual([])
  expect(kakao.shown().lines).toHaveLength(1)
  expect(kakao.map).toMatchObject({ center: START, level: 5 })
  // 판의 높이가 달라져 지도 크기도 바로 바뀐다. 코스를 보던 곳으로 돌아가면 안 된다.
  kakao.map.center = PARK
  kakao.resize(812)
  expect(kakao.map.center).toEqual(START)
})

test('잠겨 있으면 지도를 누르거나 핀을 끌 수 없다', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  const { kakao, onPick, change } = await open()
  expect(kakao.marker.draggable).toBe(true)
  // 누른 지 0.3초가 안 되어 잠긴 것도 버린다.
  kakao.click(PARK)
  change(SHOWN)
  await act(() => vi.advanceTimersByTimeAsync(500))
  kakao.click(PARK)
  await act(() => vi.advanceTimersByTimeAsync(500))
  expect(onPick).not.toHaveBeenCalled()
  expect(kakao.marker.draggable).toBe(false)
  change()
  expect(kakao.marker.draggable).toBe(true)
  kakao.click(PARK)
  await act(() => vi.advanceTimersByTimeAsync(500))
  expect(onPick.mock.calls).toEqual([[PARK]])
})

test('화면을 떠난 뒤에 온 크기 변경과 idle은 무시한다', async () => {
  const { kakao, change } = await open(SHOWN)
  kakao.map.bounds = null
  change({ ...SHOWN, gone: true })
  kakao.pan(PARK)
  expect(kakao.map.bounds).toBeNull()
})
