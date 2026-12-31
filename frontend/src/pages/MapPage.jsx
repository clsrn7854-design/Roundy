import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import { loadKakaoMap } from '../lib/kakaoMap.js'
import { useSession } from '../lib/session.js'
import './MapPage.css'

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:8000'
// MVP 대상 지역인 송파구의 석촌호수
const START_CENTER = { lat: 37.5096, lng: 127.1028 }

/** 다른 화면이 넘긴 안내를 한 번만 보여준다. 이동 정보는 새로고침해도 남아서 바로 지운다. */
function useNotice() {
  const location = useLocation()
  const navigate = useNavigate()
  const [notice] = useState(location.state?.notice)

  useEffect(() => {
    if (location.state?.notice) {
      navigate({ pathname: location.pathname, search: location.search }, { replace: true })
    }
  }, [location, navigate])

  return notice
}

export function MapPage() {
  const session = useSession()
  const notice = useNotice()
  const mapRef = useRef(null)
  const mapCreated = useRef(false)
  const [mapError, setMapError] = useState(null)
  const [health, setHealth] = useState(null)

  useEffect(() => {
    // 개발 모드(StrictMode)는 effect를 두 번 실행하므로 지도는 한 번만 만든다.
    if (mapCreated.current) return
    mapCreated.current = true
    loadKakaoMap()
      .then((kakao) => {
        // 불러오는 동안 다른 화면으로 갔으면 지도를 그릴 자리가 없다.
        if (!mapRef.current) return
        const center = new kakao.maps.LatLng(START_CENTER.lat, START_CENTER.lng)
        const map = new kakao.maps.Map(mapRef.current, { center, level: 5 })
        new kakao.maps.Marker({ map, position: center })
      })
      .catch((e) => setMapError(e.message))
  }, [])

  useEffect(() => {
    fetch(`${API_BASE_URL}/health`)
      .then((res) => res.json())
      .then(setHealth)
      .catch(() => setHealth({ status: 'unreachable', services: {} }))
  }, [])

  return (
    <div className="app">
      <title>Roundy</title>
      <header className="app-header">
        <h1>Roundy</h1>
        <p>오늘 뛰기 좋은 우리 동네 한 바퀴</p>
        {session ? <Link to="/mypage">마이페이지</Link> : <Link to="/login">로그인</Link>}
      </header>

      <main className="map-area">
        <div ref={mapRef} className="map" />
        {mapError && <p className="map-error">{mapError}</p>}
        {notice && (
          <p className="map-notice" role="status">
            {notice}
          </p>
        )}

        <aside className={`health health-${health?.status ?? 'loading'}`}>
          <strong>API {health ? health.status : '확인 중'}</strong>
          {health &&
            Object.entries(health.services).map(([name, state]) => (
              <span key={name}>
                {name}: {state}
              </span>
            ))}
        </aside>
      </main>
    </div>
  )
}
