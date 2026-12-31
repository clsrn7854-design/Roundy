import { expect, test } from 'vitest'
import { eul, ro } from './korean.js'

test.each([
  ['아침 호수 두 바퀴', '로', '를'],
  ['성내천 왕복 · 북쪽', '으로', '을'],
  ['한강 길', '로', '을'],
  ['주말 코스 1', '로', '을'],
  ['주말 코스 3', '으로', '을'],
  ['주말 코스 2', '로', '를'],
  ['morning run', '로', '를'],
  ['달리기 🏃', '로', '를'],
])('"%s" 뒤에는 %s, %s가 온다', (name, afterRo, afterEul) => {
  expect(ro(name)).toBe(afterRo)
  expect(eul(name)).toBe(afterEul)
})
