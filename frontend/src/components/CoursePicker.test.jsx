import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useRef, useState } from 'react'
import { expect, test, vi } from 'vitest'
import { DISTANCE_RULE } from '../lib/rules.js'
import { CoursePicker } from './CoursePicker.jsx'

function open(part) {
  const onFind = vi.fn()
  function Host() {
    const [draft, setDraft] = useState({
      choice: 5,
      customDistance: '',
      flat: false,
      toilet: false,
      ...part,
    })
    return (
      <CoursePicker
        draft={draft}
        onChange={(next) => setDraft((now) => ({ ...now, ...next }))}
        onFind={onFind}
        findButton={useRef(null)}
      />
    )
  }
  render(<Host />)
  return onFind
}

const press = (name) => userEvent.click(screen.getByRole('button', { name }))
const pressed = (name) => screen.getByRole('button', { name }).getAttribute('aria-pressed')
const field = () => screen.queryByLabelText('직접 입력한 거리 (km)')

test('고른 거리와 조건으로 찾는다', async () => {
  const onFind = open()
  expect(pressed('5km')).toBe('true')
  await press('10km')
  await press('평지 위주')
  await press('화장실 포함')
  expect([pressed('5km'), pressed('10km')]).toEqual(['false', 'true'])
  expect([pressed('평지 위주'), pressed('화장실 포함')]).toEqual(['true', 'true'])
  await press('평지 위주')
  await press('코스 찾기')
  expect(onFind.mock.calls).toEqual([[{ distance_km: 10, flat: false, toilet: true }]])
})

test('직접 입력을 고르면 칸으로 커서가 가고 Enter로 찾는다', async () => {
  const onFind = open()
  expect(field()).toBeNull()
  await press('직접 입력')
  expect(document.activeElement).toBe(field())
  await userEvent.keyboard('4.5{Enter}')
  expect(onFind.mock.calls).toEqual([[{ distance_km: 4.5, flat: false, toilet: false }]])
})

test.each(['1.9', '10.1', '5.55', ' ', ''])(
  '직접 입력이 "%s"이면 찾지 않고 이유를 보여준다',
  async (customDistance) => {
    const onFind = open({ choice: 'custom', customDistance })
    expect(document.activeElement).toBe(document.body)
    await press('코스 찾기')
    expect(onFind).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(field())
    expect(field().getAttribute('aria-invalid')).toBe('true')
    screen.getByText(DISTANCE_RULE)
  },
)

test('고치거나 다른 거리를 고르면 이유가 사라진다', async () => {
  open({ choice: 'custom', customDistance: '1' })
  await press('코스 찾기')
  await userEvent.type(field(), '0')
  expect(screen.queryByText(DISTANCE_RULE)).toBeNull()
  await userEvent.clear(field())
  await press('코스 찾기')
  await press('3km')
  await press('직접 입력')
  expect(screen.queryByText(DISTANCE_RULE)).toBeNull()
})
