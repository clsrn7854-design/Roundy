// 상세 화면으로 가는 링크와, 그때 방문 기록에 함께 넘긴 값. 새로고침하거나 로그인하고 와도 남는다.
import { courseName } from './courseText.js'

/** 왔던 화면으로 돌아가는 버튼의 글. */
export const BACK_TEXT = { courses: '추천 코스로', mypage: '마이페이지로' }

/**
 * cameFrom은 BACK_TEXT의 이름. result는 추천 결과에서만 아는 { rank, score, reason, access_m, start }다.
 * name은 코스를 받는 동안 제목으로 쓴다.
 */
export function detailLink(course, cameFrom, result) {
  return {
    to: `/courses/${course.id}`,
    state: { cameFrom, name: courseName(course), result },
  }
}

function isResult(value) {
  return (
    [
      value?.rank,
      value?.score,
      value?.access_m,
      value?.start?.location?.lat,
      value?.start?.location?.lng,
    ].every(Number.isFinite) && typeof value.reason === 'string'
  )
}

/** 방문 기록에서 꺼낸 값. 없거나 망가진 것은 null이다. */
export function readDetail(state) {
  return {
    cameFrom: BACK_TEXT[state?.cameFrom] ? state.cameFrom : null,
    name: typeof state?.name === 'string' ? state.name : null,
    result: isResult(state?.result) ? state.result : null,
  }
}
