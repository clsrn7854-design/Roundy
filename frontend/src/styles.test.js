import { globSync, readFileSync } from 'node:fs'
import { expect, test } from 'vitest'

// px로 적은 글자는 브라우저의 글자 크기 설정을 따르지 않는다.
test('글자 크기는 px로 적지 않는다', () => {
  const files = globSync('src/**/*.css')
  expect(files.length).toBeGreaterThan(0)
  const wrong = files.flatMap((file) =>
    (readFileSync(file, 'utf8').match(/font(-size)?:[^;]*\dpx[^;]*/g) ?? []).map(
      (line) => `${file}: ${line}`,
    ),
  )
  expect(wrong).toEqual([])
})
