import { act, render, screen, waitFor } from '@testing-library/react'
import { useRef } from 'react'
import { expect, test } from 'vitest'
import { loadKakaoMap } from '../lib/kakaoMap.js'
import { COURSES, fakeKakao, REGION } from '../test/helpers.jsx'
import { ResizedWhileLeaving } from '../test/ResizedWhileLeaving.jsx'
import { CourseMap } from './CourseMap.jsx'

const START = REGION.start.location
const [LAKE, RIVER] = COURSES
const toPoints = (course) => course.path.coordinates.map(([lng, lat]) => ({ lat, lng }))
const box = (west, south, size) => [
  [west, south],
  [west + size, south],
  [west + size, south + size],
  [west, south],
]
const PARKS = [
  {
    name: '송파나루공원',
    boundary: {
      type: 'MultiPolygon',
      // 첫 조각에는 호수처럼 뚫린 곳이 있다.
      coordinates: [[box(127.1, 37.5, 0.01), box(127.104, 37.504, 0.002)], [box(127.12, 37.5, 0.01)]],
    },
  },
]

function Host(props) {
  return <CourseMap course={{ ...LAKE, parks: [] }} start={null} accessM={null} returnTo={useRef(null)} {...props} />
}

async function open(props) {
  const kakao = fakeKakao()
  render(<Host {...props} />)
  // 지도를 만든 다음에 코스를 그리고, 마지막에 맞춘다.
  await waitFor(() => expect(kakao.map?.bounds).toBeTruthy())
  return kakao
}

const marks = (kakao) => kakao.shown().marks.map(({ text }) => text)

test('코스를 실선으로 그리고 번호는 붙이지 않는다', async () => {
  const kakao = await open()
  const { lines } = kakao.shown()
  expect(lines.map(({ path, style }) => [path, style])).toEqual([
    [toPoints(LAKE), 'solid'],
    [toPoints(LAKE), 'solid'],
  ])
  expect(marks(kakao).sort()).toEqual(['WC', 'WC', '입구'])
})

test('공원은 뚫린 곳까지 그대로, 코스 선 아래에 칠한다', async () => {
  const kakao = await open({ course: { ...LAKE, parks: PARKS } })
  const { areas, lines } = kakao.shown()
  expect(areas.map(({ rings }) => rings.length)).toEqual([2, 1])
  expect(areas[0].rings[1][0]).toEqual({ lat: 37.504, lng: 127.104 })
  const top = Math.max(...areas.map(({ options }) => options.zIndex))
  expect(lines.every(({ options }) => options.zIndex > top)).toBe(true)
})

test('출발지를 모르면 핀이 없고, 코스만 맞춘다', async () => {
  const kakao = await open()
  expect(kakao.marker).toBeNull()
  expect(kakao.map.bounds.points).toEqual(toPoints(LAKE))
})

test('출발지를 알면 끌리지 않는 핀을 두고 함께 맞춘다', async () => {
  const kakao = await open({ course: { ...RIVER, parks: [] }, start: START, accessM: 1412 })
  expect(kakao.marker).toMatchObject({ position: START, draggable: false })
  expect(kakao.map.bounds.points).toEqual([START, ...toPoints(RIVER)])
  expect(marks(kakao)).toContain('입구')
})

test('바로 앞인 입구는 핀과 겹치므로 그리지 않는다', async () => {
  const kakao = await open({ start: START, accessM: 12 })
  expect(marks(kakao)).toEqual(['WC', 'WC'])
})

test('크기가 바뀌면 다시 맞춘다', async () => {
  const kakao = await open()
  kakao.map.bounds = null
  kakao.resize(812)
  expect(kakao.map.bounds.points).toEqual(toPoints(LAKE))
})

test('지도를 불러오지 못하면 다시 불러올 수 있다', async () => {
  loadKakaoMap.mockRejectedValue(new Error('차단'))
  render(<Host />)
  const retry = await screen.findByRole('button', { name: '다시 불러오기' })
  const kakao = fakeKakao()
  await act(async () => retry.click())
  await waitFor(() => expect(kakao.map).not.toBeNull())
  await waitFor(() => expect(screen.queryByText('지도를 불러오지 못했어요')).toBeNull())
})

test('화면을 떠나는 순간의 크기 변경은 무시한다', async () => {
  const kakao = fakeKakao()
  const element = (gone) => (
    <ResizedWhileLeaving gone={gone}>
      <Host />
    </ResizedWhileLeaving>
  )
  const { rerender } = render(element(false))
  await waitFor(() => expect(kakao.map?.bounds).toBeTruthy())
  kakao.map.bounds = null
  rerender(element(true))
  expect(kakao.map.bounds).toBeNull()
})
