import { render, screen } from '@testing-library/react'
import { useLayoutEffect, useRef } from 'react'
import { expect, test } from 'vitest'
import { useForm } from './useForm.js'

const INITIAL = { name: '' }

function Host({ sends = false }) {
  const button = useRef(null)
  const { form, field } = useForm({
    initial: INITIAL,
    validate: () => ({ name: '이름을 써 주세요.' }),
    // 장소 창처럼 그릴 때마다 새로 만든다.
    others: {},
  })
  const { value, error, onChange } = field('name')
  // 다시 그린 뒤의 일이 끝나기 전에 보낸다.
  useLayoutEffect(() => {
    if (sends) button.current.click()
  }, [sends])
  return (
    <form {...form}>
      <input name="name" aria-label="이름" value={value} onChange={onChange} />
      {error && <p>{error}</p>}
      <button ref={button}>저장</button>
    </form>
  )
}

test('다른 이유로 다시 그리는 중에 보내도 틀린 칸으로 커서가 간다', () => {
  const { rerender } = render(<Host />)
  rerender(<Host sends />)
  screen.getByText('이름을 써 주세요.')
  expect(document.activeElement).toBe(screen.getByLabelText('이름'))
})
