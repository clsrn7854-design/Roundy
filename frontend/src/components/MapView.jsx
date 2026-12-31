import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { loadKakaoMap } from '../lib/kakaoMap.js'
import { Retry } from './Retry.jsx'
import './MapView.css'

// 카카오맵은 두 번 누르면(확대) click을 두 번 보낸다. 이만큼 기다려 한 번인지 확인한다.
const DOUBLE_CLICK_MS = 300

const toLocation = (latLng) => ({ lat: latLng.getLat(), lng: latLng.getLng() })

/**
 * 출발지 핀이 있는 지도. 누르거나 핀을 끌면 onPick(위치)를 부르고, false가 돌아오면 핀을 되돌린다.
 * center는 지도를 옮기고 싶을 때만 새 값으로 바꾼다. 핀만 옮기면 보던 곳이 움직이지 않는다.
 */
export function MapView({ boundary, location, center, onPick, returnTo }) {
  const box = useRef(null)
  const [view, setView] = useState(null)
  const [failed, setFailed] = useState(false)
  const [loading, setLoading] = useState(true)
  const [attempt, setAttempt] = useState(0)

  const create = useEffectEvent(({ maps }) => {
    const latLng = ({ lat, lng }) => new maps.LatLng(lat, lng)
    const map = new maps.Map(box.current, { center: latLng(center), level: 5 })
    // clickable: 핀을 누른 것을 지도를 누른 것으로 보지 않는다.
    const marker = new maps.Marker({
      map,
      position: latLng(location),
      draggable: true,
      clickable: true,
    })
    const color = getComputedStyle(document.documentElement).getPropertyValue('--green')
    for (const ring of boundary.coordinates.flat()) {
      new maps.Polyline({
        map,
        path: ring.map(([lng, lat]) => latLng({ lat, lng })),
        strokeWeight: 3,
        strokeColor: color.trim() || undefined,
        strokeOpacity: 0.7,
      })
    }
    return { maps, map, marker, latLng }
  })

  const pick = useEffectEvent((picked) => onPick(picked))
  const drop = useEffectEvent((marker, latLng) => {
    if (!onPick(toLocation(marker.getPosition()))) marker.setPosition(latLng(location))
  })

  useEffect(() => {
    let alive = true
    let timer
    let lastClick = -Infinity
    let onResize
    loadKakaoMap()
      .then((kakao) => {
        // 불러오는 동안 다른 화면으로 갔으면 지도를 그릴 자리가 없다.
        if (!alive) return
        const created = create(kakao)
        const { maps, map, marker, latLng } = created
        maps.event.addListener(map, 'click', (event) => {
          clearTimeout(timer)
          const now = Date.now()
          const again = now - lastClick < DOUBLE_CLICK_MS
          lastClick = now
          if (again) return
          const picked = toLocation(event.latLng)
          timer = setTimeout(() => pick(picked), DOUBLE_CLICK_MS)
        })
        maps.event.addListener(marker, 'dragend', () => drop(marker, latLng))
        // 카카오맵은 크기가 바뀌면 왼쪽 위를 기준으로 남아 핀이 화면 밖으로 밀린다.
        // 보던 가운데를 기억했다가 돌려놓는다. 밀린 뒤의 idle이 resize보다 먼저 오므로,
        // 크기가 그대로일 때의 가운데만 기억한다.
        const size = () => `${box.current.clientWidth}x${box.current.clientHeight}`
        let lastSize = size()
        let middle = map.getCenter()
        maps.event.addListener(map, 'idle', () => {
          if (size() === lastSize) middle = map.getCenter()
        })
        onResize = () => {
          lastSize = size()
          map.relayout()
          map.setCenter(middle)
        }
        window.addEventListener('resize', onResize)
        setView(created)
        setFailed(false)
      })
      .catch(() => alive && setFailed(true))
      .finally(() => alive && setLoading(false))
    return () => {
      alive = false
      clearTimeout(timer)
      window.removeEventListener('resize', onResize)
    }
  }, [attempt])

  useEffect(() => {
    view?.marker.setPosition(view.latLng(location))
  }, [view, location])

  useEffect(() => {
    view?.map.setCenter(view.latLng(center))
  }, [view, center])

  return (
    <div className="map-view">
      <div ref={box} className="map" />
      {failed && (
        <div className="map-failed">
          <Retry
            message="지도를 불러오지 못했어요"
            busy={loading}
            returnTo={returnTo}
            onRetry={() => {
              setLoading(true)
              setAttempt(attempt + 1)
            }}
          />
        </div>
      )}
      <a
        className="map-credit"
        href="https://www.openstreetmap.org/copyright"
        target="_blank"
        rel="noreferrer"
      >
        © OpenStreetMap
      </a>
    </div>
  )
}
