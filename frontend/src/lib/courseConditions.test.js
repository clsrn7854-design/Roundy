import { act, renderHook, waitFor } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { deferred, failure, fakeApi, logIn, ME } from '../test/helpers.jsx'
import {
  clearConditions,
  joinDistance,
  splitDistance,
  useCourseConditions,
} from './courseConditions.js'
import { getSession, useSession } from './session.js'

const KEY = 'roundy.conditions'
const FIRST = { choice: 5, customDistance: '', flat: false, toilet: false }
const me = (preferences) => ({
  'GET /users/me': { body: { ...ME, preferences: { ...ME.preferences, ...preferences } } },
})

const open = () => renderHook(() => useCourseConditions(useSession())).result

test('거리는 3, 5, 10이 아니면 직접 입력이다', () => {
  expect(splitDistance(10)).toEqual({ choice: 10, customDistance: '' })
  expect(splitDistance(4.5)).toEqual({ choice: 'custom', customDistance: '4.5' })
  expect(joinDistance({ choice: 10, customDistance: '' })).toBe(10)
  expect(joinDistance({ choice: 'custom', customDistance: '4.5' })).toBe(4.5)
  expect(joinDistance({ choice: 'custom', customDistance: '1.9' })).toBeNull()
})

test('로그인하지 않으면 5km, 평지와 화장실 끔, 6분 30초이고 회원 설정을 부르지 않는다', () => {
  const calls = fakeApi()
  const result = open()
  expect(result.current).toMatchObject({ draft: FIRST, pace: 390 })
  expect(calls).toEqual([])
})

test('로그인하면 회원의 거리, 평지, 페이스로 시작한다', async () => {
  logIn()
  fakeApi(me({ distance_km: 7.5, flat: true, pace_sec_per_km: 330 }))
  const result = open()
  await waitFor(() => expect(result.current.pace).toBe(330))
  expect(result.current.draft).toEqual({
    choice: 'custom',
    customDistance: '7.5',
    flat: true,
    toilet: false,
  })
})

test('기본 거리가 없는 회원은 5km다', async () => {
  logIn()
  fakeApi(me({ distance_km: null, pace_sec_per_km: 330 }))
  const result = open()
  await waitFor(() => expect(result.current.pace).toBe(330))
  expect(result.current.draft).toMatchObject({ choice: 5, flat: true })
})

test('늦게 온 회원 설정은 이미 고친 조건을 덮지 않지만 페이스는 쓴다', async () => {
  logIn()
  const { promise, resolve } = deferred()
  fakeApi({ 'GET /users/me': () => promise })
  const result = open()
  act(() => result.current.change({ toilet: true }))
  resolve(me({ distance_km: 10, pace_sec_per_km: 330 })['GET /users/me'])
  await waitFor(() => expect(result.current.pace).toBe(330))
  expect(result.current.draft).toEqual({ ...FIRST, toilet: true })
})

test.each([
  ['서버 오류', failure(500, 'INTERNAL_ERROR'), true],
  ['로그인 만료', failure(401, 'TOKEN_INVALID'), false],
])('%s여도 처음 값으로 쓴다', async (_, reply, stays) => {
  logIn()
  const calls = fakeApi({ 'GET /users/me': reply })
  const result = open()
  await waitFor(() => expect(calls).toHaveLength(1))
  await waitFor(() => expect(getSession() !== null).toBe(stays))
  expect(result.current).toMatchObject({ draft: FIRST, pace: 390 })
})

test('고친 조건은 다시 열어도 남고, 지우면 처음 값이다', () => {
  fakeApi()
  const first = open()
  act(() => first.current.change({ choice: 'custom', customDistance: '4.5' }))
  act(() => first.current.change({ flat: true }))
  const expected = { choice: 'custom', customDistance: '4.5', flat: true, toilet: false }
  expect(open().current.draft).toEqual(expected)
  clearConditions()
  expect(open().current.draft).toEqual(FIRST)
})

test.each([
  ['깨진 글', '{'],
  ['빈 값', 'null'],
  ['없는 거리', JSON.stringify({ ...FIRST, choice: 4 })],
  ['거리 글이 숫자', JSON.stringify({ ...FIRST, choice: 'custom', customDistance: 4 })],
  ['평지가 글자', JSON.stringify({ ...FIRST, flat: 'no' })],
  ['화장실이 없음', JSON.stringify({ choice: 5, customDistance: '', flat: false })],
])('저장된 값이 %s이면 처음 값을 쓴다', (_, saved) => {
  fakeApi()
  sessionStorage.setItem(KEY, saved)
  expect(open().current.draft).toEqual(FIRST)
})

test('sessionStorage를 쓸 수 없어도 고칠 수 있다', () => {
  fakeApi()
  const blocked = () => {
    throw new DOMException('막힘', 'SecurityError')
  }
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(blocked)
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(blocked)
  vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(blocked)
  const result = open()
  act(() => result.current.change({ choice: 10 }))
  expect(result.current.draft.choice).toBe(10)
  expect(clearConditions).not.toThrow()
})
