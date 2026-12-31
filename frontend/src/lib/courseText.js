// 코스와 조건을 화면의 글로 바꾼다. 규칙은 docs/specs/course-screen.md의 "코스 카드".
import { ro } from './korean.js'

/** 출발지에서 이보다 가까운 입구는 "바로 앞"이고, 핀과 겹치므로 지도에 따로 그리지 않는다. */
export const NEARBY_M = 50

const DIRECTIONS = {
  n: '북쪽',
  ne: '북동쪽',
  e: '동쪽',
  se: '남동쪽',
  s: '남쪽',
  sw: '남서쪽',
  w: '서쪽',
  nw: '북서쪽',
}

/** 한 곳에서 시작하는 왕복 코스는 장소가 같을 때가 많아서 방향으로 구분한다. */
export function courseName({ place, kind, laps, direction }) {
  if (kind === 'out_and_back') {
    return `${place} 왕복${DIRECTIONS[direction] ? ` · ${DIRECTIONS[direction]}` : ''}`
  }
  return laps > 1 ? `${place} ${laps}바퀴` : `${place} 순환`
}

export function kmText(meters) {
  return `${(meters / 1000).toFixed(1)}km`
}

/** pace는 1km에 걸리는 초. */
export function timeText(meters, pace) {
  const minutes = Math.round((meters * pace) / 60_000)
  if (minutes < 60) return `${minutes}분`
  const rest = minutes % 60
  return `${Math.floor(minutes / 60)}시간${rest ? ` ${rest}분` : ''}`
}

export function accessText(meters) {
  if (meters < NEARBY_M) return '바로 앞'
  const tens = Math.round(meters / 10) * 10
  return tens < 1000 ? `${tens}m` : kmText(meters)
}

export function paceText(pace) {
  const seconds = pace % 60
  return `${Math.floor(pace / 60)}분${seconds ? ` ${seconds}초` : ''}`
}

export function conditionsText({ distance_km: km, flat, toilet }) {
  return [`${km}km`, flat && '평지', toilet && '화장실'].filter(Boolean).join(' · ')
}

/** 문장에서 찾은 조건. 말하지 않은 것(null)은 빼고, 끄라고 한 것은 "상관없음"으로 적는다. */
export function understoodText({ distance_km: km, flat, toilet }) {
  const words = [
    km !== null && `${km}km`,
    flat !== null && (flat ? '평지 위주' : '평지 상관없음'),
    toilet !== null && (toilet ? '화장실 포함' : '화장실 상관없음'),
  ]
    .filter(Boolean)
    .join(', ')
  return `${words}${ro(words)} 이해했어요. 아래에서 바꿀 수 있어요.`
}

/** 서버가 제안한 조건으로 다시 찾는 버튼의 글. */
export function relaxText(before, after) {
  if (before.distance_km !== after.distance_km) return `${after.distance_km}km로 찾기`
  const noFlat = before.flat && !after.flat
  const noToilet = before.toilet && !after.toilet
  if (noFlat && noToilet) return '두 조건 빼고 찾기'
  return noFlat ? '평지 조건 빼고 찾기' : '화장실 조건 빼고 찾기'
}

/** 걸어도 되는 길인지 확인하지 못한 비율. 1%가 안 되면 null. */
export function unverifiedText(ratio) {
  const percent = Math.round(ratio * 100)
  return percent > 0 ? `보행로 확인 필요 ${percent}%` : null
}
