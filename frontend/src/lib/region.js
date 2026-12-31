/**
 * 위치가 경계(GeoJSON MultiPolygon) 안인지. 점에서 동쪽으로 그은 선이 경계를 홀수 번 만나면 안이다.
 * 구멍의 선도 함께 세므로 구멍 안은 밖이 된다. 서버의 backend/app/services/region.py와 같은 방법이다.
 */
export function contains(boundary, { lat, lng }) {
  let inside = false
  for (const ring of boundary.coordinates.flat()) {
    for (let i = 1; i < ring.length; i += 1) {
      const [x1, y1] = ring[i - 1]
      const [x2, y2] = ring[i]
      if (y1 > lat !== y2 > lat && lng < x1 + ((lat - y1) * (x2 - x1)) / (y2 - y1)) {
        inside = !inside
      }
    }
  }
  return inside
}
