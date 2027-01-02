import { use, useCallback, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import { Link, UNSAFE_DataRouterContext, useLocation, useNavigate } from 'react-router'
import { CourseCards } from '../components/CourseCards.jsx'
import { NoCourses, SearchFailed, Searching } from '../components/CoursePanel.jsx'
import { CoursePicker } from '../components/CoursePicker.jsx'
import { IndexCard } from '../components/IndexCard.jsx'
import { MapMessage } from '../components/MapMessage.jsx'
import { MapView } from '../components/MapView.jsx'
import { Retry } from '../components/Retry.jsx'
import { SearchDialog } from '../components/SearchDialog.jsx'
import { request } from '../lib/api.js'
import { splitDistance, useCourseConditions } from '../lib/courseConditions.js'
import { readCourses } from '../lib/courseHistory.js'
import { conditionsText } from '../lib/courseText.js'
import { contains } from '../lib/region.js'
import { getEndReason, useSession } from '../lib/session.js'
import { readStart, saveStart } from '../lib/startPoint.js'
import { useWide } from '../lib/useWide.js'
import './MapPage.css'

// 서버는 10초에 멈추고 이유를 보낸다. 그 답을 받을 수 있게 더 오래 기다린다.
const GENERATE_TIMEOUT_MS = 15_000

/** 지금 보여줄 모습. entry는 방문 기록에 둔 코스(lib/courseHistory.js)다. */
function viewOf(entry, failure) {
  if (!entry) return 'pick'
  if (entry.data) return entry.data.courses.length > 0 ? 'list' : 'empty'
  return failure?.id === entry.id ? 'failed' : 'searching'
}

export function MapPage() {
  const session = useSession()
  const { pathname, search, state, key } = useLocation()
  const navigate = useNavigate()
  const { router } = use(UNSAFE_DataRouterContext)
  const wide = useWide()
  const title = useRef(null)
  // 위쪽 출발지 칸. 코스를 볼 때는 그 자리의 "조건 바꾸기"다.
  const topButton = useRef(null)
  const findButton = useRef(null)
  const panelTitle = useRef(null)

  const [region, setRegion] = useState(null)
  const [regionError, setRegionError] = useState(null)
  const [regionLoading, setRegionLoading] = useState(true)
  const [start, setStart] = useState(null)
  // 지도를 옮길 곳. 핀만 옮길 때는 바꾸지 않는다.
  const [center, setCenter] = useState(null)
  // { id, text, previous, stays }. id가 바뀌면 10초를 다시 센다.
  const [message, setMessage] = useState(null)

  const { draft, change, pace } = useCourseConditions(session)
  const [failure, setFailure] = useState(null)
  const [attempt, setAttempt] = useState(0)
  // 이 화면에서 시작한 찾기. 새로고침한 뒤에 남은 "찾는 중"과 구분한다.
  const asked = useRef(null)
  const entry = region && readCourses(state)
  const view = viewOf(entry, failure)
  const shownStart = entry ? entry.start : start

  const loadRegion = useCallback(
    () =>
      request('/region')
        .then((loaded) => {
          const first = readStart(loaded)
          setRegion(loaded)
          setStart(first)
          setCenter(first.location)
          setRegionError(null)
        })
        .catch((e) => setRegionError(e.message))
        .finally(() => setRegionLoading(false)),
    [],
  )

  useEffect(() => {
    loadRegion()
  }, [loadRegion])

  const show = useCallback((next) => {
    setMessage((before) => ({ id: (before?.id ?? 0) + 1, ...next }))
  }, [])
  const hideMessage = useCallback(() => setMessage(null), [])

  // 다른 화면이 넘긴 안내는 한 번만 보여준다. 이동 정보는 새로고침해도 남아서 바로 지운다.
  useEffect(() => {
    if (!state?.notice) return
    // 처음부터 글이 있으면 화면 낭독기가 읽지 않아서, 빈 안내 영역을 그린 다음에 넣는다.
    // oxlint-disable-next-line react/set-state-in-effect
    show({ text: state.notice, stays: true })
    navigate({ pathname, search }, { replace: true })
  }, [state, pathname, search, navigate, show])

  // 다른 탭에서 로그아웃했으면 이 탭이 들고 있던 출발지도 버린다. 집일 수 있다.
  const wasLoggedIn = useRef(session !== null)
  const forgetStart = useEffectEvent(() => {
    if (!region) return
    setStart(region.start)
    setCenter(region.start.location)
    hideMessage()
  })
  useEffect(() => {
    const loggedOut = wasLoggedIn.current && !session && getEndReason() !== 'expired'
    wasLoggedIn.current = session !== null
    // oxlint-disable-next-line react/set-state-in-effect
    if (loggedOut) forgetStart()
  }, [session])

  function changeStart(next) {
    setStart(next)
    saveStart(next)
  }

  /** 지도에서 고른 곳으로 바꾼다. 지역 밖이면 그대로 두고 false를 돌려준다. */
  function pickOnMap(location) {
    if (!contains(region.boundary, location)) {
      show({ text: `지금은 ${region.name}에서 출발하는 코스만 찾을 수 있어요.` })
      return false
    }
    show({ text: '출발지를 옮겼어요', previous: start })
    changeStart({ name: '지도에서 고른 곳', location })
    return true
  }

  function undo() {
    changeStart(message.previous)
    setCenter({ ...message.previous.location })
    hideMessage()
  }

  // 방문 기록을 옮기는 버튼을 빠르게 두 번 누르면 두 번 옮겨져 사이트를 떠날 수 있다.
  const moved = useRef(false)
  useEffect(() => {
    moved.current = false
  }, [key])
  const once = (move) => {
    if (moved.current) return
    moved.current = true
    move()
  }
  const goBack = () => once(() => navigate(-1))

  const keepCourses = useCallback(
    (courses, replace = true) =>
      navigate({ pathname, search }, { replace, state: courses && { courses } }),
    [navigate, pathname, search],
  )

  /** 찾는 중인 기록을 남긴다. 요청은 아래의 effect가 그 기록을 보고 보낸다. */
  function find(conditions, replace = false) {
    once(() => {
      hideMessage()
      asked.current = Date.now()
      keepCourses(
        { id: asked.current, start: shownStart, conditions, data: null, selected: 0 },
        replace,
      )
    })
  }

  function relax(conditions) {
    const { distance_km: distance, flat, toilet } = conditions
    change({ ...splitDistance(distance), flat, toilet })
    find(conditions, true)
  }

  const send = useEffectEvent(async (isLeft) => {
    const { id, start: from, conditions } = entry
    try {
      const data = await request('/courses/generate', {
        method: 'POST',
        body: { start: from.location, ...conditions },
        timeoutMs: GENERATE_TIMEOUT_MS,
      })
      if (!isLeft()) keepCourses({ ...entry, data })
    } catch (error) {
      if (!isLeft()) setFailure({ id, message: error.message, status: error.status })
    }
  })

  const searchingId = entry && !entry.data ? entry.id : null
  useEffect(() => {
    if (searchingId === null) return
    if (asked.current !== searchingId) {
      keepCourses(null)
      return
    }
    // 취소하거나 다른 기록으로 가면 늦게 온 답을 버린다.
    let left = false
    send(() => left)
    return () => {
      left = true
    }
  }, [searchingId, attempt, keepCourses])

  const askReasons = useEffectEvent(() =>
    request('/ai/explain', {
      method: 'POST',
      body: { course_ids: entry.data.courses.map(({ id }) => id), conditions: entry.conditions },
    }).then(
      ({ items }) => Object.fromEntries(items.map((item) => [item.course_id, item.reason])),
      // 기본 문구가 있어서 알리지 않는다. 다시 부르지도 않는다.
      () => ({}),
    ),
  )
  // 기다리는 동안 다른 카드를 골랐을 수 있어서, 답이 온 때의 기록에 더한다.
  // 코스 목록(data)을 새로 만들면 지도가 다시 맞춰지므로 글은 따로 둔다.
  // 주소가 먼저 바뀌고 화면은 나중에 바뀐다. 그 사이에 온 답이 사용자를 되돌리지 않게,
  // 화면이 아니라 라우터의 지금 기록을 본다.
  const keepReasons = useEffectEvent((id, reasons) => {
    const now = readCourses(router.state.location.state)
    if (now?.id === id) keepCourses({ ...now, reasons })
  })

  const unexplainedId = view === 'list' && !entry.reasons ? entry.id : null
  useEffect(() => {
    if (unexplainedId === null) return
    let left = false
    askReasons().then((reasons) => !left && keepReasons(unexplainedId, reasons))
    return () => {
      left = true
    }
  }, [unexplainedId])

  // 판이 바뀌면 누른 버튼이 사라지므로 커서를 새 판으로 옮긴다. 처음 열었을 때는 옮기지 않는다.
  const searchOpen = Boolean(state?.search)
  const shownView = useRef(null)
  useLayoutEffect(() => {
    if (!region) return
    const before = shownView.current
    shownView.current = view
    if (searchOpen) return
    if (before !== null && before !== view) {
      const target = view === 'pick' ? findButton : panelTitle
      target.current.focus()
    } else if (before !== null && document.activeElement === document.body) {
      // 검색 창을 연 버튼이 사라진 뒤에 창을 닫았다.
      topButton.current.focus()
    }
  }, [region, view, searchOpen])

  // 검색 창이 열린 것을 방문 기록에 남긴다. 그래서 휴대폰의 뒤로 가기가 창만 닫는다.
  const openSearch = (replace = false) =>
    navigate({ pathname, search }, { replace, state: { search: true } })
  const closeSearch = () => navigate(-1)

  function pickInSearch({ name, location }) {
    changeStart({ name, location })
    setCenter(location)
    hideMessage()
    closeSearch()
  }

  const select = (index) => keepCourses({ ...entry, selected: index })

  function retry() {
    setFailure(null)
    setAttempt(attempt + 1)
  }

  const picker = view === 'pick' && start && (
    <CoursePicker draft={draft} onChange={change} onFind={find} findButton={findButton} />
  )

  return (
    <div className="app">
      <title>Roundy</title>
      <header className="app-header">
        <h1 ref={title} tabIndex={-1}>
          Roundy
        </h1>
        {entry && (
          <button
            ref={topButton}
            type="button"
            className="start-button"
            aria-label={`조건 바꾸기: ${entry.start.name} · ${conditionsText(entry.conditions)}`}
            onClick={goBack}
          >
            <svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20">
              <path d="M12 4l-6 6 6 6" />
            </svg>
            <span className="start-name">{entry.start.name}</span>
            <span className="start-conditions">{conditionsText(entry.conditions)}</span>
          </button>
        )}
        {start && !entry && (
          <button
            ref={topButton}
            type="button"
            className="start-button"
            aria-haspopup="dialog"
            aria-label={`출발지 ${start.name} 바꾸기`}
            onClick={() => openSearch()}
          >
            <svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20">
              <circle cx="8.5" cy="8.5" r="5.5" />
              <path d="M12.8 12.8L17 17" />
            </svg>
            <span className="start-name">{start.name}</span>
            <span className="start-change">바꾸기</span>
          </button>
        )}
        {wide && picker}
        {session ? <Link to="/mypage">마이페이지</Link> : <Link to="/login">로그인</Link>}
      </header>

      <main>
        <div className="map-area">
          {start && (
            <>
              <IndexCard location={shownStart.location} compact={entry !== null} />
              <MapView
                boundary={region.boundary}
                location={shownStart.location}
                center={center}
                courses={view === 'list' ? entry.data.courses : null}
                selected={entry?.selected}
                locked={entry !== null}
                onPick={pickOnMap}
                onSelect={select}
                returnTo={topButton}
              />
            </>
          )}
          {!start && !regionError && <p className="map-loading">지도를 준비하고 있어요…</p>}
          {regionError && (
            <div className="map-loading">
              <Retry
                message={regionError}
                label="다시 시도"
                busy={regionLoading}
                onRetry={() => {
                  setRegionLoading(true)
                  loadRegion()
                }}
                returnTo={title}
              />
            </div>
          )}
          {/* 화면 낭독기는 이미 있던 영역의 글이 바뀔 때만 확실히 읽으므로 비어 있어도 둔다. */}
          <div className="map-status" role="status">
            {message && (
              <MapMessage
                key={message.id}
                text={message.text}
                onUndo={message.previous && undo}
                onExpire={message.stays ? undefined : hideMessage}
                returnTo={topButton}
              />
            )}
          </div>
        </div>

        {!wide && picker}
        {view === 'searching' && <Searching onCancel={goBack} title={panelTitle} />}
        {view === 'failed' && (
          <SearchFailed
            message={failure.message}
            // 보낸 내용이 틀린 것이면 다시 보내도 같다.
            onRetry={[400, 422].includes(failure.status) ? undefined : retry}
            onBack={goBack}
            title={panelTitle}
          />
        )}
        {view === 'empty' && (
          <NoCourses
            conditions={entry.conditions}
            suggestion={entry.data.suggestion}
            onRelax={relax}
            onChangeStart={() => once(() => openSearch(true))}
            onBack={goBack}
            title={panelTitle}
          />
        )}
        {view === 'list' && (
          <CourseCards
            key={entry.id}
            id={entry.id}
            start={entry.start}
            courses={entry.data.courses}
            reasons={entry.reasons}
            selected={entry.selected}
            onSelect={select}
            pace={pace}
            title={panelTitle}
          />
        )}
      </main>

      {start && state?.search && (
        <SearchDialog region={region} onPick={pickInSearch} onClose={closeSearch} />
      )}
    </div>
  )
}
