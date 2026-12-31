import { conditionsText, relaxText } from '../lib/courseText.js'
import './CoursePanel.css'

/** 지도 아래의 판. title은 판이 바뀔 때 커서를 받을 제목의 ref다. */
function Panel({ title, heading, children }) {
  return (
    <section className="panel">
      <h2 ref={title} tabIndex={-1}>
        {heading}
      </h2>
      {children}
    </section>
  )
}

export function Searching({ onCancel, title }) {
  return (
    <Panel title={title} heading="코스를 만들고 있어요">
      <p>걸어서 2km 안에 있는 강변과 공원을 살펴보고 있어요.</p>
      {/* 얼마나 남았는지 알 수 없어서 움직이기만 한다. */}
      <div className="panel-bar" aria-hidden="true" />
      <div className="panel-buttons">
        <button type="button" className="button" onClick={onCancel}>
          취소
        </button>
      </div>
    </Panel>
  )
}

/** onRetry가 없으면 다시 보내도 같은 답이 오는 실패다. */
export function SearchFailed({ message, onRetry, onBack, title }) {
  return (
    <Panel title={title} heading={message}>
      <div className="panel-buttons">
        {onRetry && (
          <button type="button" className="button button-main" onClick={onRetry}>
            다시 시도
          </button>
        )}
        <button type="button" className="button" onClick={onBack}>
          조건 바꾸기
        </button>
      </div>
    </Panel>
  )
}

export function NoCourses({ conditions, suggestion, onRelax, onChangeStart, onBack, title }) {
  const heading = suggestion
    ? `${conditions.distance_km}km 코스를 찾지 못했어요`
    : '근처에서 맞는 코스를 찾지 못했어요'
  return (
    <Panel title={title} heading={heading}>
      <p>고른 조건: {conditionsText(conditions)}</p>
      <p className="panel-suggestion">{suggestion?.message ?? '출발지를 바꿔 보세요.'}</p>
      <div className="panel-buttons">
        {suggestion ? (
          <button
            type="button"
            className="button button-main"
            onClick={() => onRelax(suggestion.conditions)}
          >
            {relaxText(conditions, suggestion.conditions)}
          </button>
        ) : (
          <button type="button" className="button button-main" onClick={onChangeStart}>
            출발지 바꾸기
          </button>
        )}
        <button type="button" className="button" onClick={onBack}>
          조건 바꾸기
        </button>
      </div>
    </Panel>
  )
}
