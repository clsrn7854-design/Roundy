import { useId, useLayoutEffect, useRef, useState } from 'react'
import { request } from '../lib/api.js'
import { useSession } from '../lib/session.js'
import { FormMessage, SubmitButton, TextField } from './fields.jsx'
import { PlaceShortcuts } from './PlaceShortcuts.jsx'
import './SearchDialog.css'

const IDLE = { sending: false, items: null, error: null }

/** 출발지 검색 창. 열려 있을 때만 그린다. onClose와 onPick은 합쳐서 한 번만 부른다. */
export function SearchDialog({ region, onPick, onClose }) {
  const session = useSession()
  const titleId = useId()
  const ref = useRef(null)
  const done = useRef(false)
  const latest = useRef(0)
  const [query, setQuery] = useState('')
  const [blank, setBlank] = useState(false)
  const [{ sending, items, error }, setResult] = useState(IDLE)

  // showModal은 커서를 창 안에 가두고, close는 창을 연 버튼으로 커서를 돌려보낸다.
  useLayoutEffect(() => {
    const dialog = ref.current
    dialog.showModal()
    // showModal은 맨 앞의 닫기 버튼에 커서를 둔다.
    dialog.querySelector('input').focus()
    return () => dialog.close()
  }, [])

  // 닫는 일은 뒤로 가기라서, 두 번 부르면 사이트를 떠난다.
  const finish = (action) => {
    if (done.current) return
    done.current = true
    action()
  }

  async function search(event) {
    event.preventDefault()
    const text = query.trim()
    setBlank(!text)
    if (!text) return
    latest.current += 1
    const id = latest.current
    setResult({ ...IDLE, sending: true })
    let result
    try {
      const { items: found } = await request('/places/search', {
        method: 'POST',
        body: { query: text },
      })
      result = { ...IDLE, items: found }
    } catch (e) {
      result = { ...IDLE, error: e.message }
    }
    // 그 사이에 다시 찾았으면 이 답은 버린다.
    if (id === latest.current) setResult(result)
  }

  return (
    <dialog
      ref={ref}
      className="search"
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault()
        finish(onClose)
      }}
      onClose={({ currentTarget: dialog }) => {
        // Esc를 연달아 누르면 브라우저가 cancel을 막아도 닫는다.
        if (!dialog.open && dialog.isConnected) finish(onClose)
      }}
      // 창에는 여백이 없어서, 창 자체를 눌렀다면 바깥의 어두운 곳을 누른 것이다.
      onClick={({ target, currentTarget }) => target === currentTarget && finish(onClose)}
    >
      <div className="search-body">
        <div className="search-bar">
          <h2 id={titleId}>출발지 검색</h2>
          <button
            type="button"
            className="search-close"
            aria-label="닫기"
            onClick={() => finish(onClose)}
          >
            <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>
        <form className="search-form" onSubmit={search} noValidate>
          <TextField
            label="장소 이름이나 주소"
            error={blank && '찾을 장소나 주소를 적어 주세요.'}
            value={query}
            onChange={({ target }) => {
              setQuery(target.value)
              setBlank(false)
            }}
            maxLength={50}
            enterKeyHint="search"
            autoComplete="off"
          >
            <SubmitButton>검색</SubmitButton>
          </TextField>
        </form>
        {session && (
          <PlaceShortcuts
            key={session.token}
            region={region}
            onPick={(place) => finish(() => onPick(place))}
          />
        )}
        <p className="search-status" role="status">
          {sending && '찾고 있어요…'}
          {items?.length > 0 && `${items.length}곳을 찾았어요`}
          {items?.length === 0 &&
            `${region.name}에서 찾지 못했어요. 다른 이름이나 주소로 찾아보세요.`}
        </p>
        {error && <FormMessage>{error}</FormMessage>}
        {items?.length > 0 && (
          <ul className="search-results">
            {items.map((item, i) => (
              // 이름과 주소가 같은 결과가 있을 수 있고, 목록은 통째로만 바뀐다.
              <li key={i}>
                <button type="button" onClick={() => finish(() => onPick(item))}>
                  <strong>{item.name}</strong>
                  {item.address && <span>{item.address}</span>}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </dialog>
  )
}
