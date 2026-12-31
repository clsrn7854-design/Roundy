# 코스 화면 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**목표:** 지도 화면에서 거리와 조건을 골라 추천 코스를 찾고, 카드와 지도로 비교한다.

**구조:** `MapPage` 하나가 조건 고르기와 결과 보기를 오간다. 지금 어느 모습인지는 방문 기록(`location.state.courses`)에 `{id, start, conditions, data, selected}`로 두고, `data`가 비어 있으면 찾는 중이다. 카드와 지도는 받은 값을 그리기만 한다.

**기술:** React 19.3, React Router 8.5.5, 카카오맵 JS SDK, Vitest

**명세:** [docs/specs/course-screen.md](../specs/course-screen.md). 응답 모양은 [api.md](../specs/api.md)의 "코스"

## 공통 조건

- 새 라이브러리, 백엔드, DB 구조 변경은 없다.
- 화면의 글은 명세의 문장을 그대로 쓴다. 글자 크기는 `rem`, 색은 `index.css`의 변수로만 쓴다.
- 누르는 것은 높이 44px 이상. 모든 화면에 `h1`이 있다(`HeadingFocus`).
- 실제 `POST /courses/generate`는 마지막 확인 때만 손으로 부른다(1분에 10번까지).
- 커밋은 사용자가 요청할 때만 한다.

## 놓치기 쉬운 것

1. 뒤로 가는 버튼을 연달아 누르면 뒤로 가기가 두 번 되어 사이트를 떠남 → 작업 5
2. 지도를 누르고 0.3초 안에 "코스 찾기"를 누르면 결과를 보는 중에 출발지가 바뀜 → 작업 4
3. 조건 고르기로 돌아올 때 지도 크기가 함께 바뀌어, 출발지가 아니라 코스 가운데로 돌아감 → 작업 4
4. 카드를 넘기는 도중에 지나가는 카드가 모두 골라져 지도가 계속 움직임 → 작업 3
5. 995m가 "1000m"로 보임 → 작업 1

## 파일

| 파일 | 맡은 일 |
|---|---|
| `lib/courseConditions.js` (새로) | 거리·조건 초안, `sessionStorage`, 회원 설정 읽기 |
| `lib/courseText.js` (새로) | 코스와 조건을 화면의 글로 바꾸기 |
| `lib/courseHistory.js` (새로) | 방문 기록에서 꺼낸 결과가 쓸 수 있는 모양인지 확인 |
| `lib/useWide.js` (새로) | 768px 이상인지 |
| `lib/api.js` | 요청마다 제한 시간을 정할 수 있게 함 |
| `components/choices.jsx`, `choices.css` (새로) | 고르는 버튼. `PreferencesForm`에서 옮김 |
| `components/CoursePicker.jsx`, `.css` (새로) | 거리와 조건 고르기, "코스 찾기" |
| `components/CoursePanel.jsx`, `.css` (새로) | 찾는 중, 실패, 맞는 코스 없음 |
| `components/CourseCards.jsx`, `.css` (새로) | 코스 카드 |
| `components/MapView.jsx` | 코스 선, 번호, 입구, 화장실, 지도 맞추기 |
| `components/IndexCard.jsx` | 결과를 볼 때 PC에서도 한 줄(`compact`) |
| `pages/MapPage.jsx` | 두 모습을 오가기, 요청, 뒤로 가기 |
| `pages/MyPage.jsx`, `WithdrawDialog.jsx` | 로그아웃·탈퇴·선호 조건 저장 때 고친 조건 지우기 |

---

### 작업 1: 계산, 저장, 요청

**내보내는 것**
- `courseText.js`: `courseName(course)`, `kmText(m)`, `timeText(m, pace)`, `accessText(m)`, `paceText(sec)`, `conditionsText(conditions)`, `relaxText(before, after)`, `NEARBY_M = 50`
- `courseConditions.js`: `PRESETS`, `CUSTOM`, `splitDistance(km) -> {choice, customDistance}`, `joinDistance(draft) -> km | null`, `clearConditions()`, `useCourseConditions(session) -> {draft, change(part), pace}`. 초안은 `{choice, customDistance, flat, toilet}`
- `courseHistory.js`: `readCourses(state) -> entry | null`
- `api.js`: `request(path, {method, body, timeoutMs = 10_000})`

