import { useSyncExternalStore } from 'react'

// CSS의 @media (min-width: 768px)와 같은 기준이다.
const wide = () => window.matchMedia('(min-width: 768px)')

function subscribe(listener) {
  const query = wide()
  query.addEventListener('change', listener)
  return () => query.removeEventListener('change', listener)
}

/** PC 화면인지. 화면 순서와 Tab 순서를 맞추려고 놓을 자리를 바꿀 때만 쓰고, 모양은 CSS로 바꾼다. */
export function useWide() {
  return useSyncExternalStore(subscribe, () => wide().matches)
}
