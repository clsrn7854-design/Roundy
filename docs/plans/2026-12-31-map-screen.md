# 지도 메인 화면 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**목표:** 출발지를 검색이나 지도로 정하면 그곳의 러닝 지수를 바로 보여준다.

**구조:** 서비스 지역(이름, 처음 출발지, 경계)은 백엔드 파일 하나에 두고 `GET /region`으로 화면에 준다. 화면은 경계로 출발지를 바로 판단하고, 서버는 검색 결과와 컨디션 좌표를 확인한다. `MapPage`가 출발지 하나를 들고, 지도·검색 창·러닝 지수 카드는 그것을 받아 그리기만 한다.

**기술:** FastAPI, httpx, Redis / React 19.3, React Router 8.5.5, 카카오맵 JS SDK, Vitest

**명세:** [docs/specs/map-screen.md](../specs/map-screen.md). 러닝 지수 규칙은 [conditions.md](../specs/conditions.md), 응답 모양은 [api.md](../specs/api.md)

## 공통 조건

- 새 라이브러리와 DB 구조 변경은 없다.
- 백엔드는 컨테이너에서(`docker compose exec backend pytest`), 화면은 `frontend/`에서(`npm test`, `npm run lint`, `npm run build`) 돌린다.
- 카카오와 공공데이터는 테스트에서 가짜로 대신한다. 실제 호출은 마지막 확인 때 손으로 몇 번만 한다.
- 카카오 결과, 검색어, 카카오 키를 DB·Redis·로그에 남기지 않는다.
- 화면의 글은 명세의 문장을 그대로 쓴다. 글자 크기는 `rem`, 색은 `index.css`의 변수로만 쓴다.
- 누르는 것은 높이 44px 이상. 안내 영역(`role="status"`)은 처음부터 두고 글만 바꾼다. 모든 화면에 `h1`이 있다(`HeadingFocus`).
- 커밋은 사용자가 요청할 때만 한다.

## 놓치기 쉬운 것

1. 닫기를 연달아 누르면 뒤로 가기가 두 번 되어 사이트를 떠남 → 작업 5
2. 되돌리기나 "다시 불러오기"를 누르면 버튼이 없어져 커서가 사라짐 → 작업 4, 6
3. 여러 번 옮긴 뒤 되돌리기: 처음이 아니라 바로 앞 출발지로 간다 → 작업 4
4. 카카오가 200으로 이상한 모양을 보냄: 서버 오류가 아니라 503이나 다른 쪽 결과로 처리한다 → 작업 2
5. 다른 시간대의 브라우저: 기준 시각은 서버가 준 한국 시각 그대로 보여준다 → 작업 6

## 파일

| 파일 | 맡은 일 |
|---|---|
| `data/build_region.py`, `data/regions.json` | OSM에서 경계를 꺼내 지역 파일 만들기. `regions.json`에 처음 출발지(`start`)를 더함 |
| `backend/app/data/regions/songpa.json` | 이름, 처음 출발지, 경계 |
| `backend/app/services/region.py` | 지역 파일 읽기, 안인지 판단 |
| `backend/app/services/places.py` | 카카오 검색과 결과 합치기 |
| `backend/app/api/region.py`, `api/places.py`, `schemas/places.py` | API |
| `backend/app/services/running_index.py`, `api/conditions.py` | `low_factors`, 지역 밖 400 |
| `frontend/src/lib/region.js` | `contains(boundary, location)` |
| `frontend/src/lib/startPoint.js` | 출발지를 `sessionStorage`에 읽고 쓰기 |
| `frontend/src/lib/conditionText.js` | 컨디션 응답을 화면의 글로 바꾸기 |
| `frontend/src/lib/useConditions.js` | 컨디션 조회, 늦은 응답 버리기, 10분 뒤 다시 받기 |
| `frontend/src/components/MapView.jsx` | 카카오맵, 핀, 경계 선 |
| `frontend/src/components/SearchDialog.jsx` | 출발지 검색 창 |
| `frontend/src/components/IndexCard.jsx` | 러닝 지수 카드 |
| `frontend/src/lib/useReturnFocus.js` | 사라지는 버튼에 있던 커서를 다른 곳으로 옮기기 |
| `frontend/src/components/MapMessage.jsx` | 지도 아래쪽 안내와 "되돌리기" |
| `frontend/src/components/Retry.jsx` | 오류 안내와 다시 부르는 버튼. 사라질 때 커서를 옮김 |
| `frontend/src/pages/MapPage.jsx` | 출발지 상태, 안내와 되돌리기 |

---

### 작업 1: 서비스 지역과 GET /region

**내보내는 것**
- `region.py`: `Region(name, start, boundary)`, `Region.contains(lat, lng) -> bool`, `Region.near(lat, lng) -> bool`(감싸는 네모 + 0.01도), `Region.bbox -> (west, south, east, north)`, `service_region() -> Region`
- `Settings.service_region = "songpa"`