- [x] **1. 실패하는 테스트**: 5000m, 390초 → "33분" / 10000m → "1시간 5분" / 60분 → "1시간" / 49m "바로 앞", 930m, 995m "1.0km", 1400m "1.4km" / 이름 세 종류 / 제안 버튼 글 네 종류 / 저장된 값이 망가졌거나 저장소를 못 쓰면 처음 값 / 망가진 방문 기록은 `null` / 제한 시간 15초
- [x] **2.** 구현

### 작업 2: 거리와 조건 고르기

**내보내는 것**
- `choices.jsx`: `Choice({pressed, onClick, children})`, `Toggle({on, onClick, children})`(켜지면 체크 표시)
- `CoursePicker({draft, onChange, onFind(conditions), findButton})`

- [x] **1.** `Choice`와 체크 표시를 옮기고 마이페이지 테스트가 그대로 통과하는지 본다.
- [x] **2. 실패하는 테스트** `CoursePicker.test.jsx`: 고른 조건을 그대로 보냄 / 1.9, 10.1, 5.55, 빈칸은 보내지 않고 이유와 커서 / 직접 입력을 고르면 칸으로 커서 / Enter로 찾기
- [x] **3.** 구현

### 작업 3: 카드와 안내 판

**내보내는 것**
- `CourseCards({courses, selected, onSelect(index), pace, title})`
- `Searching({onCancel, title})`, `SearchFailed({message, onRetry, onBack, title})`, `NoCourses({conditions, suggestion, onRelax, onChangeStart, onBack, title})`. `title`은 커서를 받을 제목의 ref

- [x] **1. 실패하는 테스트** `CourseCards.test.jsx`: 표의 값 / 화장실 0곳, 확인 필요 0.4% / `aria-pressed` / 넘기기가 멈춘 뒤 가운데 카드 하나만 골라짐 / 고른 카드로 옮김
- [x] **2.** 구현. 넘기기가 0.12초 멈추면 가운데에 가장 가까운 카드를 고른다.

### 작업 4: 지도

**내보내는 것**
- `MapView`에 `courses`, `selected`, `onSelect(index)`, `locked`를 더한다.
- `helpers.jsx`의 `fakeKakao()`: `shown()`(지금 그려진 선과 표시), `bounds`, `resize()`

- [x] **1. 실패하는 테스트** `MapView.test.jsx`: 고른 코스는 실선, 나머지는 점선 / 번호는 입구에서 가장 먼 점 / 입구와 화장실은 고른 코스에만, 50m 미만이면 입구 없음 / 출발지와 고른 코스로 맞춤 / 번호 누르기 / 잠기면 누르기와 끌기가 안 되고, 0.3초 전에 누른 것도 버림 / 코스가 없어지면 모두 지우고 출발지로 / 크기가 바뀌면 다시 맞춤
- [x] **2.** 구현. 크기는 창이 아니라 지도 상자를 `ResizeObserver`로 본다.

### 작업 5: 화면 연결

- [x] **1. 실패하는 테스트** `CourseSearch.test.jsx`: 명세 완료 조건 중 남은 것 전부
- [x] **2.** 구현. 요청은 찾는 중인 방문 기록을 따라 보내고, 그 기록을 떠나면 답을 버린다.

### 작업 6: 실제로 확인

- [x] 백엔드와 카카오맵으로 명세의 "직접 확인"을 본다.
- [x] `npm test`, `npm run lint`, `npm run build`
- [x] 명세의 완료 조건, `map-screen.md`의 열린 질문, `CLAUDE.md`, 기획서 진행 표시를 고친다.
