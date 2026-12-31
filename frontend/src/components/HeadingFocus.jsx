import { useEffect, useRef } from 'react'
import { Outlet, useLocation } from 'react-router'

/**
 * 주소가 바뀌면 새 화면의 제목으로 커서를 옮긴다. 누른 링크가 화면에서 빠지면 커서도 사라져서,
 * 화면 낭독기 사용자가 화면이 바뀐 것을 모를 수 있다. 처음 열었을 때는 옮기지 않는다.
 */
export function HeadingFocus() {
  const { pathname } = useLocation()
  const shown = useRef(pathname)

  useEffect(() => {
    if (shown.current === pathname) return
    shown.current = pathname
    const heading = document.querySelector('h1')
    if (!heading) return
    // 제목은 원래 커서를 받지 못한다. -1이면 Tab으로는 가지 않고 여기서만 옮길 수 있다.
    heading.tabIndex = -1
    heading.focus()
  }, [pathname])

  return <Outlet />
}
