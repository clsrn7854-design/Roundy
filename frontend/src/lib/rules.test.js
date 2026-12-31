import { expect, test } from 'vitest'
import { emailError, newPasswordError, nicknameError } from './rules.js'

const LONG_EMAIL = `${'a'.repeat(248)}@b.kr`

test.each(['a@b.kr', ' Runner+1@Example.com ', LONG_EMAIL])('쓸 수 있는 이메일: %s', (text) => {
  expect(emailError(text)).toBeNull()
})

test.each(['', '   '])('이메일이 비었음: "%s"', (text) => {
  expect(emailError(text)).toBe('이메일을 입력해 주세요.')
})

test.each(['runner', 'a@b', '@b.kr', 'a b@c.kr', 'a@@b.kr', '러너@b.kr', `${LONG_EMAIL}rr`])(
  '쓸 수 없는 이메일: %s',
  (text) => {
    expect(emailError(text)).toBe('이메일 모양을 확인해 주세요. 예: runner@example.com')
  },
)

test('비밀번호는 8~64자이고 공백도 센다', () => {
  expect(newPasswordError('')).toBe('비밀번호를 입력해 주세요.')
  const wrong = '비밀번호는 8자 이상 64자 이하로 써 주세요.'
  expect(newPasswordError('1234567')).toBe(wrong)
  expect(newPasswordError('가'.repeat(65))).toBe(wrong)
  expect(newPasswordError('123456 ')).toBe(wrong)
  expect(newPasswordError('1234567 ')).toBeNull()
  expect(newPasswordError('👟'.repeat(64))).toBeNull()
})

test('닉네임은 앞뒤 공백을 빼고 1~20자이고 이모지는 한 글자로 센다', () => {
  const wrong = '닉네임은 1자 이상 20자 이하로 써 주세요.'
  expect(nicknameError('   ')).toBe(wrong)
  expect(nicknameError('👟'.repeat(21))).toBe(wrong)
  expect(nicknameError('👟'.repeat(20))).toBeNull()
  expect(nicknameError(` ${'가'.repeat(20)} `)).toBeNull()
})
