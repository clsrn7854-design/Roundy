import './choices.css'

/** 여럿 중 하나를 고르는 둥근 버튼. */
export function Choice({ pressed, onClick, children }) {
  return (
    <button type="button" className="choice" aria-pressed={pressed} onClick={onClick}>
      {children}
    </button>
  )
}

/** 켜고 끄는 둥근 버튼. 켜졌는지는 aria-pressed가 알리므로 체크 표시는 화면 낭독기에 숨긴다. */
export function Toggle({ on, onClick, children }) {
  return (
    <Choice pressed={on} onClick={onClick}>
      {on && (
        <svg className="choice-check" aria-hidden="true" viewBox="0 0 24 24">
          <path d="M5 12.5l4.5 4.5L19 7.5" />
        </svg>
      )}
      {children}
    </Choice>
  )
}
