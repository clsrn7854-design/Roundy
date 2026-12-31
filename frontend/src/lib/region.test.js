import { expect, test } from 'vitest'
import { contains } from './region.js'

const square = (from, to) => [
  [from, from],
  [to, from],
  [to, to],
  [from, to],
  [from, from],
]
const boundary = { coordinates: [[square(0, 10), square(4, 6)], [square(20, 30)]] }

test.each([
  ['안', { lat: 2, lng: 2 }, true],
  ['떨어진 조각 안', { lat: 25, lng: 25 }, true],
  ['구멍 안', { lat: 5, lng: 5 }, false],
  ['두 조각 사이', { lat: 5, lng: 15 }, false],
  ['위도만 맞는 곳', { lat: 5, lng: -1 }, false],
])('%s', (_, location, inside) => {
  expect(contains(boundary, location)).toBe(inside)
})
