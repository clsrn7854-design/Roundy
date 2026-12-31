import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router'
import { CourseMap } from '../components/CourseMap.jsx'
import { FormMessage } from '../components/fields.jsx'
import { Retry } from '../components/Retry.jsx'
import { request } from '../lib/api.js'
import { useCourseConditions } from '../lib/courseConditions.js'
import { BACK_TEXT, readDetail } from '../lib/courseDetail.js'
import { accessText, courseName, kmText, paceText, timeText, unverifiedText } from '../lib/courseText.js'
import { useSession } from '../lib/session.js'
import { useWide } from '../lib/useWide.js'
import { SaveCourse } from './SaveCourse.jsx'
import './DetailPage.css'

export function DetailPage() {
  const { id } = useParams()
  // 주소의 코스가 바뀌면 처음부터 다시 불러온다.
  return <Detail key={id} id={id} />
}

function useCourse(id) {
  const [course, setCourse] = useState(null)
  const [error, setError] = useState(null)
  const [loading, setLoading] = useState(true)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let left = false
    request(`/courses/${encodeURIComponent(id)}`)
      .then((loaded) => !left && setCourse(loaded))
      .catch((failure) => !left && setError(failure))
      .finally(() => !left && setLoading(false))
    return () => {
      left = true
    }
  }, [id, attempt])

  function retry() {
    setLoading(true)
    setAttempt(attempt + 1)
  }

  return { course, error, loading, retry }
}

function Detail({ id }) {
  const { state } = useLocation()
  const { cameFrom, name: givenName, result } = readDetail(state)
  const session = useSession()
  const { pace } = useCourseConditions(session)
  const { course, error, loading, retry } = useCourse(id)
  const wide = useWide()
  const title = useRef(null)
  const name = course ? courseName(course) : (givenName ?? '코스 상세')

  const heading = (
    <h1 ref={title} tabIndex={-1}>
      {name}
    </h1>
  )

  return (
    <div className="detail">
      <title>{`${name} | Roundy`}</title>
      <header className="detail-header">
        <Link className="detail-brand" to="/">
          Roundy
        </Link>
        <Back cameFrom={cameFrom} />
        {!wide && heading}
        <Link className="detail-account" to={session ? '/mypage' : '/login'}>
          {session ? '마이페이지' : '로그인'}
        </Link>
      </header>

      <main>
        {course && (
          <div className="detail-map">
            <CourseMap
              course={course}
              start={result && result.start.location}
              accessM={result && result.access_m}
              returnTo={title}
            />
          </div>
        )}
        <div className="detail-info">
          {wide && heading}
          {course ? (
            <>
              <Values course={course} result={result} pace={pace} />
              <SaveCourse course={course} />
              <Sources />
            </>
          ) : (
            <Unavailable error={error} loading={loading} onRetry={retry} title={title} />
          )}
        </div>
      </main>
    </div>
  )
}

/** 앱 안에서 왔을 때만 방문 기록을 되돌린다. 주소로 들어왔으면 되돌릴 곳이 이 사이트가 아니다. */
function Back({ cameFrom }) {
  const navigate = useNavigate()
  const left = useRef(false)
  const content = (
    <>
      <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24">
        <path d="M15 5l-7 7 7 7" />
      </svg>
      <span>{BACK_TEXT[cameFrom] ?? '지도로'}</span>
    </>
  )
  if (!cameFrom) {
    return (
      <Link className="detail-back" to="/" replace>
        {content}
      </Link>
    )
  }
  return (
    <button
      type="button"
      className="detail-back"
      onClick={() => {
        // 빠르게 두 번 누르면 두 번 돌아가 사이트를 떠날 수 있다.
        if (left.current) return
        left.current = true
        navigate(-1)
      }}
    >
      {content}
    </button>
  )
}

function Unavailable({ error, loading, onRetry, title }) {
  if (!error) return <p>불러오는 중…</p>
  // 다시 불러도 같은 답이 온다.
  if ([404, 422].includes(error.status)) {
    return (
      <>
        <FormMessage>없거나 지워진 코스예요. 코스를 다시 찾아 주세요.</FormMessage>
        <Link className="button button-main" to="/">
          코스 찾으러 가기
        </Link>
      </>
    )
  }
  return (
    <Retry
      message={error.message}
      label="다시 시도"
      busy={loading}
      onRetry={onRetry}
      returnTo={title}
    />
  )
}

function Values({ course, result, pace }) {
  const laps = course.laps > 1
  const unverified = unverifiedText(course.unverified_ratio)
  const parks = course.parks.map(({ name }) => name).filter(Boolean)
  return (
    <>
      {result && (
        <p className="detail-rank">
          {result.rank}위 · {result.score.toFixed(1)}점
        </p>
      )}
      <dl className="detail-values">
        <Value name="거리" more={laps && `한 바퀴 ${kmText(course.distance_m / course.laps)}`}>
          {kmText(course.distance_m)}
        </Value>
        <Value name="예상 시간" more={`1km ${paceText(pace)} 기준`}>
          {timeText(course.distance_m, pace)}
        </Value>
        <Value name="오르막" more={laps && '모든 바퀴 합계'}>
          {course.elevation_gain_m}m
        </Value>
      </dl>
      <dl className="detail-rows">
        {result && <Value name="추천 이유">{result.reason}</Value>}
        {result && (
          <Value name="입구까지" more="코스 거리에 넣지 않았어요">
            {accessText(result.access_m)}
          </Value>
        )}
        <Value name="화장실">
          {course.toilet_count > 0
            ? `코스 100m 안에 ${course.toilet_count}곳`
            : '확인된 화장실 없음'}
        </Value>
        <Value
          name="길 상태"
          more={unverified && '걸어도 되는 길인지 표시가 없는 자전거도로예요'}
          caution={Boolean(unverified)}
        >
          {unverified ?? '모두 확인된 보행로'}
        </Value>
        {parks.length > 0 && <Value name="공원">{parks.join(', ')}</Value>}
      </dl>
    </>
  )
}

function Value({ name, more, caution = false, children }) {
  return (
    <div>
      <dt>{name}</dt>
      <dd className={caution ? 'detail-caution' : undefined}>
        {caution && (
          <svg aria-hidden="true" viewBox="0 0 24 24">
            <path d="M12 4l9 16H3z" />
            <path d="M12 10v4.5M12 17v.4" />
          </svg>
        )}
        {children}
      </dd>
      {more && <dd className="detail-more">{more}</dd>}
    </div>
  )
}

/** 고도 문구는 Copernicus WorldDEM-30 라이선스 제6조가 정한 문장이라 고치지 않는다. */
function Sources() {
  return (
    <section className="detail-sources" aria-labelledby="sources">
      <h2 id="sources">데이터 출처</h2>
      <p>
        길, 공원, 화장실 위치:{' '}
        <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
          © OpenStreetMap 기여자 (ODbL)
        </a>
      </p>
      <p>
        고도:{' '}
        <span lang="en">
          produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space
          GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights
          reserved
        </span>
      </p>
      <p>
        Copernicus 프로그램을 맡은 기관은 Copernicus WorldDEM-30의 이용에 대해 어떤 책임도 지지
        않습니다.
      </p>
    </section>
  )
}
