import { useEffect, useId, useRef, useState } from 'react'
import { FormMessage, StatusMessage, SubmitButton, TextField } from '../components/fields.jsx'
import { request } from '../lib/api.js'
import { DISTANCE_RULE, PACE_RULE, parseDistance, parsePace } from '../lib/rules.js'

const PRESETS = [3, 5, 10]
const NONE = 'none'
const CUSTOM = 'custom'

/** 저장된 값을 화면에서 고친 모양으로 바꾼다. */
function toDraft({ distance_km: distance, flat, pace_sec_per_km: pace }) {
  const custom = distance !== null && !PRESETS.includes(distance)
  return {
    choice: custom ? CUSTOM : (distance ?? NONE),
    customDistance: custom ? String(distance) : '',
    flat,
    minutes: String(Math.floor(pace / 60)),
    seconds: String(pace % 60),
  }
}

/** 화면에서 고친 값을 서버에 보낼 모양으로 바꾼다. 규칙에 맞지 않는 항목은 undefined다. */
function toPreferences({ choice, customDistance, flat, minutes, seconds }) {
  let distance = choice
  if (choice === NONE) distance = null
  if (choice === CUSTOM) distance = parseDistance(customDistance) ?? undefined
  return {
    distance_km: distance,
    flat,
    pace_sec_per_km: parsePace(minutes, seconds) ?? undefined,
  }
}

function Choice({ pressed, onClick, children }) {
  return (
    <button type="button" className="choice" aria-pressed={pressed} onClick={onClick}>
      {children}
    </button>
  )
}

/** 켜고 끄는 버튼에 쓴다. 켜졌는지는 aria-pressed가 알리므로 화면 낭독기에는 숨긴다. */
function CheckMark() {
  return (
    <svg className="choice-check" aria-hidden="true" viewBox="0 0 24 24">
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  )
}

function Group({ label, children }) {
  const id = useId()
  return (
    <div className="field" role="group" aria-labelledby={id}>
      <span id={id} className="group-label">
        {label}
      </span>
      {children}
    </div>
  )
}

/** preferences는 저장된 값, onSaved는 서버가 돌려준 새 값을 받는다. */
export function PreferencesForm({ preferences, onSaved }) {
  const [draft, setDraft] = useState(() => toDraft(preferences))
  const [wrong, setWrong] = useState([])
  const [result, setResult] = useState(null)
  const [saving, setSaving] = useState(false)
  const formRef = useRef(null)
  // 상태는 다음에 그릴 때 바뀌므로, 보내는 중인지와 그 사이 고쳤는지는 바로 바뀌는 ref로 본다.
  const busy = useRef(false)
  const edited = useRef(false)
  const moveFocus = useRef(false)
  const paceErrorId = useId()

  const next = toPreferences(draft)
  // 바뀐 항목만 보낸다. 규칙에 맞지 않는 항목도 바뀐 것으로 쳐서, 저장을 눌러 이유를 볼 수 있게 한다.
  const changed = Object.keys(next).filter((name) => next[name] !== preferences[name])
  const wrongDistance = wrong.includes('distance_km')
  const wrongPace = wrong.includes('pace_sec_per_km')

  // 안내가 화면에 나온 뒤에 커서를 옮겨야 화면 낭독기가 칸과 안내를 함께 읽는다.
  useEffect(() => {
    if (!moveFocus.current) return
    moveFocus.current = false
    formRef.current.elements[wrongDistance ? 'distance' : 'minutes'].focus()
  }, [wrong, wrongDistance])

  /** name은 서버에 보내는 항목 이름. 그 항목의 오류만 지운다. */
  function change(name, part) {
    edited.current = true
    setDraft((now) => ({ ...now, ...part }))
    setWrong((now) => now.filter((other) => other !== name))
    setResult(null)
  }

  async function onSubmit(event) {
    event.preventDefault()
    if (busy.current || changed.length === 0) return
    setResult(null)
    const invalid = changed.filter((name) => next[name] === undefined)
    if (invalid.length > 0) {
      moveFocus.current = true
      setWrong(invalid)
      return
    }
    busy.current = true
    edited.current = false
    setSaving(true)
    try {
      const body = Object.fromEntries(changed.map((name) => [name, next[name]]))
      onSaved(await request('/users/me/preferences', { method: 'PATCH', body }))
      // 저장하는 동안 다른 값을 골랐다면, 그 값까지 저장된 것처럼 보이지 않게 한다.
      if (!edited.current) setResult({ kind: 'success', text: '저장했어요.' })
    } catch (error) {
      setResult({ kind: 'error', text: error.message })
    } finally {
      busy.current = false
      setSaving(false)
    }
  }

  const chooseDistance = (choice) => change('distance_km', { choice })

  const paceInput = (name, label) => (
    <input
      name={name}
      type="text"
      inputMode="numeric"
      aria-label={label}
      aria-invalid={wrongPace ? true : undefined}
      aria-describedby={wrongPace ? paceErrorId : undefined}
      value={draft[name]}
      onChange={(event) => change('pace_sec_per_km', { [name]: event.target.value })}
    />
  )

  return (
    <form className="form" ref={formRef} onSubmit={onSubmit} noValidate>
      <Group label="기본 거리">
        <div className="choices">
          <Choice pressed={draft.choice === NONE} onClick={() => chooseDistance(NONE)}>
            정하지 않음
          </Choice>
          {PRESETS.map((km) => (
            <Choice key={km} pressed={draft.choice === km} onClick={() => chooseDistance(km)}>
              {km}km
            </Choice>
          ))}
          <Choice pressed={draft.choice === CUSTOM} onClick={() => chooseDistance(CUSTOM)}>
            직접 입력
          </Choice>
        </div>
        {draft.choice === CUSTOM && (
          <TextField
            label="직접 입력한 거리 (km)"
            name="distance"
            type="text"
            inputMode="decimal"
            error={wrongDistance ? DISTANCE_RULE : null}
            value={draft.customDistance}
            onChange={(event) => change('distance_km', { customDistance: event.target.value })}
          />
        )}
      </Group>

      <Group label="길">
        <div className="choices">
          <Choice pressed={draft.flat} onClick={() => change('flat', { flat: !draft.flat })}>
            {draft.flat && <CheckMark />}
            평지 위주
          </Choice>
        </div>
      </Group>

      <Group label="평소 페이스 (1km에 걸리는 시간)">
        <div className="pace">
          {paceInput('minutes', '페이스 분')}
          <span>분</span>
          {paceInput('seconds', '페이스 초')}
          <span>초</span>
        </div>
        {wrongPace && (
          <p id={paceErrorId} className="field-error">
            {PACE_RULE}
          </p>
        )}
      </Group>

      {result?.kind === 'error' && <FormMessage>{result.text}</FormMessage>}
      <StatusMessage>{result?.kind === 'success' && result.text}</StatusMessage>
      <SubmitButton sending={saving} blocked={changed.length === 0}>
        {saving ? '저장 중…' : '선호 조건 저장'}
      </SubmitButton>
    </form>
  )
}
