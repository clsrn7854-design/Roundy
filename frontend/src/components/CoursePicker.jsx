import { useEffect, useRef, useState } from 'react'
import { CUSTOM, joinDistance, PRESETS } from '../lib/courseConditions.js'
import { DISTANCE_RULE } from '../lib/rules.js'
import { Choice, Toggle } from './choices.jsx'
import { TextField } from './fields.jsx'
import './CoursePicker.css'

/** 거리와 조건 고르기. 규칙에 맞을 때만 onFind({distance_km, flat, toilet})를 부른다. */
export function CoursePicker({ draft, onChange, onFind, findButton }) {
  const formRef = useRef(null)
  const moveFocus = useRef(false)
  const [wrong, setWrong] = useState(false)
  const { choice, customDistance, flat, toilet } = draft

  // 칸과 안내가 화면에 나온 뒤에 커서를 옮겨야 화면 낭독기가 함께 읽는다.
  useEffect(() => {
    if (!moveFocus.current) return
    moveFocus.current = false
    formRef.current.elements.distance?.focus()
  }, [choice, wrong])

  function changeDistance(part) {
    moveFocus.current = part.choice === CUSTOM && choice !== CUSTOM
    setWrong(false)
    onChange(part)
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
    <form ref={formRef} className="picker" onSubmit={onSubmit} noValidate>
      <h2>얼마나 뛸까요?</h2>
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
        <Toggle on={flat} onClick={() => onChange({ flat: !flat })}>
          평지 위주
        </Toggle>
        <Toggle on={toilet} onClick={() => onChange({ toilet: !toilet })}>
          화장실 포함
        </Toggle>
      </div>
      <button ref={findButton} type="submit" className="button button-main">
        코스 찾기
      </button>
    </form>
  )
}
