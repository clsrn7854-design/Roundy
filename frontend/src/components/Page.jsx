import { Link } from 'react-router'
import './Page.css'

/**
 * 지도 말고 다른 화면의 틀. 모바일은 화면 전체를 쓰고, PC는 가운데 카드로 보여준다.
 * wide는 여러 카드를 늘어놓는 화면(마이페이지)에 쓴다.
 */
export function Page({ title, backTo = '/', backState, wide = false, children }) {
  return (
    <div className={wide ? 'page page-wide' : 'page'}>
      <title>{`${title} | Roundy`}</title>
      <div className="page-brand">
        <Link to="/">Roundy</Link>
      </div>
      <main className="page-main">
        <header className="page-bar">
          <Link className="page-back" to={backTo} state={backState} replace aria-label="뒤로">
            <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24">
              <path d="M15 5l-7 7 7 7" />
            </svg>
          </Link>
          <h1>{title}</h1>
        </header>
        <div className="page-content">{children}</div>
      </main>
    </div>
  )
}
