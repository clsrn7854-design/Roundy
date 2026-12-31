import { useCallback, useEffect, useRef, useState } from 'react'
import { request } from './api.js'

const REFRESH_AFTER_MS = 10 * 60_000
const EMPTY = { data: null, error: null, loading: true, receivedAt: 0 }

/**
 * 출발지의 러닝 컨디션. 새로 받는 동안과 실패했을 때는 있던 값을 그대로 두고,
 * 출발지가 바뀌면 앞 값을 바로 치운다.
 */
export function useConditions({ lat, lng }) {
  // 자세한 위치를 보내지 않는다. 줄인 좌표가 같으면 key도 같아서 다시 부르지 않는다.
  const key = `lat=${lat.toFixed(2)}&lng=${lng.toFixed(2)}`
  const [saved, setSaved] = useState({ key, ...EMPTY })
  const state = saved.key === key ? saved : EMPTY
  const latest = useRef(0)

  const load = useCallback(async () => {
    latest.current += 1
    const id = latest.current
    const change = (next) => {
      // 더 늦게 보낸 요청이 있으면 이 답은 버린다.
      if (id !== latest.current) return
      setSaved((before) => ({ ...(before.key === key ? before : { key, ...EMPTY }), ...next }))
    }
    change({ loading: true })
    try {
      const data = await request(`/conditions?${key}`)
      change({ data, error: null, loading: false, receivedAt: Date.now() })
    } catch (error) {
      change({ error: error.message, loading: false })
    }
  }, [key])

  useEffect(() => {
    load()
    return () => {
      latest.current += 1
    }
  }, [load])

  const { loading, receivedAt } = state
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState !== 'visible' || loading) return
      if (Date.now() - receivedAt > REFRESH_AFTER_MS) load()
    }
    document.addEventListener('visibilitychange', refresh)
    return () => document.removeEventListener('visibilitychange', refresh)
  }, [load, loading, receivedAt])

  return { ...state, reload: load }
}
