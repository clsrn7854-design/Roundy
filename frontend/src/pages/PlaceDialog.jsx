import { useEffect, useId, useRef, useState } from 'react'
import { Dialog } from '../components/Dialog.jsx'
import { FormMessage, SubmitButton, TextField } from '../components/fields.jsx'
import { request } from '../lib/api.js'
import { PLACE_LABEL_MAX, placeLabelError } from '../lib/rules.js'
import { useForm } from '../lib/useForm.js'
import './PlaceDialog.css'

const IDLE = { sending: false, items: null, hasMore: false, error: null }
const QUERY_MAX = 50

/** 저장된 주소로 다시 찾을 때 쓰는 글. 괄호 안의 동과 건물 이름은 뺀다. */
const searchable = (address) => address.split(' (')[0].slice(0, QUERY_MAX)

function explain({ code }) {
  if (code === 'PLACE_LABEL_TAKEN') return { label: '이미 있는 이름이에요. 다른 이름을 써 주세요.' }
  if (code === 'NOT_FOUND') return { form: '지워진 장소예요.' }
}

/** "없어요" 안내에 쓸 서비스 지역의 이름. 불러오지 못해도 주소는 찾을 수 있다. */
function useRegionName() {
  const [name, setName] = useState('서비스 지역')
  useEffect(() => {
    request('/region').then(
      (region) => setName(region.name),
      () => {},
    )
  }, [])
  return name
}

/** 장소를 추가하거나 고치는 창. place가 없으면 추가다. 목록이 낡았으면 onClose(true)를 부른다. */
export function PlaceDialog({ place, onSaved, onClose }) {
  const titleId = useId()
  const formId = useId()
  const regionName = useRegionName()
  const [initial] = useState(() => ({
    label: place?.label ?? '',
    address: place ? searchable(place.address) : '',
  }))
  const addressInput = useRef(null)
  const latest = useRef(0)
  const stale = useRef(false)
  const [found, setFound] = useState(IDLE)
  // 찾은 주소 중에서 고른 것.
  const [chosen, setChosen] = useState(null)

  function validate({ label, address }) {
    const hasItems = found.items?.length > 0
    // 고치는 창에서 주소를 건드리지 않았으면 이름만 바꾼다.
    const kept = place && address === initial.address && !hasItems && !found.sending
    const wrong = hasItems
      ? '찾은 주소 중에서 하나를 골라 주세요.'
      : '주소를 찾아서 골라 주세요.'
    return { label: placeLabelError(label), address: chosen || kept ? null : wrong }
  }

  async function submit({ label: typed }) {
    const label = typed.trim()
    const body = { ...(label !== place?.label && { label }), ...chosen }
    if (Object.keys(body).length === 0) {
      onClose(false)
      return
    }
    try {
      onSaved(
        await request(`/users/me/places${place ? `/${place.id}` : ''}`, {
          method: place ? 'PATCH' : 'POST',
          body,
        }),
      )
    } catch (error) {
      // 다른 탭에서 지웠거나 다섯 곳을 채웠다.
      if (['NOT_FOUND', 'PLACE_LIMIT'].includes(error.code)) stale.current = true
      throw error
    }
  }

  const { form, field, setError, message, clearMessage, sending } = useForm({
    initial,
    validate,
    submit,
    explain,
    others: { address: addressInput },
  })
  const address = field('address')

  function choose(item) {
    setChosen(item)
    // 앞에서 고른 주소를 저장하지 못한 이유가 새 주소의 것처럼 보이지 않게 한다.
    clearMessage()
  }

  async function find(event) {
    event.preventDefault()
    if (sending) return
    const query = address.value.trim()
    setError('address', query ? null : '찾을 주소를 적어 주세요.')
    if (!query) return
    latest.current += 1
    const id = latest.current
    choose(null)
    setFound({ ...IDLE, sending: true })
    let result
    try {
      const data = await request('/addresses/search', { method: 'POST', body: { query } })
      result = { ...IDLE, items: data.items, hasMore: data.has_more }
    } catch (error) {
      result = { ...IDLE, error: error.message }
    }
    // 그 사이에 다시 찾았으면 이 답은 버린다.
    if (id === latest.current) setFound(result)
  }

  const close = () => onClose(stale.current)

  return (
    <Dialog labelledBy={titleId} busy={sending} onClose={close}>
      {/* 주소 칸에서 Enter를 누르면 저장이 아니라 찾기가 되도록 폼을 둘로 나눈다. */}
      <div className="form">
        <h2 id={titleId}>{place ? '장소 수정' : '장소 추가'}</h2>
        <form id={formId} {...form}>
          <TextField
            label="이름"
            type="text"
            autoComplete="off"
            hint={`집, 회사처럼 ${PLACE_LABEL_MAX}자까지`}
            {...field('label')}
          />
        </form>
        <form onSubmit={find} noValidate>
          <TextField
            ref={addressInput}
            label="주소"
            type="text"
            autoComplete="off"
            enterKeyHint="search"
            maxLength={QUERY_MAX}
            hint="도로명, 지번, 건물 이름으로 찾아요. 동·호수는 빼 주세요."
            {...address}
          >
            <SubmitButton kind="plain">찾기</SubmitButton>
          </TextField>
        </form>
        <p className="found-status" role="status">
          {found.sending && '찾고 있어요…'}
          {found.items?.length > 0 && `${found.items.length}곳을 찾았어요`}
          {found.items?.length === 0 &&
            `${regionName}에서 찾지 못했어요. 동·호수를 빼고 도로명과 건물 번호로 찾아 보세요.`}
        </p>
        {found.error && <FormMessage>{found.error}</FormMessage>}
        {found.items?.length > 0 && (
          <div className="found" role="radiogroup" aria-label="찾은 주소">
            {found.items.map((item, i) => (
              // 글이 같은 주소가 있을 수 있고, 목록은 통째로만 바뀐다.
              <label key={i}>
                <input
                  type="radio"
                  name="found"
                  form={formId}
                  checked={item === chosen}
                  onChange={() => {
                    choose(item)
                    setError('address', null)
                  }}
                />
                {item.address}
              </label>
            ))}
          </div>
        )}
        {found.hasMore && <p>더 많이 있어요. 건물 번호까지 적으면 정확해요.</p>}
        {message && <FormMessage>{message}</FormMessage>}
        <div className="dialog-buttons">
          <button className="button" type="button" disabled={sending} onClick={close}>
            취소
          </button>
          <SubmitButton form={formId} sending={sending}>
            {sending ? '저장 중…' : '장소 저장'}
          </SubmitButton>
        </div>
      </div>
    </Dialog>
  )
}
