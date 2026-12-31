import { useEffect, useRef, useState } from 'react'
import { useReturnFocus } from '../lib/useReturnFocus.js'

const SHOW_MS = 10_000

/** 지도 아래쪽 안내. 10초 뒤에 사라지지만, "되돌리기"에 커서가 있으면 기다린다. */
export function MapMessage({ text, onUndo, onExpire, returnTo }) {
  const box = useRef(null)
  const [held, setHeld] = useState(false)
  useReturnFocus(box, returnTo)

  useEffect(() => {
    if (held || !onExpire) return
    const timer = setTimeout(onExpire, SHOW_MS)
    return () => clearTimeout(timer)
  }, [held, onExpire])

  return (
    <div ref={box} className="map-message">
      <span>{text}</span>
      {onUndo && (
        <button
          type="button"
          onClick={onUndo}
          onFocus={() => setHeld(true)}
          onBlur={() => setHeld(false)}
        >
          되돌리기
        </button>
      )}
    </div>
  )
}
