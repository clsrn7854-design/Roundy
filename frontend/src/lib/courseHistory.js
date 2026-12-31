// 찾은 코스는 방문 기록(location.state.courses)에 둔다. 그래서 뒤로 가기가 결과만 닫고,
// 새로고침하거나 다른 화면에서 돌아와도 다시 요청하지 않는다.
// 모양: { id, start, conditions, data: 서버의 답 또는 null(찾는 중), selected: 고른 카드,
//         reasons: { 코스 번호: AI가 쓴 추천 이유 }. 아직 묻지 않았으면 없다 }

const isPoint = (value) => Number.isFinite(value?.lat) && Number.isFinite(value?.lng)

const isConditions = (value) =>
  Number.isFinite(value?.distance_km) &&
  typeof value.flat === 'boolean' &&
  typeof value.toilet === 'boolean'

const isCourse = (value) =>
  value?.path?.coordinates?.length > 1 && Array.isArray(value.toilets) && value.toilets.every(isPoint)

function isData({ courses, suggestion } = {}, selected) {
  if (!Array.isArray(courses) || !courses.every(isCourse)) return false
  if (courses.length > 0) return selected in courses
  return suggestion === null || isConditions(suggestion?.conditions)
}

/** 방문 기록의 코스. 없거나, 예전 버전이 남긴 것처럼 쓸 수 없는 모양이면 null. */
export function readCourses(state) {
  const entry = state?.courses
  if (typeof entry?.start?.name !== 'string' || !isPoint(entry.start.location)) return null
  if (!isConditions(entry.conditions)) return null
  if (entry.data === null) return entry
  return isData(entry.data, entry.selected) ? entry : null
}
