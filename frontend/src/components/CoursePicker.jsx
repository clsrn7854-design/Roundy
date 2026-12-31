import { useEffect, useRef, useState } from 'react'
import { conditionsPart, CUSTOM, joinDistance, PRESETS } from '../lib/courseConditions.js'
import { DISTANCE_RULE } from '../lib/rules.js'
import { Choice, Toggle } from './choices.jsx'
import { TextField } from './fields.jsx'
import { SentenceBox } from './SentenceBox.jsx'
import './CoursePicker.css'

/** 거리와 조건 고르기. 규칙에 맞을 때만 onFind({distance_km, flat, toilet})를 부른다. */
export function CoursePicker({ draft, onChange, onFind, findButton }) {
  const formRef = useRef(null)
  const moveFocus = useRef(false)
  const [wrong, setWrong] = useState(false)
  // 직접 고친 횟수. 문장을 읽는 동안 늘어나면 늦게 온 답을 버린다.
  const [edits, setEdits] = useState(0)
  const { choice, customDistance, flat, toilet } = draft

  // 칸과 안내가 화면에 나온 뒤에 커서를 옮겨야 화면 낭독기가 함께 읽는다.
  useEffect(() => {
    if (!moveFocus.current) return
    moveFocus.current = false
    formRef.current.elements.distance?.focus()
  }, [choice, wrong])

  function edit(part) {
    setEdits(edits + 1)
    onChange(part)
  }

  function changeDistance(part) {
    moveFocus.current = part.choice === CUSTOM && choice !== CUSTOM
    setWrong(false)
    edit(part)
  }

  /** 문장에서 찾은 조건으로 바꾼다. 커서는 문장 칸에 둔다. */
  function apply(conditions) {
    moveFocus.current = false
    setWrong(false)
    onChange(conditionsPart(conditions))
  }

  function onSubmit(event) {
    event.preventDefault()
    const distance = joinDistance(draft)
    if (distance === null) {
      setWrong(true)
      moveFocus.current = !wrong
      if (wrong) formRef.current.elements.distance.focus()
      return
    }
    onFind({ distance_km: distance, flat, toilet })
  }

  return (
    <div className="picker">
      <h2>얼마나 뛸까요?</h2>
      {/* 문장 칸의 Enter가 코스를 찾지 않게 폼을 나눈다. */}
      <SentenceBox edits={edits} onApply={apply} />
      <form ref={formRef} className="picker-form" onSubmit={onSubmit} noValidate>
        <div className="choices" role="group" aria-label="거리">
          {PRESETS.map((km) => (
            <Choice key={km} pressed={choice === km} onClick={() => changeDistance({ choice: km })}>
              {km}km
            </Choice>
          ))}
          <Choice pressed={choice === CUSTOM} onClick={() => changeDistance({ choice: CUSTOM })}>
            직접 입력
          </Choice>
        </div>
        {choice === CUSTOM && (
          <TextField
            label="직접 입력한 거리 (km)"
            name="distance"
            type="text"
            inputMode="decimal"
            autoComplete="off"
            error={wrong && DISTANCE_RULE}
            value={customDistance}
            onChange={({ target }) => changeDistance({ customDistance: target.value })}
          />
        )}
        <div className="choices" role="group" aria-label="조건">
          <Toggle on={flat} onClick={() => edit({ flat: !flat })}>
            평지 위주
          </Toggle>
          <Toggle on={toilet} onClick={() => edit({ toilet: !toilet })}>
            화장실 포함
          </Toggle>
        </div>
        <button ref={findButton} type="submit" className="button button-main">
          코스 찾기
        </button>
      </form>
    </div>
  )
}
