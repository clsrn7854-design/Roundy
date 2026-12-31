// 코스를 찾을 거리와 조건. 고친 조건은 탭을 닫을 때까지만 두고, 회원의 선호 조건은 바꾸지 않는다.
import { useEffect, useState } from 'react'
import { request } from './api.js'
import { parseDistance } from './rules.js'

const KEY = 'roundy.conditions'

export const PRESETS = [3, 5, 10]
export const CUSTOM = 'custom'

const FIRST_DISTANCE = 5
const FIRST_PACE = 390

/** 거리(km)를 고르는 버튼과 직접 입력 칸의 값으로 나눈다. */
export function splitDistance(km) {
  return PRESETS.includes(km)
    ? { choice: km, customDistance: '' }
    : { choice: CUSTOM, customDistance: String(km) }
}

/** 고른 거리(km). 직접 입력이 규칙에 맞지 않으면 null. */
export function joinDistance({ choice, customDistance }) {
  return choice === CUSTOM ? parseDistance(customDistance) : choice
}

/** 문장에서 찾은 조건 중 말한 것만 고른 값으로 바꾼다. 말하지 않은 것(null)은 넣지 않는다. */
export function conditionsPart({ distance_km: km, flat, toilet }) {
  return {
    ...(km !== null && splitDistance(km)),
    ...(flat !== null && { flat }),
    ...(toilet !== null && { toilet }),
  }
}

function read() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(KEY))
    const { choice, customDistance, flat, toilet } = saved
    if (
      (PRESETS.includes(choice) || choice === CUSTOM) &&
      typeof customDistance === 'string' &&
      typeof flat === 'boolean' &&
      typeof toilet === 'boolean'
    ) {
      return { choice, customDistance, flat, toilet }
    }
  } catch {
    // 없거나 깨진 값이거나 sessionStorage를 쓸 수 없으면 고친 것이 없는 것으로 본다.
  }
  return null
}

function save(draft) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(draft))
  } catch {
    // 저장할 수 없는 브라우저에서는 이 화면을 떠나면 처음 값으로 돌아간다.
  }
}

/** 로그아웃하거나 선호 조건을 저장하면, 앞에서 고친 조건이 새 처음 값을 가리지 않게 지운다. */
export function clearConditions() {
  try {
    sessionStorage.removeItem(KEY)
  } catch {
    // 저장할 수 없는 브라우저에는 지울 값도 없다.
  }
}

/** 고치는 중인 조건과 페이스. 사용자가 하나라도 고치면 그 뒤로는 회원 설정이 조건을 바꾸지 않는다. */
export function useCourseConditions(session) {
  const token = session?.token
  const [edited, setEdited] = useState(read)
  const [member, setMember] = useState(null)

  useEffect(() => {
    if (!token) return
    let left = false
    request('/users/me').then(
      ({ preferences }) => !left && setMember({ token, preferences }),
      // 설정을 읽지 못해도 처음 값으로 코스를 찾을 수 있다.
      () => {},
    )
    return () => {
      left = true
    }
  }, [token])

  const preferences = token && member?.token === token ? member.preferences : null
  const draft = edited ?? {
    ...splitDistance(preferences?.distance_km ?? FIRST_DISTANCE),
    flat: preferences?.flat ?? false,
    toilet: false,
  }

  function change(part) {
    const next = { ...draft, ...part }
    setEdited(next)
    save(next)
  }

  return { draft, change, pace: preferences?.pace_sec_per_km ?? FIRST_PACE }
}
