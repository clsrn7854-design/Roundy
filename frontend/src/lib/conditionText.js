// GET /conditions의 답을 화면의 글로 바꾼다. 값의 뜻은 docs/specs/api.md의 "러닝 컨디션"에 있다.

export const UNKNOWN = '알 수 없음'

export const GRADES = {
  poor: { name: '나쁨', guide: '오늘은 쉬거나 실내에서 뛰는 편이 좋아요.' },
  caution: { name: '주의', guide: '가볍게 뛰는 편이 좋아요.' },
  normal: { name: '보통', guide: '뛰기에 무난해요.' },
  good: { name: '좋음', guide: '지금 뛰기 좋아요.' },
}

const AIR_GRADES = { good: '좋음', normal: '보통', bad: '나쁨', very_bad: '매우 나쁨' }
const PRECIPITATION = { none: '안 와요', rain: '비', snow: '눈', rain_snow: '비와 눈' }

/** 등급이 grade인 먼지의 이름. 둘 다면 함께 적는다. */
function dustNames(air, grade) {
  const names = []
  if (air?.pm10_grade === grade) names.push('미세먼지')
  if (air?.pm25_grade === grade) names.push('초미세먼지')
  return names.join('와 ')
}

export function reasonTexts({ index, air }) {
  const texts = {
    rain: '비가 오고 있어요',
    snow: '눈이 오고 있어요',
    air_very_bad: `${dustNames(air, 'very_bad') || '미세먼지'}가 매우 나쁨이에요`,
    heat_alert: '폭염 특보가 내려졌어요',
    cold_alert: '한파 특보가 내려졌어요',
  }
  return index.reasons.map((reason) => texts[reason])
}

export function lowFactorTexts({ index, weather, air }) {
  const texts = {
    // 8~15°C가 100점이라, 점수가 낮은 기온은 이보다 높거나 낮다.
    temperature: weather?.temperature_c > 15 ? '높은 기온' : '낮은 기온',
    air: `${dustNames(air, 'bad')} 나쁨`,
    rain: `강수확률 ${weather?.precipitation_probability}%`,
    wind: '강한 바람',
  }
  return index.low_factors.map((factor) => texts[factor])
}

const orUnknown = (value, text) => (value == null ? UNKNOWN : text(value))

export const temperatureText = (weather) => orUnknown(weather?.temperature_c, (c) => `${c}°C`)

export function dustText(name, value, grade) {
  return `${name} ${orUnknown(value, (v) => `${AIR_GRADES[grade]} ${v}`)}`
}

export const precipitationText = (weather) =>
  orUnknown(weather?.precipitation, (type) => PRECIPITATION[type])

export const probabilityText = (weather) =>
  `강수확률 ${orUnknown(weather?.precipitation_probability, (percent) => `${percent}%`)}`

export function windText(speed) {
  return orUnknown(speed, (ms) => {
    if (ms < 4) return '약해요'
    return ms < 8 ? '조금 불어요' : '강해요'
  })
}

/** 서버가 준 한국 시각을 그대로 쓴다. Date로 바꾸면 브라우저의 시간대로 보인다. */
const clock = (observedAt) => observedAt.slice(11, 16)

export function baseTime(weather, air) {
  const times = []
  if (weather) times.push(['날씨', clock(weather.observed_at)])
  if (air) times.push(['대기질', clock(air.observed_at)])
  if (times.length === 0) return null
  if (times.length === 2 && times[0][1] === times[1][1]) return `${times[0][1]} 기준`
  return `${times.map((time) => time.join(' ')).join(' · ')} 기준`
}

export function hoursAgo(observedAt, now) {
  return Math.floor((now - Date.parse(observedAt)) / 3_600_000)
}

/** 접었을 때 한 줄로 보여주는 글. */
export function summaryText({ index, weather }) {
  const temperature = temperatureText(weather)
  if (index.status === 'scored') {
    return `${GRADES[index.grade].name} ${index.score} · ${temperature}`
  }
  const headline = index.status === 'indoor' ? '실내 운동 권장' : '계산할 수 없음'
  return `${headline} · ${temperature}`
}
