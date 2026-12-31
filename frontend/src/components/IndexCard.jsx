import { useId, useRef, useState } from 'react'
import {
  baseTime,
  dustText,
  GRADES,
  hoursAgo,
  lowFactorTexts,
  precipitationText,
  probabilityText,
  reasonTexts,
  summaryText,
  temperatureText,
  UNKNOWN,
  windText,
} from '../lib/conditionText.js'
import { useConditions } from '../lib/useConditions.js'
import { Retry } from './Retry.jsx'
import './IndexCard.css'

const LOADING = '러닝 지수를 불러오고 있어요…'
const FAILED = '러닝 지수를 불러오지 못했어요'

/**
 * 출발지의 러닝 지수. 모바일은 한 줄 요약을 눌러 펼치고, PC는 늘 펼친다(IndexCard.css).
 * compact면 PC도 한 줄로 시작한다.
 */
export function IndexCard({ location, compact = false }) {
  const titleId = useId()
  const detailId = useId()
  const title = useRef(null)
  // compact가 바뀌면 다시 접는다. 펼친 카드가 새로 그린 코스를 가리지 않게 한다.
  const [opened, setOpened] = useState(null)
  const open = opened === compact
  const { data, error, loading, receivedAt, reload } = useConditions(location)
  const summary = data ? summaryText(data) : error ? FAILED : LOADING

  return (
    <section className={`index${compact ? ' index-compact' : ''}`} aria-labelledby={titleId}>
      <button
        type="button"
        className="index-summary"
        aria-expanded={open}
        aria-controls={detailId}
        onClick={() => setOpened(open ? null : compact)}
      >
        {data?.index.status === 'scored' && (
          <span className={`index-dot index-${data.index.grade}`} aria-hidden="true" />
        )}
        <span>{summary}</span>
        <span className="index-more">{open ? '접기' : '자세히'}</span>
      </button>
      {/* 출발지를 바꿔서 값이 달라지면 화면 낭독기가 읽는다. */}
      <p className="visually-hidden" aria-live="polite">
        {summary}
      </p>
      <div id={detailId} className={`index-detail${open ? ' index-open' : ''}`}>
        <h2 id={titleId} ref={title} tabIndex={-1}>
          러닝 지수
        </h2>
        {data && <Detail data={data} receivedAt={receivedAt} />}
        {!data && !error && <p>{LOADING}</p>}
        {(data ? data.index.status === 'unavailable' : error) && (
          <Retry
            message={error ?? '잠시 후 다시 불러와 주세요.'}
            busy={loading}
            onRetry={reload}
            returnTo={title}
          />
        )}
      </div>
    </section>
  )
}

function Detail({ data, receivedAt }) {
  const { weather, air, missing } = data
  const time = baseTime(weather, air)
  return (
    <>
      <Headline data={data} />
      <dl className="index-values">
        <Value name="기온" stale={weather?.stale}>
          {temperatureText(weather)}
        </Value>
        <Value
          name="미세먼지"
          stale={air?.stale}
          more={air && dustText('초미세먼지', air.pm25, air.pm25_grade)}
        >
          {air ? dustText('', air.pm10, air.pm10_grade).trim() : UNKNOWN}
        </Value>
        <Value name="강수" stale={weather?.stale} more={weather && probabilityText(weather)}>
          {precipitationText(weather)}
        </Value>
        <Value
          name="바람"
          stale={weather?.stale}
          more={weather?.wind_speed_ms != null && `${weather.wind_speed_ms}m/s`}
        >
          {windText(weather?.wind_speed_ms)}
        </Value>
      </dl>
      <StaleNote name="날씨는" source={weather} receivedAt={receivedAt} />
      <StaleNote name="대기질은" source={air} receivedAt={receivedAt} />
      {missing.includes('alerts') && (
        <p className="index-note">
          특보를 확인하지 못했어요.{' '}
          <a href="https://www.weather.go.kr/" target="_blank" rel="noreferrer">
            기상청
          </a>
          에서 확인해 주세요.
        </p>
      )}
      {time && <p className="index-time">{time}</p>}
    </>
  )
}

function Headline({ data }) {
  const { status, score, grade } = data.index
  if (status === 'unavailable') {
    return <p className="index-headline">러닝 지수를 계산할 수 없어요</p>
  }
  if (status === 'indoor') {
    return (
      <>
        <p className="index-headline">지금은 실내 운동을 권장해요</p>
        <ul className="index-reasons">
          {reasonTexts(data).map((text) => (
            <li key={text}>{text}</li>
          ))}
        </ul>
      </>
    )
  }
  const low = lowFactorTexts(data)
  return (
    <>
      <p className="index-headline">
        {GRADES[grade].name} <span className="index-score">{score}점</span>
      </p>
      <ScoreBar score={score} />
      <p>{GRADES[grade].guide}</p>
      {low.length > 0 && <p className="index-low">점수를 낮춘 것: {low.join(', ')}</p>}
    </>
  )
}

/** 네 구간 막대. 점수와 등급은 글로도 있어서 화면 낭독기에는 읽히지 않게 한다. */
function ScoreBar({ score }) {
  return (
    <div className="index-bar" aria-hidden="true">
      {Object.entries(GRADES).map(([key, { name }]) => (
        <span key={key} className={`index-part index-part-${key}`}>
          <span className={`index-color index-${key}`} />
          {name}
        </span>
      ))}
      <span className="index-mark" style={{ left: `${score}%` }} />
    </div>
  )
}

function Value({ name, stale, more, children }) {
  return (
    <div>
      <dt>
        {name}
        {stale && <span className="index-stale">오래된 정보</span>}
      </dt>
      <dd>
        {children}
        {more && <span className="index-value-more">{more}</span>}
      </dd>
    </div>
  )
}

function StaleNote({ name, source, receivedAt }) {
  if (!source?.stale) return null
  return (
    <p className="index-note">
      {name} {hoursAgo(source.observed_at, receivedAt)}시간 전 값이라 점수에 넣지 않았어요.
    </p>
  )
}
