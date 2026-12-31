# 코스 상세와 즐겨찾기 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**목표:** 추천 코스 하나를 자세히 보고, 이름을 붙여 저장하고, 마이페이지에서 다시 열거나 지운다.

**구조:** 백엔드는 저장된 코스에서 화장실, 공원, 방향을 볼 때마다 계산한다. 화면은 `/courses/:id`를 새로 만들고, 추천 결과에서만 아는 값(순위, 점수, 이유, 입구까지, 출발지)은 방문 기록의 `state.result`로 넘긴다.

**기술:** FastAPI, SQLAlchemy async, PostGIS, React 19.3, React Router 8.5.5, 카카오맵 JS SDK, Vitest

**명세:** [docs/specs/course-detail.md](../specs/course-detail.md)

## 공통 조건

- 새 라이브러리와 DB 구조 변경은 없다.
- 화면의 글은 명세의 문장을 그대로 쓴다. 글자 크기는 `rem`, 색은 `index.css`의 변수로만 쓴다.
- 누르는 것은 높이 44px 이상. 모든 화면에 `h1`이 있다(`HeadingFocus`).
- 커밋은 사용자가 요청할 때만 한다.

## 놓치기 쉬운 것

1. 주소로 바로 들어와 로그인한 뒤 "뒤로"를 누르면 사이트를 떠남 → 앱 안에서 왔는지 `state.cameFrom`으로만 판단한다 (작업 4, 5)
2. 이름이 받침으로 끝나면 "“성내천 왕복 · 북쪽”로"처럼 어색함 → 조사를 고른다 (작업 3)
3. 저장 창이 새로고침이나 React의 두 번 실행으로 다시 열림 → 열기 전에 방문 기록에서 표시를 지운다 (작업 5)
4. 탈퇴와 동시에 저장하면 외래 키 오류로 500 → 401로 답한다 (작업 2)
5. `bigint`를 넘는 삭제 번호로 500 → 422로 막는다 (작업 2)

## 파일

| 파일 | 맡은 일 |
|---|---|
| `backend/app/services/course_math.py` | `direction` |
| `backend/app/schemas/courses.py` | `CourseSummary` → `CourseShape` → `CourseOut`, `CourseDetailOut` |
| `backend/app/db/courses.py` | `find_course`, `parks_on`, `toilets_near` |
| `backend/app/api/courses.py` | `GET /courses/{id}` |
| `backend/app/db/favorites.py`, `schemas/favorites.py`, `api/favorites.py` (새로) | 즐겨찾기 |
| `lib/courseText.js` | 방향이 붙은 이름, 화장실·길 상태 글 |
| `lib/korean.js` (새로) | `withRo(name)`, `withEul(name)`: 받침에 맞는 조사 |
| `lib/courseDetail.js` (새로) | 상세로 가는 링크와 방문 기록에서 꺼낸 값 확인 |
| `lib/mapDrawing.js` (새로) | `MapView`와 `CourseMap`이 함께 쓰는 그리기. `MapView`에서 옮김 |
| `components/MapFrame.jsx` (새로) | 지도 상자, 실패 안내, 출처. `MapView`에서 옮김 |
| `components/CourseMap.jsx` (새로) | 상세 지도 |
| `components/Dialog.jsx`, `.css` (새로) | 창 여닫기. `WithdrawDialog`에서 옮김 |
| `pages/DetailPage.jsx`, `.css` (새로) | 상세 화면 |
| `pages/SaveCourse.jsx` (새로) | 저장 버튼, 저장 창, 저장한 안내 |
| `pages/Favorites.jsx`, `.css` (새로) | 마이페이지의 즐겨찾기 |
| `components/guards.jsx`, `pages/LoginPage.jsx` | 로그인한 뒤 방문 기록 되돌리기 |
| `components/CourseCards.jsx`, `pages/MapPage.jsx` | "자세히 보기" |

---

### 작업 1: 방향과 상세 API

**내보내는 것**
- `direction(line: Sequence[Sequence[float]]) -> str`: 첫 점에서 가장 먼 점의 쪽. `n ne e se s sw w nw`
- `find_course(engine, region, id) -> RowMapping | None`: `line`은 `[[경도, 위도]]`
- `parks_on(engine, region, id) -> list`: 1만㎡ 이상, 합쳐서 50m 넘게, 많이 지나는 순서
- `toilets_near(engine, region, line) -> list[(경도, 위도)]`: 생성할 때와 같은 `near_points`

