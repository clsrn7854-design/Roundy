import { useEffect, useId, useState } from 'react'
import { Link } from 'react-router'
import { request } from '../lib/api.js'
import { contains } from '../lib/region.js'
import './PlaceShortcuts.css'
import './choices.css'

/** 출발지 검색 창의 저장된 장소. 늦게 오거나 실패해도 검색을 막지 않는다. */
export function PlaceShortcuts({ region, onPick }) {
  const titleId = useId()
  const [items, setItems] = useState(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let left = false
    request('/users/me/places').then(
      (data) => !left && setItems(data.items),
      () => !left && setFailed(true),
    )
    return () => {
      left = true
    }
  }, [])

  if (failed) return <p className="shortcuts-text">저장된 장소를 불러오지 못했어요</p>
  if (!items) return null
  if (items.length === 0) {
    return (
      <p className="shortcuts-text">
        <Link to="/mypage">집이나 회사 저장하기</Link>
      </p>
    )
  }
  // 저장한 뒤에 서비스 지역이 바뀌었으면 출발지로 쓸 수 없다.
  const usable = items.filter(({ location }) => contains(region.boundary, location))
  if (usable.length === 0) return null
  return (
    <div className="shortcuts">
      <p id={titleId} className="shortcuts-text">
        저장된 장소
      </p>
      <ul className="choices" aria-labelledby={titleId}>
        {usable.map(({ id, label, address, location }) => (
          <li key={id}>
            <button
              type="button"
              className="choice"
              aria-label={`${label}, ${address}`}
              onClick={() => onPick({ name: label, location })}
            >
              {label}
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
