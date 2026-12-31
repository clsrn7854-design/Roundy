import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { NoCourses, SearchFailed, Searching } from './CoursePanel.jsx'

const press = (name) => userEvent.click(screen.getByRole('button', { name }))
const CONDITIONS = { distance_km: 5, flat: true, toilet: true }

test('찾는 중에는 취소할 수 있다', async () => {
  const onCancel = vi.fn()
  render(<Searching onCancel={onCancel} />)
  screen.getByRole('heading', { name: '코스를 만들고 있어요' })
  await press('취소')
  expect(onCancel).toHaveBeenCalledOnce()
})

test('실패하면 이유와 다시 시도, 조건 바꾸기가 있다', async () => {
  const onRetry = vi.fn()
  const onBack = vi.fn()
  render(<SearchFailed message="오래 걸리고 있어요" onRetry={onRetry} onBack={onBack} />)
  screen.getByRole('heading', { name: '오래 걸리고 있어요' })
  await press('다시 시도')
  await press('조건 바꾸기')
  expect(onRetry).toHaveBeenCalledOnce()
  expect(onBack).toHaveBeenCalledOnce()
})

test('다시 보내도 소용없는 실패에는 다시 시도가 없다', () => {
  render(<SearchFailed message="지역 밖이에요" onBack={() => {}} />)
  expect(screen.getAllByRole('button').map(({ textContent }) => textContent)).toEqual([
    '조건 바꾸기',
  ])
})

test('제안이 있으면 그 조건으로 찾는 버튼을 보여준다', async () => {
  const onRelax = vi.fn()
  const relaxed = { ...CONDITIONS, toilet: false }
  const suggestion = { message: '화장실 조건을 빼면 코스가 있어요.', conditions: relaxed }
  render(<NoCourses conditions={CONDITIONS} suggestion={suggestion} onRelax={onRelax} />)
  screen.getByRole('heading', { name: '5km 코스를 찾지 못했어요' })
  screen.getByText('고른 조건: 5km · 평지 · 화장실')
  screen.getByText(suggestion.message)
  expect(screen.queryByRole('button', { name: '출발지 바꾸기' })).toBeNull()
  await press('화장실 조건 빼고 찾기')
  expect(onRelax.mock.calls).toEqual([[relaxed]])
})

test('제안이 없으면 출발지를 바꾸게 한다', async () => {
  const onChangeStart = vi.fn()
  render(<NoCourses conditions={CONDITIONS} suggestion={null} onChangeStart={onChangeStart} />)
  screen.getByRole('heading', { name: '근처에서 맞는 코스를 찾지 못했어요' })
  screen.getByText('출발지를 바꿔 보세요.')
  screen.getByRole('button', { name: '조건 바꾸기' })
  await press('출발지 바꾸기')
  expect(onChangeStart).toHaveBeenCalledOnce()
})
