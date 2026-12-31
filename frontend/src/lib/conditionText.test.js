import { expect, test } from 'vitest'
import { CONDITIONS } from '../test/helpers.jsx'
import { baseTime, hoursAgo, lowFactorTexts, reasonTexts, windText } from './conditionText.js'

const low = (low_factors, weather, air) =>
  lowFactorTexts({
    index: { low_factors },
    weather: { ...CONDITIONS.weather, ...weather },
    air: { ...CONDITIONS.air, ...air },
  })

test('점수를 낮춘 것을 받은 순서대로 적는다', () => {
  expect(low(['temperature', 'air'])).toEqual(['높은 기온', '초미세먼지 나쁨'])
  expect(low(['temperature'], { temperature_c: -4 })).toEqual(['낮은 기온'])
  expect(low(['air'], {}, { pm10_grade: 'bad', pm25_grade: 'normal' })).toEqual(['미세먼지 나쁨'])
  expect(low(['air'], {}, { pm10_grade: 'bad' })).toEqual(['미세먼지와 초미세먼지 나쁨'])
  expect(low(['rain', 'wind'], { precipitation_probability: 60 })).toEqual([
    '강수확률 60%',
    '강한 바람',
  ])
})

test('매우 나쁜 쪽의 이름을 적는다', () => {
  const air = { ...CONDITIONS.air, pm25_grade: 'very_bad' }
  expect(reasonTexts({ index: { reasons: ['rain', 'air_very_bad'] }, air })).toEqual([
    '비가 오고 있어요',
    '초미세먼지가 매우 나쁨이에요',
  ])
})

test.each([
  [0, '약해요'],
  [3.9, '약해요'],
  [4, '조금 불어요'],
  [7.9, '조금 불어요'],
  [8, '강해요'],
])('바람 %fm/s는 %s', (speed, text) => {
  expect(windText(speed)).toBe(text)
})

test('기준 시각은 한국 시각 그대로 쓰고, 다르면 따로 적는다', () => {
  const { weather, air } = CONDITIONS
  expect(baseTime(weather, air)).toBe('14:00 기준')
  expect(baseTime(weather, { ...air, observed_at: '2026-12-28T13:00:00+09:00' })).toBe(
    '날씨 14:00 · 대기질 13:00 기준',
  )
  expect(baseTime(null, air)).toBe('대기질 14:00 기준')
  expect(baseTime(null, null)).toBeNull()
})

test('몇 시간 전 값인지 센다', () => {
  const now = Date.parse('2026-12-28T18:20:00+09:00')
  expect(hoursAgo('2026-12-28T14:00:00+09:00', now)).toBe(4)
})
