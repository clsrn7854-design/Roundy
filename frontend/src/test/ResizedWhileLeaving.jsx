import { useLayoutEffect } from 'react'

/**
 * gone이 되면 children을 없애고, 없어지는 그 순간에 크기가 바뀐 것을 알린다.
 * 이때 ref는 이미 비었지만 useEffect의 정리는 아직이다.
 */
export function ResizedWhileLeaving({ gone, children }) {
  useLayoutEffect(() => {
    if (gone) for (const observer of ResizeObserver.all) observer.notify()
  }, [gone])
  return gone ? null : children
}
