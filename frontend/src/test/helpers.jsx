import { act, render } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { vi } from 'vitest'
import { loadKakaoMap } from '../lib/kakaoMap.js'
import { startSession } from '../lib/session.js'
import { routes } from '../routes.jsx'

export const TOKEN = { access_token: 'token-a', token_type: 'bearer', expires_in: 3600 }

export const ME = {
  id: 1,
  email: 'runner@example.com',
  nickname: '러너',
  preferences: { distance_km: 5, flat: true, pace_sec_per_km: 390 },
}

const SQUARE = [
  [127.07, 37.47],
  [127.16, 37.47],
  [127.16, 37.54],
  [127.07, 37.54],
  [127.07, 37.47],
]

/** 화면 코드에 지역 이름이 박혀 있으면 드러나도록 실제와 다른 이름을 쓴다. */
export const REGION = {
  name: '시험구',
  start: { name: '석촌호수', location: { lat: 37.5096, lng: 127.1028 } },
  boundary: { type: 'MultiPolygon', coordinates: [[SQUARE]] },
}

/** 기획서의 40.5점 예시. docs/specs/api.md의 "러닝 컨디션" */
export const CONDITIONS = {
  index: {
    status: 'scored',
    score: 40.5,
    grade: 'caution',
    reasons: [],
    low_factors: ['temperature', 'air'],
  },
  weather: {
    temperature_c: 30,
    precipitation: 'none',
    precipitation_mm: 0,
    precipitation_probability: 20,
    humidity: 55,
    wind_speed_ms: 2,
    observed_at: '2026-12-28T14:00:00+09:00',
    stale: false,
  },
  air: {
    station: '송파구',
    pm10: 60,
    pm10_grade: 'normal',
    pm25: 50,
    pm25_grade: 'bad',
    observed_at: '2026-12-28T14:00:00+09:00',
    stale: false,
  },
  alerts: [],
  missing: [],
}

/** 점수순 코스 세 개. 1위는 3바퀴, 2위는 확인이 필요한 길이 있고, 3위는 화장실이 없다. */
export const COURSES = [
  {
    id: 'lake',
    place: '석촌호수',
    kind: 'loop',
    laps: 3,
    direction: null,
    distance_m: 5000,
    elevation_gain_m: 19,
    unverified_ratio: 0,
    toilet_count: 2,
    toilets: [
      { lat: 37.5101, lng: 127.1041 },
      { lat: 37.5108, lng: 127.1062 },
    ],
    access_m: 12,
    score: 71.5,
    reason: '석촌호수에서 세 바퀴 도는 5.0km 코스예요. 오르막이 거의 없어요.',
    path: {
      type: 'LineString',
      coordinates: [
        [127.103, 37.5096],
        [127.105, 37.512],
        [127.107, 37.51],
        [127.103, 37.5096],
      ],
    },
  },
  {
    id: 'river',
    place: '한강',
    kind: 'out_and_back',
    laps: 1,
    direction: 'w',
    distance_m: 5040,
    elevation_gain_m: 9,
    unverified_ratio: 0.15,
    toilet_count: 1,
    toilets: [{ lat: 37.5205, lng: 127.0801 }],
    access_m: 1412,
    score: 69,
    reason: '한강에서 2.5km를 갔다가 돌아오는 5.0km 코스예요. 오르막이 거의 없어요.',
    path: {
      type: 'LineString',
      coordinates: [
        [127.095, 37.52],
        [127.08, 37.521],
        [127.075, 37.519],
        [127.08, 37.521],
        [127.095, 37.52],
      ],
    },
  },
  {
    id: 'stream',
    place: '성내천',
    kind: 'loop',
    laps: 1,
    direction: null,
    distance_m: 4830,
    elevation_gain_m: 10,
    unverified_ratio: 0.004,
    toilet_count: 0,
    toilets: [],
    access_m: 934,
    score: 63.7,
    reason: '성내천에서 한 바퀴 도는 4.8km 코스예요. 오르막이 거의 없어요.',
    path: {
      type: 'LineString',
      coordinates: [
        [127.11, 37.518],
        [127.12, 37.52],
        [127.13, 37.519],
        [127.11, 37.518],
      ],
    },
  },
]

