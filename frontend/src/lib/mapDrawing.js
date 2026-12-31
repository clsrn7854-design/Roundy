// 추천 결과의 지도(MapView)와 상세 지도(CourseMap)가 함께 쓰는 그리기.

// 코스를 맞출 때 비워 두는 여백(위, 오른쪽, 아래, 왼쪽). 위에는 러닝 지수 한 줄, 아래에는 카카오 로고가 있다.
export const COURSE_PADDING = [88, 40, 48, 40]

export const colorOf = (name) =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim() || undefined

export const toPoints = (course) => course.path.coordinates.map(([lng, lat]) => ({ lat, lng }))

/** 입구에서 가장 먼 점. 입구가 같은 코스가 많아서 번호를 입구에 두면 겹친다. */
export function farthest([entrance, ...rest]) {
  // 이 위도에서 경도 1도는 위도 1도보다 짧다.
  const ratio = Math.cos((entrance.lat * Math.PI) / 180)
  const distance = ({ lat, lng }) =>
    Math.hypot(lat - entrance.lat, (lng - entrance.lng) * ratio)
  return rest.reduce((far, point) => (distance(point) > distance(far) ? point : far))
}

/**
 * 지도 위의 글자 표시. onPress가 있으면 누를 수 있다. 같은 일을 카드로 할 수 있고 지도는
 * 화면 낭독기로 볼 수 없어서, Tab으로 오거나 읽히지 않게 한다.
 */
export function markElement(kind, text, onPress) {
  const element = document.createElement(onPress ? 'button' : 'div')
  element.className = `map-mark map-mark-${kind}`
  element.setAttribute('aria-hidden', 'true')
  const label = document.createElement('span')
  label.textContent = text
  element.append(label)
  if (onPress) {
    element.type = 'button'
    element.tabIndex = -1
    element.addEventListener('click', onPress)
  }
  return element
}

export function boundsOf({ maps, latLng }, points) {
  const bounds = new maps.LatLngBounds()
  for (const point of points) bounds.extend(latLng(point))
  return bounds
}

/** 지도에 그리고, clear로 그린 것을 모두 지운다. order가 클수록 위에 있다. */
export function pen({ maps, map, latLng }) {
  const drawn = []

  const line = (points, order, options) =>
    drawn.push(
      new maps.Polyline({
        map,
        path: points.map(latLng),
        zIndex: order,
        strokeOpacity: 1,
        ...options,
      }),
    )

  const mark = (point, order, content) =>
    drawn.push(
      new maps.CustomOverlay({
        map,
        position: latLng(point),
        content,
        zIndex: order,
        clickable: true,
      }),
    )

  /** GeoJSON MultiPolygon. 첫 고리는 테두리, 나머지는 뚫린 곳이다. */
  const area = ({ coordinates }, order, options) => {
    for (const rings of coordinates) {
      const path = rings.map((ring) => ring.map(([lng, lat]) => latLng({ lat, lng })))
      drawn.push(new maps.Polygon({ map, path, zIndex: order, strokeWeight: 0, ...options }))
    }
  }

  /** 고른 코스의 선과 화장실. 입구는 핀과 겹치지 않을 때만 표시한다. */
  const course = (shown, withEntrance) => {
    const points = toPoints(shown)
    line(points, 2, { strokeWeight: 9, strokeStyle: 'solid', strokeColor: colorOf('--bg') })
    line(points, 3, { strokeWeight: 5, strokeStyle: 'solid', strokeColor: colorOf('--green') })
    for (const toilet of shown.toilets) mark(toilet, 3, markElement('toilet', 'WC'))
    if (withEntrance) mark(points[0], 4, markElement('entrance', '입구'))
  }

  return { line, mark, area, course, clear: () => drawn.forEach((one) => one.setMap(null)) }
}
