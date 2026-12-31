import { expect, test } from 'vitest'
import { COURSES, REGION } from '../test/helpers.jsx'
import { readCourses } from './courseHistory.js'

const ENTRY = {
  id: 1,
  start: REGION.start,
  conditions: { distance_km: 5, flat: false, toilet: true },
  data: { courses: COURSES, suggestion: null },
  selected: 2,
}
const CONDITIONS = { distance_km: 5, flat: false, toilet: false }

test.each([
  ['코스', ENTRY],
  ['찾는 중', { ...ENTRY, data: null, selected: 0 }],
  ['맞는 코스 없음', { ...ENTRY, data: { courses: [], suggestion: null }, selected: 0 }],
  [
    '제안',
    {
      ...ENTRY,
      data: { courses: [], suggestion: { message: '있어요', conditions: CONDITIONS } },
      selected: 0,
    },
  ],
])('%s 기록을 그대로 읽는다', (_, entry) => {
  expect(readCourses({ courses: entry })).toEqual(entry)
})

const data = (part) => ({ ...ENTRY, data: { ...ENTRY.data, ...part } })
const course = (part) => data({ courses: [{ ...COURSES[0], ...part }] })

test.each([
  ['없음', undefined],
  ['글자', 'x'],
  ['출발지 없음', { ...ENTRY, start: null }],
  ['조건 없음', { ...ENTRY, conditions: null }],
  ['코스가 목록이 아님', data({ courses: 'x' })],
  ['없는 카드를 고름', { ...ENTRY, selected: 3 }],
  ['길이 없음', { ...course({ path: null }), selected: 0 }],
  ['길이 비었음', { ...course({ path: { coordinates: [] } }), selected: 0 }],
  ['화장실이 없음', { ...course({ toilets: undefined }), selected: 0 }],
  ['제안의 조건이 없음', { ...data({ courses: [], suggestion: {} }), selected: 0 }],
])('기록이 %s이면 버린다', (_, entry) => {
  expect(readCourses({ courses: entry })).toBeNull()
})

test('다른 기록에는 코스가 없다', () => {
  expect(readCourses(null)).toBeNull()
  expect(readCourses({ search: true })).toBeNull()
})
