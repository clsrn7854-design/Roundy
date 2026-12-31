// 입력 규칙과 안내 문장. 서버의 규칙(backend/app/schemas의 members.py, favorites.py, saved_places.py)과 같아야 한다.
// 문제가 없으면 null, 있으면 화면에 보여줄 문장을 돌려준다.

const EMAIL = /^[!-?A-~]+@[!-?A-~]+\.[!-?A-~]+$/
const EMAIL_SHAPE = '이메일 모양을 확인해 주세요. 예: runner@example.com'
const PASSWORD_LENGTH = '비밀번호는 8자 이상 64자 이하로 써 주세요.'

/** 서버가 422로 틀린 칸만 알려줄 때 그 칸 아래에 보여줄 문장. */
export const REJECTED = {
  email: EMAIL_SHAPE,
  password: PASSWORD_LENGTH,
  nickname: '쓸 수 없는 글자가 있어요. 다른 닉네임을 써 주세요.',
  name: '쓸 수 없는 글자가 있어요. 다른 이름을 써 주세요.',
  label: '쓸 수 없는 글자가 있어요. 다른 이름을 써 주세요.',
}

export const COURSE_NAME_MAX = 30
export const PLACE_LABEL_MAX = 20
export const PLACE_MAX = 5

/** 파이썬의 len처럼 센다. text.length는 이모지 하나를 2로 센다. */
function countCharacters(text) {
  return [...text].length
}

export function blankEmailError(text) {
  return text.trim() ? null : '이메일을 입력해 주세요.'
}

export function blankPasswordError(text) {
  return text ? null : '비밀번호를 입력해 주세요.'
}

export function emailError(text) {
  const email = text.trim()
  return blankEmailError(email) ?? (email.length <= 254 && EMAIL.test(email) ? null : EMAIL_SHAPE)
}

export function newPasswordError(text) {
  const length = countCharacters(text)
  return blankPasswordError(text) ?? (length >= 8 && length <= 64 ? null : PASSWORD_LENGTH)
}

export function nicknameError(text) {
  const length = countCharacters(text.trim())
  return length >= 1 && length <= 20 ? null : '닉네임은 1자 이상 20자 이하로 써 주세요.'
}

export const DISTANCE_RULE = '2km부터 10km까지, 소수 첫째 자리까지 쓸 수 있어요.'
export const PACE_RULE = '3분 0초부터 15분 0초까지 쓸 수 있어요. 초는 0~59예요.'

export function courseNameError(text) {
  const length = countCharacters(text.trim())
  return length >= 1 && length <= COURSE_NAME_MAX ? null : '이름은 1자 이상 30자 이하로 써 주세요.'
}

export function placeLabelError(text) {
  const length = countCharacters(text.trim())
  return length >= 1 && length <= PLACE_LABEL_MAX ? null : '이름은 1자 이상 20자 이하로 써 주세요.'
}

/** 직접 적은 거리(km). 규칙에 맞지 않으면 null. */
export function parseDistance(text) {
  if (!/^\d{1,2}(\.\d)?$/.test(text.trim())) return null
  const distance = Number(text)
  return distance >= 2 && distance <= 10 ? distance : null
}

/** 1km에 걸리는 초. 규칙에 맞지 않으면 null. */
export function parsePace(minutes, seconds) {
  const parts = [minutes.trim(), seconds.trim()]
  if (!parts.every((part) => /^\d{1,2}$/.test(part))) return null
  const [min, sec] = parts.map(Number)
  const pace = min * 60 + sec
  return sec <= 59 && pace >= 180 && pace <= 900 ? pace : null
}