const park = (name, west, south) => ({
  name,
  boundary: {
    type: 'MultiPolygon',
    coordinates: [
      [
        [
          [west, south],
          [west + 0.005, south],
          [west + 0.005, south + 0.005],
          [west, south],
        ],
      ],
    ],
  },
})

const PARKS = [
  [park('송파나루공원', 127.1, 37.508), park('아시아공원', 127.07, 37.51)],
  [],
  [park(null, 127.11, 37.516)],
]

/** 위의 코스를 GET /courses/{id}로 받은 것. 출발지마다 다른 값이 없고 공원이 있다. */
export const DETAILS = COURSES.map(({ access_m: _a, score: _s, reason: _r, ...course }, i) => ({
  ...course,
  parks: PARKS[i],
}))

/** GET /favorites의 한 줄. */
export const favorite = (course, part) => ({
  id: 7,
  name: '아침 호수 두 바퀴',
  created_at: '2026-12-28T20:10:00+09:00',
  course: {
    id: course.id,
    place: course.place,
    kind: course.kind,
    laps: course.laps,
    direction: course.direction,
    distance_m: course.distance_m,
    elevation_gain_m: course.elevation_gain_m,
  },
  ...part,
})

/** GET /users/me/places의 목록. */
export const SAVED_PLACES = [
  {
    id: 3,
    label: '집',
    address: '서울특별시 송파구 올림픽로 435 (신천동, 파크리오)',
    location: { lat: 37.5205, lng: 127.108 },
  },
  {
    id: 4,
    label: '회사',
    address: '서울특별시 송파구 올림픽로 300 (신천동)',
    location: { lat: 37.5131, lng: 127.1025 },
  },
]

const code = (number) => ({
  adm_cd: '1171010200',
  rn_mgt_sn: '117103123001',
  udrt_yn: '0',
  buld_mnnm: number,
  buld_slno: 0,
})

/** POST /addresses/search의 결과. */
export const FOUND_ADDRESSES = [
  { address: '서울특별시 송파구 올림픽로 300 (신천동)', code: code(300) },
  { address: '서울특별시 송파구 올림픽로 240 (잠실동)', code: code(240) },
]

export function logIn(token = 'token-a') {
  startSession({ ...TOKEN, access_token: token })
}

/** 답을 원하는 때에 보내고 싶을 때 쓴다. */
export function deferred() {
  let resolve
  const promise = new Promise((done) => {
    resolve = done
  })
  return { promise, resolve }
}

/**
 * fetch를 가짜로 바꾸고, 보낸 요청 목록을 돌려준다.
 * replies는 { 'POST /auth/login': { status, body, headers } } 또는 요청을 받아 답을 돌려주는 함수.
 * 화면이 늘 부르는 요청은 정하지 않아도 답하고, 그때는 목록에 넣지 않는다.
 */
export function fakeApi(replies = {}) {
  const calls = []
  const defaults = {
    'GET /region': { body: REGION },
    'GET /conditions': { body: CONDITIONS },
    'GET /favorites': { body: { items: [] } },
    'GET /users/me/places': { body: { items: [] } },
    'POST /ai/explain': { body: { items: [] } },
  }
  vi.stubGlobal('fetch', async (url, { method = 'GET', headers = {}, body } = {}) => {
    const { pathname, search } = new URL(url)
    const name = `${method} ${pathname}`
    const call = { method, path: pathname, headers, body: body && JSON.parse(body) }
    if (search) call.search = search
    if (replies[name] || !defaults[name]) calls.push(call)
    const reply = replies[name] ?? defaults[name]
    if (!reply) throw new Error(`정하지 않은 요청: ${name}`)
    const { status = 200, body: answer, headers: extra } = await (typeof reply === 'function'
      ? reply(call)
      : reply)
    return status === 204
      ? new Response(null, { status })
      : new Response(typeof answer === 'string' ? answer : JSON.stringify(answer), {
          status,
          headers: extra,
        })
  })
  return calls
}

/** 서버의 ApiError와 같은 모양의 답. backend/app/core/errors.py */
export function failure(status, code, message = '서버가 준 문장', headers) {
  return { status, body: { detail: { code, message } }, headers }
}