- [x] **1.** `build_region.py`: `admin_level=6`이고 이름이 `regions.json`의 `name`과 같은 영역을 MultiPolygon으로 저장한다. 좌표는 소수 여섯째 자리. 넓이와 점 개수를 출력한다(33.9㎢, 704개와 비교).
- [x] **2. 실패하는 테스트** `tests/test_region.py`: 석촌호수·올림픽공원·가든파이브는 안, 건대입구·천호역·코엑스는 밖 / 구멍 안은 밖 / `GET /region`의 모양
- [x] **3.** 구현. 안인지는 짝홀 규칙(점에서 오른쪽으로 그은 선이 경계를 만나는 횟수)으로 센다. 구멍도 같은 셈에 넣으면 따로 처리하지 않아도 된다.

### 작업 2: POST /places/search

**내보내는 것**
- `places.py`: `KakaoClient(http, key)`, `search_places(client, region, query) -> list[PlaceOut]`, 둘 다 못 쓰면 `PlacesUnavailable`
- `deps.py`: `limit_requests(request, name, limit)`을 뽑아 `limit_auth`와 `limit_search`(60회)가 함께 쓴다

- [x] **1. 실패하는 테스트** `tests/test_places.py`: 주소 먼저, 합쳐서 최대 10개 / 지역 밖은 뺌 / 한쪽 실패는 다른 쪽 결과 / 둘 다 실패, 한쪽 실패에 남은 결과 없음은 503 `EXTERNAL_UNAVAILABLE` / 이상한 모양의 200도 실패로 봄 / 빈칸과 51자는 422 / 61번째는 429와 `Retry-After` / 느리면 실패 / Redis와 로그에 장소, 검색어, 키가 없음
- [x] **2.** 구현. 장소는 `keyword.json`(`rect`=감싸는 네모, `size=15`), 주소는 `address.json`(`size=30`)을 `asyncio.gather`로 함께 부른다. 헤더는 `Authorization: KakaoAK {키}`.

### 작업 3: GET /conditions

- [x] **1. 실패하는 테스트**: 40.5점 예시의 `low_factors == ["temperature", "air"]` / 60점은 넣지 않음(바람 5m/s) / `indoor`와 `unavailable`은 빈 목록 / 서비스 지역에서 먼 좌표는 400이고 외부 API를 부르지 않음 / 경계 바로 밖의 줄인 좌표는 200
- [x] **2.** 구현. `가중치 × (100 - 항목 점수)`가 큰 순서.

### 작업 4: 출발지와 지도

**내보내는 것**
- `region.js`: `contains(boundary, {lat, lng})`
- `startPoint.js`: `readStart(region)`, `saveStart(start)`. 모양은 `{name, location: {lat, lng}}`
- `MapView({boundary, location, center, onPick, returnTo})`: `onPick(location)`이 `false`면 핀을 제자리로 돌린다. `center`가 새 객체로 바뀔 때만 지도를 옮긴다.
- `test/helpers.jsx`: `fakeKakao()`는 `click(location)`, `drag(location)`, `map`, `marker`를 준다

- [x] **1. 실패하는 테스트** `region.test.js`, `startPoint.test.js`, `MapPage.test.jsx`: 명세 완료 조건의 "출발지 (화면)"에서 검색을 뺀 것, `GET /region` 실패, 지도 실패
- [x] **2.** 구현. 지도 누르기는 0.3초 기다리고 그 사이 또 누르면 취소한다. 경계는 채우지 않은 선으로 그린다.

### 작업 5: 검색 창

**내보내는 것:** `SearchDialog({regionName, onPick, onClose})`

- [x] **1. 실패하는 테스트** `SearchDialog.test.jsx`: 고르면 이름·핀·지도 위치가 바뀜 / 뒤로 가기, Esc, 닫기로 창만 닫힘 / 닫기를 두 번 눌러도 사이트를 떠나지 않음 / 결과 없음, 503, 429의 안내 / 늦은 응답은 버림 / Enter를 누르기 전에는 보내지 않음
- [x] **2.** 구현. 열림은 방문 기록의 상태(`location.state.search`)로 둔다. 그래서 뒤로 가기가 창을 닫는다. `<dialog>`의 `showModal`을 쓴다.

### 작업 6: 러닝 지수 카드

**내보내는 것:** `useConditions(location) -> {data, error, loading, receivedAt, reload}`, `IndexCard({location})`

- [x] **1. 실패하는 테스트** `conditionText.test.js`, `IndexCard.test.jsx`: 명세 완료 조건의 "러닝 지수 (화면)" 전부
- [x] **2.** 구현. 모바일은 한 줄 요약을 눌러 펼치고, PC는 늘 펼친다. 둘은 CSS로만 나눈다.

### 작업 7: 확인

- [x] 전체 테스트, 린트, 빌드
- [x] 실제 백엔드와 카카오맵으로 명세의 "직접 확인"
- [x] 명세의 완료 조건 표시, `api.md`, `conditions.md`, `.env.example`, `CLAUDE.md` 고치기
