import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import { NEARBY_M } from '../lib/courseText.js'
import { loadKakaoMap } from '../lib/kakaoMap.js'
import { boundsOf, colorOf, pen, toPoints } from '../lib/mapDrawing.js'
import { MapFrame } from './MapFrame.jsx'

const PARK = { fillOpacity: 0.18 }
// 위, 오른쪽, 아래, 왼쪽. 핀과 표시가 잘리지 않을 만큼만 둔다(낮은 화면에서도 코스가 크게 보인다).
const PADDING = [52, 32, 28, 32]

/**
 * 코스 하나와 지나는 공원을 그린 지도. 눌러도 아무 일도 하지 않는다.
 * start와 accessM은 추천 결과에서 왔을 때만 안다. 모르면 핀 없이 입구를 표시한다.
 */
export function CourseMap({ course, start, accessM, returnTo }) {
  const box = useRef(null)
  const [view, setView] = useState(null)
  const [failed, setFailed] = useState(false)
  const [loading, setLoading] = useState(true)
  const [attempt, setAttempt] = useState(0)

  const create = useEffectEvent(({ maps }) => {
    const latLng = ({ lat, lng }) => new maps.LatLng(lat, lng)
    const center = latLng(toPoints(course)[0])
    const map = new maps.Map(box.current, { center, level: 5 })
    if (start) new maps.Marker({ map, position: latLng(start), draggable: false })
    return { maps, map, latLng }
  })

  const fit = useEffectEvent((created) => {
    const points = toPoints(course)
    const bounds = boundsOf(created, start ? [start, ...points] : points)
    created.map.setBounds(bounds, ...PADDING)
  })

  // 화면을 떠날 때 box가 비는 것과 함께 끊으려고 useLayoutEffect를 쓴다(useEffect의 정리는 더 늦다).
  useLayoutEffect(() => {
    let alive = true
    let observer
    loadKakaoMap()
      .then((kakao) => {
        // 불러오는 동안 다른 화면으로 갔으면 지도를 그릴 자리가 없다.
        if (!alive) return
        const created = create(kakao)
        observer = new ResizeObserver(() => {
          created.map.relayout()
          fit(created)
        })
        observer.observe(box.current)
        setView(created)
        setFailed(false)
      })
      .catch(() => alive && setFailed(true))
      .finally(() => alive && setLoading(false))
    return () => {
      alive = false
      observer?.disconnect()
    }
  }, [attempt])

  const withEntrance = !start || accessM >= NEARBY_M
  useEffect(() => {
    if (!view) return
    const draw = pen(view)
    const fillColor = colorOf('--green')
    for (const { boundary } of course.parks) draw.area(boundary, 1, { ...PARK, fillColor })
    draw.course(course, withEntrance)
    fit(view)
    return draw.clear
  }, [view, course, withEntrance])

  return (
    <MapFrame
      box={box}
      failed={failed}
      loading={loading}
      returnTo={returnTo}
      onRetry={() => {
        setLoading(true)
        setAttempt(attempt + 1)
      }}
    />
  )
}
