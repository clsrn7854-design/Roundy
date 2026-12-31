// 로그인 상태를 한 곳에서 맡는다. 토큰과 만료 시각만 저장하고 회원 정보는 저장하지 않는다.
// 화면을 옮기는 일은 하지 않는다. 어디로 보낼지는 components/guards.jsx가 정한다.
import { useSyncExternalStore } from 'react'
import { clearStart } from './startPoint.js'

const KEY = 'roundy.session'

const listeners = new Set()
let session = read()
let endReason = null

function read() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY))
    if (typeof saved?.token === 'string' && saved.expiresAt > Date.now()) {
      return { token: saved.token, expiresAt: saved.expiresAt }
    }
    localStorage.removeItem(KEY)
  } catch {
    // 저장한 값이 깨졌거나 localStorage를 쓸 수 없으면 로그인하지 않은 것으로 본다.
  }
  return null
}

function change(next, reason) {
  // 만료됐을 때는 다시 로그인해서 이어 쓰는 경우가 많아 남긴다.
  if (session && !next && reason !== 'expired') clearStart()
  session = next
  endReason = reason
  listeners.forEach((listener) => listener())
}

/** 가입과 로그인 API의 답을 받아 로그인한 상태로 바꾼다. */
export function startSession({ access_token: token, expires_in: seconds }) {
  const next = { token, expiresAt: Date.now() + seconds * 1000 }
  try {
    localStorage.setItem(KEY, JSON.stringify(next))
  } catch {
    // 저장할 수 없는 브라우저에서는 이 탭에서만 로그인이 유지된다.
  }
  change(next, null)
}

/**
 * reason은 'logout', 'withdrawn', 'expired' 중 하나.
 * 서버의 답을 받고 끝낼 때는 요청에 쓴 token을 함께 넘긴다. 그 사이 이 탭이나 다른 탭에서
 * 새로 로그인했다면, 늦게 온 답이 새 로그인을 풀지 않게 한다.
 */
export function endSession(reason, token) {
  if (token) {
    if (token !== session?.token) return
    const saved = read()
    if (saved && saved.token !== token) {
      change(saved, null)
      return
    }
  }
  try {
    localStorage.removeItem(KEY)
  } catch {
    // 저장할 수 없는 브라우저에는 지울 값도 없다.
  }
  change(null, reason)
}

export function getSession() {
  return session
}

/** 이 탭에서 로그인이 끝난 이유. 다른 탭에서 끝냈거나 로그인한 상태면 null. */
export function getEndReason() {
  return endReason
}

function subscribe(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useSession() {
  return useSyncExternalStore(subscribe, getSession)
}

// 다른 탭에서 로그인하거나 로그아웃하면 이 탭도 맞춘다. 전체를 지우면 key가 null이다.
window.addEventListener('storage', ({ key }) => {
  if (key === KEY || key === null) change(read(), null)
})

// 뒤로 가기로 되살아난 화면은 멈춰 있던 동안의 storage 신호를 받지 못했으므로 다시 읽는다.
window.addEventListener('pageshow', ({ persisted }) => {
  if (persisted) change(read(), null)
})
