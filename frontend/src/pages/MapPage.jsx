import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import { IndexCard } from '../components/IndexCard.jsx'
import { MapMessage } from '../components/MapMessage.jsx'
import { MapView } from '../components/MapView.jsx'
import { Retry } from '../components/Retry.jsx'
import { SearchDialog } from '../components/SearchDialog.jsx'
import { request } from '../lib/api.js'
import { contains } from '../lib/region.js'
import { useSession } from '../lib/session.js'
import { readStart, saveStart } from '../lib/startPoint.js'
import './MapPage.css'

export function MapPage() {
  const session = useSession()
  const { pathname, search, state } = useLocation()
  const navigate = useNavigate()
  const title = useRef(null)
  const startButton = useRef(null)

  const [region, setRegion] = useState(null)
  const [regionError, setRegionError] = useState(null)
  const [regionLoading, setRegionLoading] = useState(true)
  const [start, setStart] = useState(null)
  // 지도를 옮길 곳. 핀만 옮길 때는 바꾸지 않는다.
  const [center, setCenter] = useState(null)
  // { id, text, previous, stays }. id가 바뀌면 10초를 다시 센다.
  const [message, setMessage] = useState(null)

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

  // 검색 창이 열린 것을 방문 기록에 남긴다. 그래서 휴대폰의 뒤로 가기가 창만 닫는다.
  const openSearch = () => navigate({ pathname, search }, { state: { search: true } })
  const closeSearch = () => navigate(-1)

  function pickInSearch({ name, location }) {
    changeStart({ name, location })
    setCenter(location)
    hideMessage()
    closeSearch()
  }

  return (
    <div className="app">
      <title>Roundy</title>
      <header className="app-header">
        <h1 ref={title} tabIndex={-1}>
          Roundy
        </h1>
        {start && (
          <button
            ref={startButton}
            type="button"
            className="start-button"
            aria-haspopup="dialog"
            aria-label={`출발지 ${start.name} 바꾸기`}
            onClick={openSearch}
          >
            <svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20">
              <circle cx="8.5" cy="8.5" r="5.5" />
              <path d="M12.8 12.8L17 17" />
            </svg>
            <span className="start-name">{start.name}</span>
            <span className="start-change">바꾸기</span>
          </button>
        )}
        {session ? <Link to="/mypage">마이페이지</Link> : <Link to="/login">로그인</Link>}
      </header>

      <main className="map-area">
        {start && (
          <>
            <IndexCard location={start.location} />
            <MapView
              boundary={region.boundary}
              location={start.location}
              center={center}
              onPick={pickOnMap}
              returnTo={startButton}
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
              returnTo={startButton}
            />
          )}
        </div>
      </main>

      {start && state?.search && (
        <SearchDialog regionName={region.name} onPick={pickInSearch} onClose={closeSearch} />
      )}
    </div>
  )
}
