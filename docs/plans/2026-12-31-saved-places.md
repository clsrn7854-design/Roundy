# 저장된 장소 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**목표:** 집이나 회사를 도로명주소로 찾아 저장하고, 출발지 검색 창에서 바로 고른다.

**구조:** 백엔드가 도로명주소 검색 API와 좌표제공 API를 부른다. 화면은 받은 `code`를 그대로 돌려보내고, 좌표는 서버가 받아 PostGIS로 바꿔 저장한다. 화면은 마이페이지 카드, 추가·수정 창, 검색 창의 바로가기 세 부분이다.

**기술:** FastAPI, httpx, SQLAlchemy async, PostGIS, React 19.3, Vitest

**명세:** [docs/specs/saved-places.md](../specs/saved-places.md)

## 공통 조건

- 새 라이브러리와 DB 구조 변경은 없다. 외부 API는 테스트에서 가짜로 대신한다.
- 화면의 글은 명세의 문장을 그대로 쓴다. 누르는 곳은 44px 이상, 색은 `index.css`의 변수.
- 검색어, 주소, 승인키를 로그에 남기지 않는다.
- 커밋은 사용자가 요청할 때만 한다.

## 놓치기 쉬운 것

1. 저장된 주소는 50자가 넘을 수 있어 수정 창에서 그대로 찾으면 422 → 괄호 앞까지만 채운다 (작업 3)
2. 수정 창에서 주소 글만 고치고 찾지 않은 채 저장하면 옛 주소가 조용히 남음 → 고르라고 알린다 (작업 3)
3. 저장하는 사이에 탈퇴하면 외래 키 오류로 500 → 401 (작업 2)
4. 지도를 보고 있는 탭은 다른 탭의 로그아웃을 모르고 집 위치를 들고 있음, "되돌리기"로 다시 살아날 수도 있음 → 안내까지 지운다 (작업 4)
5. 검색어의 `--`도 SQL 주석으로 보일 수 있음 → 빈칸으로 바꾼다 (작업 1)

## 파일

| 파일 | 맡은 일 |
|---|---|
| `backend/app/services/addresses.py` (새로) | 검색어 거르기, `JusoClient` |
| `backend/app/schemas/saved_places.py`, `db/saved_places.py`, `api/saved_places.py` (새로) | 주소 찾기와 저장된 장소 API |
| `backend/app/core/config.py` | `juso_search_key`, `juso_coord_key` |
| `components/RemoveDialog.jsx` (새로) | 삭제 확인 창. `Favorites`에서 옮겨 함께 쓴다 |
| `pages/SavedPlaces.jsx`, `.css` (새로) | 마이페이지 카드 |
| `pages/PlaceDialog.jsx`, `.css` (새로) | 추가와 수정 창 |
| `components/PlaceShortcuts.jsx` (새로), `SearchDialog.jsx` | 검색 창의 바로가기 |
| `lib/startPoint.js`, `lib/session.js`, `pages/MapPage.jsx` | 로그아웃하면 출발지 지우기 |

---

### 작업 1: 주소 찾기

**내보내는 것**
- `safe_query(text: str) -> str | None`: 보낼 수 없으면 `None`
- `JusoClient(http, search_key, coord_key)`: `search(query) -> AddressesOut`, `locate(code) -> tuple[float, float]`(UTM-K의 x, y)
- `AddressesUnavailable`(503), `AddressNotLocated`(400)

- [x] **1. 실패하는 테스트** `test_addresses.py`: 명세의 "API: 주소 찾기" 7개
- [x] **2. 구현하고 통과 확인** `docker compose exec backend pytest tests/test_addresses.py`

### 작업 2: 저장된 장소 API

**내보내는 것** (`db/saved_places.py`)
- `to_wgs84(engine, x, y) -> Location`
- `add(engine, user_id, label, address, location) -> RowMapping`: `PlaceLimit`, `LabelTaken`, 탈퇴했으면 `LookupError`
- `list_all(engine, user_id)`, `change(engine, user_id, id, values) -> RowMapping | None`, `remove(engine, user_id, id) -> bool`

- [x] **1. 실패하는 테스트** `test_saved_places.py`: 명세의 "API: 저장된 장소" 9개. 좌표는 UTM-K (953935.5, 1952044.1) → (37.5666, 126.9784)처럼 PostGIS로 미리 구한 값과 비교
- [x] **2. 구현하고 통과 확인**

### 작업 3: 마이페이지

- `rules.js`: `PLACE_LABEL_MAX = 20`, `PLACE_MAX = 5`, `placeLabelError`, `REJECTED.label`
- `useForm`에 `others`(다른 폼에 있는 칸의 ref)를 더해, 주소 칸으로도 커서를 옮긴다
- 이름과 주소는 **서로 다른 폼**이다. 주소 칸의 Enter가 저장이 아니라 찾기가 된다. 저장 버튼은 `form` 속성으로 이름 폼에 묶는다

- [x] **1. 실패하는 테스트** `SavedPlaces.test.jsx`: 명세의 "마이페이지" 9개
- [x] **2. 구현하고 통과 확인**

### 작업 4: 출발지

- `clearStart()`를 `session.js`의 `change`가 부른다. 로그인이 끝났고 이유가 만료가 아닐 때만이다

- [x] **1. 실패하는 테스트** `MapPage.test.jsx`, `startPoint.test.js`, `MyPage.test.jsx`, `WithdrawDialog.test.jsx`: 명세의 "출발지" 6개
- [x] **2. 구현하고 통과 확인**

### 작업 5: 확인과 문서

- [x] 전체 테스트, ruff, oxlint, 빌드
- [x] 실제 화면: 375×667, 667×375, 800, 1440, 200% 확대, 키보드
- [ ] 실제 키로 공개된 건물 3곳을 카카오맵에서 확인 (`JUSO_SEARCH_KEY`가 있을 때)
- [x] 명세의 "함께 고칠 문서"
