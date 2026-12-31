import { useRef } from 'react'
import { useReturnFocus } from '../lib/useReturnFocus.js'
import './Retry.css'

/**
 * 실패한 이유와 다시 부르는 버튼. 성공해서 사라지면 커서를 returnTo로 옮긴다.
 * 다시 부르는 동안 disabled로 막으면 커서가 사라져서 aria-disabled로 알리기만 한다.
 */
export function Retry({ message, label = '다시 불러오기', busy = false, onRetry, returnTo }) {
  const box = useRef(null)
  useReturnFocus(box, returnTo)
  return (
    <div ref={box} className="retry">
      <p role="alert">{message}</p>
      <button
        type="button"
        className={`button${busy ? ' button-sending' : ''}`}
        aria-disabled={busy}
        onClick={() => !busy && onRetry()}
      >
        {busy ? '불러오는 중…' : label}
      </button>
    </div>
  )
}
