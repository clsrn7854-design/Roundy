import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { StatusMessage } from '../components/fields.jsx'
import { RemoveDialog } from '../components/RemoveDialog.jsx'
import { Retry } from '../components/Retry.jsx'
import { request } from '../lib/api.js'
import { eul } from '../lib/korean.js'
import { PLACE_MAX } from '../lib/rules.js'
import { PlaceDialog } from './PlaceDialog.jsx'
import './SavedPlaces.css'

const NEW = {}

/** 마이페이지의 저장된 장소 카드. 실패해도 이 카드에만 알리고 나머지 화면은 그대로 쓴다. */
export function SavedPlaces() {
  const titleId = useId()
  const title = useRef(null)
  const savedButton = useRef(null)
  const [items, setItems] = useState(null)
  const [error, setError] = useState(null)
  const [loading, setLoading] = useState(true)
  // 열린 창. 추가할 때는 NEW, 고칠 때는 그 장소.
  const [editing, setEditing] = useState(null)
  const [removing, setRemoving] = useState(null)
  // 마지막으로 한 일 { text, savedId }. 글로 알리고 커서를 옮긴다.
  const [done, setDone] = useState(null)

  const load = useCallback(
    () =>
      request('/users/me/places')
        .then((data) => setItems(data.items))
        .catch((failure) => setError(failure.message))
        .finally(() => setLoading(false)),
    [],
  )

  useEffect(() => {
    load()
  }, [load])

  // 창이 닫히면 커서가 창을 연 버튼으로 돌아가는데, 그 버튼은 사라졌을 수 있다.
  useEffect(() => {
    if (done) (savedButton.current ?? title.current).focus()
  }, [done])

  function onSaved(place) {
    const { id, label } = place
    setItems((now) =>
      now.some((item) => item.id === id)
        ? now.map((item) => (item.id === id ? place : item))
        : [...now, place],
    )
    setEditing(null)
    setDone({ text: `“${label}”${eul(label)} 저장했어요`, savedId: id })
  }

  function onRemoved({ id, label }) {
    setItems((now) => now.filter((item) => item.id !== id))
    setRemoving(null)
    setDone({ text: `“${label}”${eul(label)} 지웠어요` })
  }

  /** stale은 다른 탭에서 목록이 바뀐 것을 창에서 알게 됐다는 뜻이다. */
  function closeDialog(stale) {
    setEditing(null)
    if (!stale) return
    setDone({ text: null })
    load()
  }

  return (
    <section className="card places" aria-labelledby={titleId}>
      <div className="places-title">
        <h2 id={titleId} ref={title} tabIndex={-1}>
          저장된 장소
        </h2>
        {items && (
          <span>
            {PLACE_MAX}곳 중 {items.length}곳
          </span>
        )}
      </div>
      <StatusMessage>{done?.text}</StatusMessage>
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
      {items?.length === 0 && <p>집이나 회사를 저장하면 출발지로 바로 고를 수 있어요.</p>}
      {items?.length > 0 && (
        <ul className="place-list">
          {items.map((place) => (
            <li key={place.id}>
              <div>
                <strong>{place.label}</strong>
                <span>{place.address}</span>
              </div>
              <div className="place-buttons">
                <button
                  ref={place.id === done?.savedId ? savedButton : null}
                  className="button"
                  type="button"
                  aria-label={`${place.label} 수정`}
                  onClick={() => setEditing(place)}
                >
                  수정
                </button>
                <button
                  className="button"
                  type="button"
                  aria-label={`${place.label} 삭제`}
                  onClick={() => setRemoving(place)}
                >
                  삭제
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {items?.length < PLACE_MAX && (
        <button className="button" type="button" onClick={() => setEditing(NEW)}>
          장소 추가
        </button>
      )}
      {items?.length >= PLACE_MAX && (
        <p>{PLACE_MAX}곳까지 저장할 수 있어요. 하나를 지우면 더 추가할 수 있어요.</p>
      )}
      {editing && (
        <PlaceDialog
          place={editing === NEW ? null : editing}
          onSaved={onSaved}
          onClose={closeDialog}
        />
      )}
      {removing && (
        <RemoveDialog
          title={`“${removing.label}”${eul(removing.label)} 저장된 장소에서 지울까요?`}
          path={`/users/me/places/${removing.id}`}
          onRemoved={() => onRemoved(removing)}
          onClose={() => setRemoving(null)}
        />
      )}
    </section>
  )
}
