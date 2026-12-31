import { useEffect, useRef, useState } from 'react'
import { FormMessage } from '../components/fields.jsx'
import { Page } from '../components/Page.jsx'
import { request } from '../lib/api.js'
import { clearConditions } from '../lib/courseConditions.js'
import { endSession, useSession } from '../lib/session.js'
import { Favorites } from './Favorites.jsx'
import { PreferencesForm } from './PreferencesForm.jsx'
import { SavedPlaces } from './SavedPlaces.jsx'
import { WithdrawDialog } from './WithdrawDialog.jsx'
import './MyPage.css'

export function MyPage() {
  const session = useSession()
  return (
    <Page title="마이페이지" wide>
      {/* 다른 탭에서 다른 계정으로 로그인하면 처음부터 다시 불러온다. */}
      <Account key={session?.token} />
    </Page>
  )
}

function Account() {
  const [me, setMe] = useState(null)
  const [error, setError] = useState(null)
  const [attempt, setAttempt] = useState(0)
  const [withdrawing, setWithdrawing] = useState(false)
  const retryRef = useRef(null)
  const nameRef = useRef(null)
  const moveFocus = useRef(false)

  useEffect(() => {
    let left = false
    request('/users/me').then(
      (data) => {
        if (left) return
        // 받아 오면 "다시 시도" 버튼이 없어지므로, 거기 있던 커서를 옮겨 준다.
        moveFocus.current = retryRef.current !== null && document.activeElement === retryRef.current
        setMe(data)
      },
      (failure) => !left && setError(failure.message),
    )
    return () => {
      left = true
    }
  }, [attempt])

  useEffect(() => {
    if (!moveFocus.current) return
    moveFocus.current = false
    nameRef.current.focus()
  }, [me])

  // 다시 받는 동안에도 버튼을 남겨 둔다. 누른 버튼이 없어지면 커서도 사라진다.
  if (!me && (error || attempt > 0)) {
    return (
      <>
        {error && <FormMessage>{error}</FormMessage>}
        <button
          ref={retryRef}
          className={error ? 'button' : 'button button-sending'}
          type="button"
          aria-disabled={!error}
          onClick={() => {
            if (!error) return
            setError(null)
            setAttempt(attempt + 1)
          }}
        >
          {error ? '다시 시도' : '불러오는 중…'}
        </button>
      </>
    )
  }
  if (!me) return <p>불러오는 중…</p>

  function logOut() {
    clearConditions()
    endSession('logout')
  }

  function onSaved(preferences) {
    clearConditions()
    setMe((now) => ({ ...now, preferences }))
  }

  return (
    <>
      <div className="cards">
        <section className="card account">
          <div>
            <h2 ref={nameRef} tabIndex={-1}>
              {me.nickname}
            </h2>
            <p>{me.email}</p>
          </div>
          <button className="button" type="button" onClick={logOut}>
            로그아웃
          </button>
        </section>

        <div className="mine">
          <Favorites />
          <SavedPlaces />
        </div>

        <section className="card" aria-labelledby="preferences">
          <h2 id="preferences">선호 조건</h2>
          <p>코스를 찾을 때 처음 값으로 써요.</p>
          <PreferencesForm preferences={me.preferences} onSaved={onSaved} />
        </section>
      </div>
      <button className="withdraw" type="button" onClick={() => setWithdrawing(true)}>
        회원 탈퇴
      </button>
      {withdrawing && <WithdrawDialog onClose={() => setWithdrawing(false)} />}
    </>
  )
}
