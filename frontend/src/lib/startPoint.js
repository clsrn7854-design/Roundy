// 고른 출발지를 탭을 닫을 때까지만 둔다. 카카오 결과는 오래 저장할 수 없고,
// 집 근처일 수 있는 위치를 PC에 남기지 않기 위해 localStorage를 쓰지 않는다.
import { contains } from './region.js'

const KEY = 'roundy.start'

function isStart(value) {
  return (
    typeof value?.name === 'string' &&
    Number.isFinite(value.location?.lat) &&
    Number.isFinite(value.location?.lng)
  )
}

/** 저장한 출발지. 없거나 망가졌거나 서비스 지역 밖이면 지역의 처음 출발지. */
export function readStart(region) {
  try {
    const saved = JSON.parse(sessionStorage.getItem(KEY))
    if (isStart(saved) && contains(region.boundary, saved.location)) return saved
  } catch {
    // 깨진 값이거나 sessionStorage를 쓸 수 없으면 저장한 것이 없는 것으로 본다.
  }
  return region.start
}

/** 집일 수 있는 위치를 다음 사람에게 남기지 않는다. 로그인이 끝날 때 lib/session.js가 부른다. */
export function clearStart() {
  try {
    sessionStorage.removeItem(KEY)
  } catch {
    // 저장할 수 없는 브라우저에는 지울 값도 없다.
  }
}

export function saveStart(start) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(start))
  } catch {
    // 저장할 수 없는 브라우저에서는 이 화면을 떠나면 처음 출발지로 돌아간다.
  }
}
