import { Link } from 'react-router'
import { Page } from '../components/Page.jsx'

export function NotFoundPage() {
  return (
    <Page title="없는 화면이에요">
      <p>주소가 바뀌었거나 잘못 적었을 수 있어요.</p>
      <Link className="button button-main" to="/">
        처음으로
      </Link>
    </Page>
  )
}
