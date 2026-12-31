import { expect, test } from 'vitest'
import {
  accessText,
  conditionsText,
  courseName,
  kmText,
  paceText,
  relaxText,
  timeText,
  unverifiedText,
} from './courseText.js'

test.each([
  ['out_and_back', 1, 'n', '한강 왕복 · 북쪽'],
  ['out_and_back', 1, 'sw', '한강 왕복 · 남서쪽'],
  // 방향을 보내기 전 버전이 방문 기록에 남긴 코스.
  ['out_and_back', 1, undefined, '한강 왕복'],
  ['loop', 1, null, '한강 순환'],
  ['loop', 3, null, '한강 3바퀴'],
])('%s %i바퀴 %s의 이름', (kind, laps, direction, name) => {
  expect(courseName({ place: '한강', kind, laps, direction })).toBe(name)
})

test.each([
  [4985, '5.0km'],
  [10_000, '10.0km'],
  [3210, '3.2km'],
])('거리 %im', (meters, text) => {
  expect(kmText(meters)).toBe(text)
})

test.each([
  [5000, 390, '33분'],
  [10_000, 390, '1시간 5분'],
  [10_000, 360, '1시간'],
  [5000, 360, '30분'],
  [9950, 360, '1시간'],
])('%im를 1km %i초로 뛰는 시간', (meters, pace, text) => {
  expect(timeText(meters, pace)).toBe(text)
})

test.each([
  [0, '바로 앞'],
  [49, '바로 앞'],
  [50, '50m'],
  [934, '930m'],
  [994, '990m'],
  [995, '1.0km'],
  [1400, '1.4km'],
])('입구까지 %im', (meters, text) => {
  expect(accessText(meters)).toBe(text)
})

test('페이스는 0초를 쓰지 않는다', () => {
  expect(paceText(390)).toBe('6분 30초')
  expect(paceText(360)).toBe('6분')
})

test('고른 조건만 적는다', () => {
  const at = (flat, toilet) => conditionsText({ distance_km: 4.5, flat, toilet })
  expect(at(false, false)).toBe('4.5km')
  expect(at(true, true)).toBe('4.5km · 평지 · 화장실')
  expect(at(false, true)).toBe('4.5km · 화장실')
})

test.each([
  [{ toilet: false }, '화장실 조건 빼고 찾기'],
  [{ flat: false }, '평지 조건 빼고 찾기'],
  [{ flat: false, toilet: false }, '두 조건 빼고 찾기'],
  [{ distance_km: 3 }, '3km로 찾기'],
])('제안 %o의 버튼', (part, text) => {
  const before = { distance_km: 5, flat: true, toilet: true }
  expect(relaxText(before, { ...before, ...part })).toBe(text)
})

test('확인 필요는 반올림해서 1% 이상일 때만 적는다', () => {
  expect(unverifiedText(0.004)).toBeNull()
  expect(unverifiedText(0.005)).toBe('보행로 확인 필요 1%')
  expect(unverifiedText(0.37)).toBe('보행로 확인 필요 37%')
})
