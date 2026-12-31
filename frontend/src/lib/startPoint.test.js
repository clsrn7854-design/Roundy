import { expect, test, vi } from 'vitest'
import { REGION } from '../test/helpers.jsx'
import { clearStart, readStart, saveStart } from './startPoint.js'

const PARK = { name: '올림픽공원', location: { lat: 37.5206, lng: 127.1214 } }

test('저장한 출발지를 다시 읽는다', () => {
  saveStart(PARK)
  expect(readStart(REGION)).toEqual(PARK)
})

test('지우면 처음 출발지로 돌아간다', () => {
  saveStart(PARK)
  clearStart()
  expect(readStart(REGION)).toEqual(REGION.start)
})

test.each([
  ['없음', null],
  ['깨진 글', '{'],
  ['빈 값', 'null'],
  ['이름이 없음', JSON.stringify({ location: PARK.location })],
  ['좌표가 글자', JSON.stringify({ name: 'a', location: { lat: '37.5', lng: '127.1' } })],
  ['좌표가 없음', JSON.stringify({ name: 'a' })],
  ['지역 밖', JSON.stringify({ name: '광주', location: { lat: 35.16, lng: 126.85 } })],
])('저장된 값이 %s이면 처음 출발지를 쓴다', (_, saved) => {
  if (saved !== null) sessionStorage.setItem('roundy.start', saved)
  expect(readStart(REGION)).toEqual(REGION.start)
})

test('sessionStorage를 쓸 수 없어도 멈추지 않는다', () => {
  const blocked = () => {
    throw new DOMException('막힘', 'SecurityError')
  }
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(blocked)
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(blocked)
  vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(blocked)
  expect(() => saveStart(PARK)).not.toThrow()
  expect(clearStart).not.toThrow()
  expect(readStart(REGION)).toEqual(REGION.start)
})
