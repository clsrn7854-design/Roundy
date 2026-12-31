import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import { NEARBY_M } from '../lib/courseText.js'
import { loadKakaoMap } from '../lib/kakaoMap.js'
import {
  boundsOf,
  colorOf,
  COURSE_PADDING,
  farthest,
  markElement,
  pen,
  toPoints,
} from '../lib/mapDrawing.js'
import { MapFrame } from './MapFrame.jsx'

// 카카오맵은 두 번 누르면(확대) click을 두 번 보낸다. 이만큼 기다려 한 번인지 확인한다.
const DOUBLE_CLICK_MS = 300
const FIRST_LEVEL = 5
const BOUNDARY = { strokeWeight: 3, strokeOpacity: 0.7 }
// 고른 코스도 초록 실선이라, 코스가 보이는 동안에는 구 경계를 가늘고 옅게 한다.
const FAINT_BOUNDARY = { strokeWeight: 2, strokeOpacity: 0.3 }

const toLocation = (latLng) => ({ lat: latLng.getLat(), lng: latLng.getLng() })

/**
 * 출발지 핀이 있는 지도. 누르거나 핀을 끌면 onPick(위치)를 부르고, false가 돌아오면 핀을 되돌린다.
 * locked면 둘 다 하지 않는다.
 * center는 지도를 옮기고 싶을 때만 새 값으로 바꾼다. 핀만 옮기면 보던 곳이 움직이지 않는다.
 * courses가 있으면 코스를 그리고, 출발지와 selected 코스가 모두 보이게 맞춘다.
 */
export function MapView({
  boundary,
  location,
  center,
  courses = null,
  selected = 0,
  locked = false,
  onPick,
  onSelect,
  returnTo,
}) {
  const box = useRef(null)
  // 보던 곳의 가운데. 지도 크기가 바뀌면 이곳으로 돌려놓는다.
  const middle = useRef(null)
  const fitted = useRef(false)
  const [view, setView] = useState(null)
  const [failed, setFailed] = useState(false)
  const [loading, setLoading] = useState(true)
  const [attempt, setAttempt] = useState(0)

  const create = useEffectEvent(({ maps }) => {
    const latLng = ({ lat, lng }) => new maps.LatLng(lat, lng)
    const map = new maps.Map(box.current, { center: latLng(center), level: FIRST_LEVEL })
    // clickable: 핀을 누른 것을 지도를 누른 것으로 보지 않는다.
    const marker = new maps.Marker({
      map,
      position: latLng(location),
      draggable: !locked,
      clickable: true,
    })
    const boundaryLines = boundary.coordinates.flat().map(
      (ring) =>
        new maps.Polyline({
          map,
          path: ring.map(([lng, lat]) => latLng({ lat, lng })),
          strokeColor: colorOf('--green'),
          ...BOUNDARY,
        }),
    )
    return { maps, map, marker, boundaryLines, latLng }
  })

  const pick = useEffectEvent((picked) => {
    if (!locked) onPick(picked)
  })
  const drop = useEffectEvent((marker, latLng) => {
    if (locked || !onPick(toLocation(marker.getPosition()))) marker.setPosition(latLng(location))
  })
  const select = useEffectEvent((index) => onSelect(index))

  const moveTo = useEffectEvent(({ map, latLng }, target) => {
    map.setCenter(latLng(target))
    middle.current = map.getCenter()
  })

  const fit = useEffectEvent((created) => {
    const bounds = boundsOf(created, [location, ...toPoints(courses[selected])])
    created.map.setBounds(bounds, ...COURSE_PADDING)
    fitted.current = true
  })

  const resized = useEffectEvent((created) => {
    // relayout은 부르는 즉시 밀린 가운데로 idle을 알리므로 먼저 꺼내 둔다.
    const before = middle.current
    created.map.relayout()
    if (courses) fit(created)
    else created.map.setCenter(before)
  })

  // 화면을 떠날 때 box가 비는 것과 함께 끊으려고 useLayoutEffect를 쓴다(useEffect의 정리는 더 늦다).
  useLayoutEffect(() => {
    let alive = true
    let timer
    let lastClick = -Infinity
    let observer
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
        // 보던 가운데를 기억했다가 돌려놓는다. 밀린 뒤의 idle이 먼저 올 수 있으므로,
        // 크기가 그대로일 때의 가운데만 기억한다.
        // 창이 그대로여도 지도 아래의 판이 바뀌면 크기가 달라져서 지도 상자를 지켜본다.
        const size = () => `${box.current.clientWidth}x${box.current.clientHeight}`
        let lastSize = size()
        middle.current = map.getCenter()
        maps.event.addListener(map, 'idle', () => {
          if (alive && size() === lastSize) middle.current = map.getCenter()
        })
        observer = new ResizeObserver(() => {
          // 지켜보기 시작할 때도 한 번 온다.
          if (size() === lastSize) return
          lastSize = size()
          resized(created)
        })
        observer.observe(box.current)
        setView(created)
        setFailed(false)
      })
      .catch(() => alive && setFailed(true))
      .finally(() => alive && setLoading(false))
    return () => {
      alive = false
      clearTimeout(timer)
      observer?.disconnect()
    }
  }, [attempt])

  useEffect(() => {
    view?.marker.setPosition(view.latLng(location))
  }, [view, location])

  useEffect(() => {
    view?.marker.setDraggable(!locked)
  }, [view, locked])

  useEffect(() => {
    if (view) moveTo(view, center)
  }, [view, center])

  const showsCourses = courses !== null
  useEffect(() => {
    view?.boundaryLines.forEach((line) =>
      line.setOptions(showsCourses ? FAINT_BOUNDARY : BOUNDARY),
    )
  }, [view, showsCourses])

  useEffect(() => {
    if (!view || !courses) return
    const draw = pen(view)
    courses.forEach((course, i) => {
      const points = toPoints(course)
      const number = (kind) => markElement(kind, String(i + 1), () => select(i))
      if (i !== selected) {
        const color = colorOf('--course-other')
        draw.line(points, 1, { strokeWeight: 4, strokeStyle: 'shortdash', strokeColor: color })
        draw.mark(farthest(points), 2, number('other'))
        return
      }
      draw.course(course, course.access_m >= NEARBY_M)
      draw.mark(farthest(points), 5, number('selected'))
    })
    return draw.clear
  }, [view, courses, selected])

  useEffect(() => {
    if (!view) return
    if (courses) {
      fit(view)
    } else if (fitted.current) {
      fitted.current = false
      view.map.setLevel(FIRST_LEVEL)
      moveTo(view, location)
    }
  }, [view, courses, selected, location])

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
