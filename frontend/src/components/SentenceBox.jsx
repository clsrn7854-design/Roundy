import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { request } from '../lib/api.js'
import { understoodText } from '../lib/courseText.js'
import { SubmitButton, TextField } from './fields.jsx'
import './SentenceBox.css'

const EMPTY = '원하는 코스를 적어 주세요.'
const FAILED = {
  not_understood:
    '거리나 조건을 찾지 못했어요. "3km 평지", "5km 화장실 있는 곳"처럼 적어 주세요. 거리는 2~10km까지 돼요.',
  unavailable: '지금은 문장으로 찾을 수 없어요. 거리와 조건을 직접 골라 주세요.',
}

/**
 * 문장으로 조건 고르기. 찾은 조건을 onApply({distance_km, flat, toilet})로 알리고, 코스는 찾지 않는다.
 * edits는 사용자가 조건을 직접 고친 횟수다. 답을 기다리는 동안 바뀌면 그 답을 버린다.
 */
export function SentenceBox({ edits, onApply }) {
  const [open, setOpen] = useState(false)
  const toggle = useRef(null)
  return (
    <>
      <button
        ref={toggle}
        type="button"
        className="sentence-toggle"
        aria-label={open ? '문장 칸 닫기' : undefined}
        onClick={() => {
          setOpen(!open)
          toggle.current.focus()
        }}
      >
        {open ? '닫기' : '문장으로'}
      </button>
      {open && <SentenceForm edits={edits} onApply={onApply} />}
    </>
  )
}

function SentenceForm({ edits, onApply }) {
  const input = useRef(null)
  const [text, setText] = useState('')
  const [message, setMessage] = useState('')
  // 보낸 문장과 그때의 edits.
  const [sent, setSent] = useState(null)
  const waiting = sent?.edits === edits ? sent : null

  useEffect(() => {
    input.current.focus()
  }, [])

  const finish = useEffectEvent((answer) => {
    setSent(null)
    setMessage(answer.message)
    if (answer.conditions) onApply(answer.conditions)
  })

  useEffect(() => {
    if (!waiting) return
    let left = false
    ask(waiting.text).then((answer) => !left && finish(answer))
    return () => {
      left = true
    }
  }, [waiting])

  function onSubmit(event) {
    event.preventDefault()
    if (waiting) return
    const trimmed = text.trim()
    if (!trimmed) {
      setMessage(EMPTY)
      input.current.focus()
      return
    }
    setMessage('')
    setSent({ text: trimmed, edits })
  }

  return (
    <form className="sentence" onSubmit={onSubmit} noValidate>
      <TextField
        ref={input}
        label="원하는 코스"
        type="text"
        autoComplete="off"
        maxLength={200}
        placeholder="퇴근 후 5km 평지 화장실"
        hint="거리, 평지, 화장실을 알아들어요. AI가 읽으니 연락처는 적지 마세요."
        value={text}
        onChange={({ target }) => {
          setText(target.value)
          if (message === EMPTY) setMessage('')
        }}
      >
        <SubmitButton kind="plain" sending={waiting !== null}>
          {waiting ? '읽는 중…' : '적용'}
        </SubmitButton>
      </TextField>
      {/* 화면 낭독기는 이미 있던 영역의 글이 바뀔 때만 확실히 읽으므로 비어 있어도 둔다. */}
      <p className="sentence-message" role="status">
        {message}
      </p>
    </form>
  )
}

/** 문장을 보내고 { message, conditions? }로 바꾼다. */
async function ask(text) {
  try {
    const { status, conditions } = await request('/ai/parse', { method: 'POST', body: { text } })
    if (status !== 'ok') return { message: FAILED[status] }
    return { message: understoodText(conditions), conditions }
  } catch (error) {
    return { message: error.message }
  }
}
