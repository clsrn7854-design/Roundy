import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { Link } from 'react-router'
import { Dialog } from '../components/Dialog.jsx'
import { FormMessage, StatusMessage, SubmitButton } from '../components/fields.jsx'
import { Retry } from '../components/Retry.jsx'
import { request } from '../lib/api.js'
import { summaryText } from '../lib/conditionText.js'
import { detailLink } from '../lib/courseDetail.js'
import { courseName, kmText } from '../lib/courseText.js'
import { eul } from '../lib/korean.js'
import { readStart } from '../lib/startPoint.js'
import { useConditions } from '../lib/useConditions.js'
import { useForm } from '../lib/useForm.js'
import './Favorites.css'

const NO_INDEX = '러닝 지수를 불러오지 못했어요'

const seoulDate = (date, options) =>
  new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', ...options }).format(date)

/** "12월 31일 저장". 올해가 아니면 연도도 쓴다. */
function savedText(createdAt) {
  const saved = new Date(createdAt)
  const year = { year: 'numeric' }
  const thisYear = seoulDate(saved, year) === seoulDate(new Date(), year)
  return `${seoulDate(saved, { month: 'long', day: 'numeric', ...(thisYear ? {} : year) })} 저장`
}

/** 마이페이지의 즐겨찾기 카드. 실패해도 이 카드에만 알리고 나머지 화면은 그대로 쓴다. */
export function Favorites() {
  const titleId = useId()
  const title = useRef(null)
  const [items, setItems] = useState(null)
  const [error, setError] = useState(null)
  const [loading, setLoading] = useState(true)
  const [removing, setRemoving] = useState(null)
  const [removed, setRemoved] = useState(null)

  const load = useCallback(
    () =>
      request('/favorites')
        .then((data) => setItems(data.items))
        .catch((failure) => setError(failure.message))
        .finally(() => setLoading(false)),
    [],
  )

  useEffect(() => {
    load()
  }, [load])

  // 창이 닫히면 누른 삭제 버튼도 함께 사라지므로 커서를 제목으로 옮긴다.
  useEffect(() => {
    if (removed) title.current.focus()
  }, [removed])

  function onRemoved(item) {
    setRemoving(null)
    setItems((now) => now.filter(({ id }) => id !== item.id))
    setRemoved(item)
  }

  return (
    <section className="card favorites" aria-labelledby={titleId}>
      <h2 id={titleId} ref={title} tabIndex={-1}>
        즐겨찾기 코스
      </h2>
      <StatusMessage>{removed && `“${removed.name}”${eul(removed.name)} 지웠어요`}</StatusMessage>
      {!items && !error && <p>불러오는 중…</p>}
      {!items && error && (
        <Retry
          message={error}
          label="다시 시도"
          busy={loading}
          returnTo={title}
          onRetry={() => {
            setLoading(true)
            load()
          }}
        />
      )}
      {items?.length === 0 && (
        <>
          <p>저장한 코스가 없어요</p>
          <Link className="button" to="/">
            코스 찾으러 가기
          </Link>
        </>
      )}
      {items?.length > 0 && (
        <>
          <TodayIndex />
          <ul className="favorite-list">
            {items.map((item) => (
              <Favorite key={item.id} item={item} onRemove={() => setRemoving(item)} />
            ))}
          </ul>
        </>
      )}
      {removing && (
        <RemoveDialog
          item={removing}
          onRemoved={() => onRemoved(removing)}
          onClose={() => setRemoving(null)}
        />
      )}
    </section>
  )
}

function Favorite({ item: { name, course, created_at: createdAt }, onRemove }) {
  return (
    <li>
      <div>
        <Link className="favorite-name" {...detailLink(course, 'mypage')}>
          {name}
        </Link>
        <p>
          {courseName(course)} · {kmText(course.distance_m)} ·{' '}
          <span>오르막 {course.elevation_gain_m}m</span>
        </p>
        <p>{savedText(createdAt)}</p>
      </div>
      <button className="button" type="button" aria-label={`${name} 삭제`} onClick={onRemove}>
        삭제
      </button>
    </li>
  )
}

/** 오늘의 러닝 지수 한 줄. 코스마다 부르지 않고, 지도에서 마지막으로 고른 출발지로 한 번만 부른다. */
function TodayIndex() {
  const [start, setStart] = useState(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let left = false
    request('/region').then(
      (region) => !left && setStart(readStart(region)),
      () => !left && setFailed(true),
    )
    return () => {
      left = true
    }
  }, [])

  if (failed) return <p className="favorite-index">{NO_INDEX}</p>
  return start && <IndexLine start={start} />
}

function IndexLine({ start }) {
  const { data, error } = useConditions(start.location)
  if (!data) return error && <p className="favorite-index">{NO_INDEX}</p>
  return (
    <p className="favorite-index">
      {start.name} 기준 · {summaryText(data)}
    </p>
  )
}

const NOTHING = {}

function RemoveDialog({ item, onRemoved, onClose }) {
  const titleId = useId()

  async function submit() {
    try {
      await request(`/favorites/${item.id}`, { method: 'DELETE' })
    } catch (error) {
      // 다른 탭에서 이미 지웠다.
      if (error.code !== 'NOT_FOUND') throw error
    }
    onRemoved()
  }

  const { form, message, sending } = useForm({ initial: NOTHING, validate: () => NOTHING, submit })

  return (
    <Dialog labelledBy={titleId} busy={sending} onClose={onClose}>
      <form className="form" {...form}>
        <h2 id={titleId}>
          “{item.name}”{eul(item.name)} 즐겨찾기에서 지울까요?
        </h2>
        {message && <FormMessage>{message}</FormMessage>}
        <div className="dialog-buttons">
          <button className="button" type="button" disabled={sending} onClick={onClose}>
            취소
          </button>
          <SubmitButton kind="danger" sending={sending}>
            {sending ? '삭제 중…' : '삭제'}
          </SubmitButton>
        </div>
      </form>
    </Dialog>
  )
}