/**
 * 카카오맵을 가짜로 바꾼다. 지도를 누르거나 핀을 끌 수 있고, 만든 지도와 핀, 선을 볼 수 있다.
 * lines는 만든 선 전부, shown은 지금 지도에 있는 선과 표시다.
 */
export function fakeKakao() {
  const handlers = new Map()
  const fake = { map: null, marker: null, lines: [] }
  const drawn = new Set()
  const point = ({ lat, lng }) => ({ getLat: () => lat, getLng: () => lng })
  const plain = (latLng) => ({ lat: latLng.getLat(), lng: latLng.getLng() })
  class FakeMap {
    constructor(box, { center, level }) {
      fake.map = this
      this.setCenter(center)
      this.setLevel(level)
    }
    setLevel(level) {
      this.level = level
    }
    setBounds({ points }, ...padding) {
      this.bounds = { points, padding }
    }
    setCenter(center) {
      this.center = plain(center)
    }
    getCenter() {
      return point(this.center)
    }
    /** 카카오맵은 왼쪽 위를 기준으로 남아서 가운데가 밀리고, 부르는 즉시 idle을 알린다. */
    relayout() {
      fake.pan({ lat: this.center.lat + 0.01, lng: this.center.lng + 0.01 })
    }
  }
  class Marker {
    constructor({ position, draggable }) {
      fake.marker = this
      this.setPosition(position)
      this.setDraggable(draggable)
    }
    setDraggable(draggable) {
      this.draggable = draggable
    }
    setPosition(position) {
      this.position = plain(position)
    }
    getPosition() {
      return point(this.position)
    }
  }
  class Drawing {
    constructor({ map }) {
      this.setMap(map)
    }
    setMap(map) {
      if (map) drawn.add(this)
      else drawn.delete(this)
    }
  }
  class Polyline extends Drawing {
    constructor({ path, strokeStyle, ...options }) {
      super(options)
      this.path = path.map(plain)
      this.style = strokeStyle
      this.options = options
      fake.lines.push(this.path)
    }
  }
  Polyline.prototype.setOptions = function (options) {
    Object.assign(this.options, options)
  }
  class Polygon extends Drawing {
    constructor({ path, ...options }) {
      super(options)
      this.rings = path.map((ring) => ring.map(plain))
      this.options = options
    }
  }
  class CustomOverlay extends Drawing {
    constructor({ position, content, ...options }) {
      super(options)
      this.position = plain(position)
      this.content = content
    }
  }
  class LatLngBounds {
    points = []
    extend(latLng) {
      this.points.push(plain(latLng))
    }
  }
  class LatLng {
    constructor(lat, lng) {
      Object.assign(this, point({ lat, lng }))
    }
  }
  const maps = {
    LatLng,
    Map: FakeMap,
    Marker,
    Polyline,
    Polygon,
    CustomOverlay,
    LatLngBounds,
    event: {
      addListener: (target, type, handler) => handlers.set(`${type}:${target === fake.map}`, handler),
    },
  }
  loadKakaoMap.mockResolvedValue({ maps })
  fake.click = (location) => act(() => handlers.get('click:true')({ latLng: point(location) }))
  /** 사용자가 지도를 끌어 보는 곳을 옮긴 것. */
  fake.pan = (location) => {
    fake.map.center = location
    handlers.get('idle:true')?.()
  }
  /** 지도 상자의 크기가 바뀐 것. */
  fake.resize = (width) =>
    act(() => {
      vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(width)
      for (const observer of ResizeObserver.all) observer.notify()
    })
  fake.shown = () => {
    const all = [...drawn]
    return {
      lines: all.filter((one) => one instanceof Polyline),
      areas: all.filter((one) => one instanceof Polygon),
      marks: all
        .filter((one) => one instanceof CustomOverlay)
        .map(({ content, position }) => ({ text: content.textContent, content, position })),
    }
  }
  fake.drag = (location) =>
    act(() => {
      fake.marker.position = location
      handlers.get('dragend:false')()
    })
  return fake
}

/** 실제 라우트를 메모리에서 띄운다. router로 지금 주소를 확인하고 뒤로 갈 수 있다. */
export function renderApp(...entries) {
  const router = createMemoryRouter(routes, { initialEntries: entries })
  render(<RouterProvider router={router} />)
  return router
}
