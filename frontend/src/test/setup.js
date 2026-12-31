import { cleanup } from '@testing-library/react'
import { afterEach, vi } from 'vitest'
import { loadKakaoMap } from '../lib/kakaoMap.js'

// 테스트에서는 카카오맵을 불러오지 않는다. 지도가 끝까지 준비되지 않은 상태로 두고,
// 지도가 필요한 테스트만 helpers.jsx의 fakeKakao를 쓴다.
vi.mock('../lib/kakaoMap.js', () => ({ loadKakaoMap: vi.fn(() => new Promise(() => {})) }))

// jsdom에는 <dialog>를 여닫는 함수가 없다. 브라우저처럼 커서를 옮기고 돌려주며, 닫힌 뒤 close 이벤트를 보낸다.
const openers = new WeakMap()
HTMLDialogElement.prototype.showModal = function showModal() {
  if (!this.isConnected) throw new DOMException('화면에 없는 창', 'InvalidStateError')
  openers.set(this, document.activeElement)
  this.open = true
  this.querySelector('input, button')?.focus()
}
HTMLDialogElement.prototype.close = function close() {
  if (!this.open) return
  this.open = false
  openers.get(this)?.focus()
  queueMicrotask(() => this.dispatchEvent(new Event('close')))
}

// jsdom은 화면을 배치하지 않아서 넘길 수 있는 상자도, 크기가 바뀌는 상자도 없다.
// 크기가 바뀐 것은 helpers.jsx의 fakeKakao().resize가 알린다.
Element.prototype.scrollTo = () => {}
globalThis.ResizeObserver = class {
  static all = new Set()
  constructor(notify) {
    this.notify = notify
  }
  observe() {
    ResizeObserver.all.add(this)
  }
  disconnect() {
    ResizeObserver.all.delete(this)
  }
}

// 화면 폭도 없다. 테스트는 모바일로 보고, PC가 필요한 테스트만 바꾼다.
window.matchMedia = () => ({
  matches: false,
  addEventListener() {},
  removeEventListener() {},
})

afterEach(() => {
  cleanup()
  loadKakaoMap.mockReset()
  vi.useRealTimers()
  localStorage.clear()
  sessionStorage.clear()
  // 다른 탭이 저장한 값을 모두 지운 것과 같은 신호를 보내 메모리의 로그인 상태도 비운다.
  window.dispatchEvent(new StorageEvent('storage', { key: null }))
})
