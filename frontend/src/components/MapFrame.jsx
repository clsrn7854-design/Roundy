import { Retry } from './Retry.jsx'
import './MapView.css'

/** 지도가 들어갈 상자와 실패 안내, 출처. box는 카카오맵이 그릴 곳의 ref다. */
export function MapFrame({ box, failed, loading, onRetry, returnTo }) {
  return (
    <div className="map-view">
      <div ref={box} className="map" />
      {failed && (
        <div className="map-failed">
          <Retry
            message="지도를 불러오지 못했어요"
            busy={loading}
            returnTo={returnTo}
            onRetry={onRetry}
          />
        </div>
      )}
      <a
        className="map-credit"
        href="https://www.openstreetmap.org/copyright"
        target="_blank"
        rel="noreferrer"
      >
        © OpenStreetMap
      </a>
    </div>
  )
}
