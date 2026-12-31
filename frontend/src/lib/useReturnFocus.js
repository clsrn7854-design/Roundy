import { useLayoutEffect } from 'react'

/**
 * box가 화면에서 빠질 때 그 안에 커서가 있었으면 target으로 옮긴다.
 * 그냥 두면 커서가 문서 맨 앞으로 돌아가서, 키보드 사용자가 처음부터 다시 와야 한다.
 */
export function useReturnFocus(box, target) {
  useLayoutEffect(() => {
    const element = box.current
    return () => {
      // 옮길 곳은 화면에서 빠지는 지금의 값이어야 한다.
      // oxlint-disable-next-line react-hooks/exhaustive-deps
      if (element.contains(document.activeElement)) target.current?.focus()
    }
  }, [box, target])
}