- [x] **1. 실패하는 테스트** `test_course_math.py`: 8방향, 22.5도의 양쪽(22° `n`, 23° `ne`, 338° `n`, 337° `nw`), 가장 먼 점 기준 / `test_course_detail.py`: 생성 응답과 값이 같음, 공원 규칙, 404, 422, `last_recommended_at` / `test_courses_api.py`: `direction`
- [x] **2.** 구현하고 `pytest`, `ruff`

### 작업 2: 즐겨찾기 API

**쓰는 것**: 작업 1의 `direction`, `CourseSummary`, `CurrentUser`
**내보내는 것**: `add`, `list_all`, `remove` (`db/favorites.py`). 이름은 닉네임과 같은 `readable` 검사에 1~30자

- [x] **1. 실패하는 테스트** `test_favorites.py`: 명세의 "API: 즐겨찾기" 여섯 가지, 동시에 두 번 보내기, 다른 지역의 코스 404, 너무 큰 번호 422
- [x] **2.** 구현하고 `pytest`, `ruff`

### 작업 3: 이름, 글, 지도

**내보내는 것**
- `courseName(course)`: 왕복이고 `direction`이 있으면 "성내천 왕복 · 북쪽"
- `toiletText(count)`, `roadText(ratio)`, `withRo`, `withEul`
- `<CourseMap course start={ {lat, lng} | null } returnTo />`: `start`가 없으면 핀이 없고 입구를 늘 그린다

- [x] **1. 실패하는 테스트** `courseText.test.js`, `korean.test.js`(받침 없음, ㄹ, 다른 받침, 영어, 이모지), `CourseMap.test.jsx`(공원이 선 아래, 구멍 있는 공원, 핀이 있을 때와 없을 때, 번호 없음, 눌러도 아무 일 없음, 크기가 바뀌면 다시 맞춤)
- [x] **2.** `mapDrawing.js`와 `MapFrame.jsx`로 옮기고 `MapView` 테스트가 그대로 통과하는지 확인
- [x] **3.** 구현

### 작업 4: 상세 화면과 "자세히 보기"

**내보내는 것** (`lib/courseDetail.js`)
- `detailLink(course, cameFrom, result) -> {to, state}`. `cameFrom`은 `'courses' | 'mypage'`, `state`는 `{cameFrom, name, result}`
- `readDetail(state) -> {cameFrom, name, result}`. 망가진 값은 `null`. `result`는 `{rank, score, reason, access_m, start}`

- [x] **1. 실패하는 테스트** `CourseDetail.test.jsx`: 명세의 "상세 화면" 아홉 가지 / `CourseCards.test.jsx`, `CourseSearch.test.jsx`: 링크, 고르기와 나뉨, 돌아왔을 때 커서와 고른 카드
- [x] **2.** 구현

### 작업 5: 저장과 로그인

**내보내는 것**
- `<Dialog title describedBy busy onClose>`: 커서 가두기, Esc, 보내는 중 닫기 막기
- `<SaveCourse course />`
- 로그인 화면의 `state`: `{from, fromState, backState}`. 로그인하면 `from`으로 `fromState`를 가지고, 뒤로 가면 `backState`를 가지고 간다
- 상세의 `state.save = {name: string | null}`: 로그인하고 돌아왔으니 저장 창을 열라는 표시

- [x] **1. 실패하는 테스트** `SaveCourse.test.jsx`: 명세의 "저장" 일곱 가지
- [x] **2.** `Dialog`로 옮기고 `WithdrawDialog` 테스트가 그대로 통과하는지 확인
- [x] **3.** 구현

### 작업 6: 마이페이지 즐겨찾기

- [x] **1. 실패하는 테스트** `Favorites.test.jsx`: 명세의 "마이페이지" 다섯 가지, 삭제한 뒤 커서, 올해가 아닌 날짜
- [x] **2.** 구현

### 작업 7: 확인과 문서

- [x] 전체 테스트, `oxlint`, `ruff`, 빌드
- [x] 실제 백엔드와 카카오맵으로 명세의 "직접 확인". 시험용 회원은 확인한 뒤 화면에서 탈퇴시킨다
- [x] 명세의 "함께 고칠 문서"를 고친다
