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
 * 지도 화면이 늘 부르는 두 요청은 정하지 않아도 답하고, 그때는 목록에 넣지 않는다.
 */
export function fakeApi(replies = {}) {
  const calls = []
  const defaults = { 'GET /region': { body: REGION }, 'GET /conditions': { body: CONDITIONS } }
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

/** 카카오맵을 가짜로 바꾼다. 지도를 누르거나 핀을 끌 수 있고, 만든 지도와 핀, 선을 볼 수 있다. */
export function fakeKakao() {
  const handlers = new Map()
  const fake = { map: null, marker: null, lines: [] }
  const point = ({ lat, lng }) => ({ getLat: () => lat, getLng: () => lng })
  const plain = (latLng) => ({ lat: latLng.getLat(), lng: latLng.getLng() })
  class FakeMap {
    constructor(box, { center }) {
      fake.map = this
      this.setCenter(center)
    }
    setCenter(center) {
      this.center = plain(center)
    }
    getCenter() {
      return point(this.center)
    }
    relayout() {}
  }
  class Marker {
    constructor({ position }) {
      fake.marker = this
      this.setPosition(position)
    }
    setPosition(position) {
      this.position = plain(position)
    }
    getPosition() {
      return point(this.position)
    }
  }
  class Polyline {
    constructor({ path }) {
      fake.lines.push(path.map(plain))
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
