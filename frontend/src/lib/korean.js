// 사용자가 적은 이름 뒤에 붙는 조사. 받침을 알 수 없는 글자(영어, 이모지) 뒤에는 받침이 없는 쪽을 쓴다.

const RIEUL = 8
// 숫자를 읽은 소리의 받침. 0은 받침이 없다. (영, 일, 이, 삼, 사, 오, 육, 칠, 팔, 구)
const DIGITS = [21, RIEUL, 0, 16, 0, 0, 1, RIEUL, RIEUL, 0]

/** 끝 글자의 받침 번호. 없으면 0. */
function finalSound(text) {
  const last = text.at(-1) ?? ''
  if (/[0-9]/.test(last)) return DIGITS[last]
  return /[가-힣]/.test(last) ? (last.charCodeAt(0) - 0xac00) % 28 : 0
}

export const ro = (text) => ([0, RIEUL].includes(finalSound(text)) ? '로' : '으로')

export const eul = (text) => (finalSound(text) ? '을' : '를')
