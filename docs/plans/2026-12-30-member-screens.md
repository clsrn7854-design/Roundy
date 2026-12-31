# 회원 화면 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**목표:** 가입, 로그인, 마이페이지(계정과 선호 조건), 탈퇴 화면을 만들어 이미 있는 회원 API에 연결한다.

**구조:** 로그인 상태는 React 밖의 작은 저장소(`lib/session.js`) 하나가 맡고, 화면은 `useSession()`으로 읽는다. API 호출(`lib/api.js`)이 401을 받으면 저장소를 비우고, 어느 화면으로 보낼지는 라우트를 감싼 `RequireLogin`과 `GuestOnly`만 정한다. 그래서 각 화면은 이동을 신경 쓰지 않는다.

**기술:** React 19.3, React Router 8.5.5, Vite 8, Vitest 5.1.2, Testing Library, jsdom

**명세:** [docs/specs/member-screens.md](../specs/member-screens.md). 입력 규칙은 [docs/specs/members.md](../specs/members.md), 색은 기획서의 "색 (새싹 라임)"

## 공통 조건

- 라이브러리는 이미 설치했다(2026-12-30). 더 추가하지 않는다. 이미 쓰던 Vite만 작업 1에서 8.3.5 → 8.3.8로 올린다.
- 프론트엔드 명령은 `frontend/`에서 호스트로 실행한다: `npx vitest run`, `npm run lint`, `npm run build`
- 화면에 나오는 글은 명세의 문장을 그대로 쓴다. 서버의 `message`도 바꾸지 않는다.
- `dangerouslySetInnerHTML`을 쓰지 않는다. 토큰과 비밀번호를 `console`에 남기지 않는다.
- 누르는 것은 높이 44px 이상, 입력 칸과 주요 버튼은 48px. 색은 `index.css`의 변수로만 쓴다.
- 테스트는 이름표와 버튼 글로 찾는다(`getByLabelText`, `getByRole`). 먼저 실패하는 것을 보고 구현한다.
- 작업이 끝날 때마다 테스트, 린트, 빌드가 모두 통과해야 한다. 커밋은 사용자가 요청할 때만 한다.

## 놓치기 쉬운 것

1. `localStorage`에 깨진 값이나 옛 모양이 있음: 멈추지 않고 로그아웃 상태로 연다 → 작업 1
2. 서버가 JSON이 아닌 500을 보냄(PostgreSQL이 꺼졌을 때): 연결 안내를 보여준다 → 작업 1
3. 이메일을 붙여넣어 앞뒤에 공백이 있음: 서버처럼 지우고 검사한다 → 작업 3
4. 비밀번호 관리 앱의 자동 채우기: `autocomplete` 값이 맞아야 저장과 채우기가 된다 → 작업 3
5. 아주 긴 이메일(254자)이 카드를 넘침: 줄을 바꿔 보여준다 → 작업 6에서 눈으로 확인
6. 마이페이지를 열어둔 채 다른 탭에서 다른 계정으로 로그인함: 새 계정의 정보를 다시 불러온다 → 작업 4
7. 탈퇴 안내가 나온 뒤 새로고침: 이동 정보는 새로고침해도 남으므로, 안내를 한 번 보여준 뒤 지운다 → 작업 2

## 파일 (`frontend/src/`)

| 파일 | 맡은 일 |
|---|---|
| `lib/session.js` | 토큰과 만료 시각, 끝난 이유, 다른 탭과 맞추기 |
| `lib/api.js` | 요청, 오류를 `ApiError`로 통일 |
| `lib/rules.js` | 입력 규칙과 안내 문장 |
| `components/fields.jsx` | `TextField`, `PasswordField`, `FormMessage` |
| `components/Page.jsx` | 뒤로 가기와 제목이 있는 화면 틀, 탭 제목 |
| `routes.jsx` | 주소 목록 |
| `components/guards.jsx` | 이동 규칙: `RequireLogin`, `GuestOnly` |
| `lib/useForm.js` | 검사하고 한 번만 보내는 입력 흐름 |
| `pages/MapPage.jsx` | 지금의 `App.jsx` 내용 + 로그인 링크와 안내 |
| `pages/LoginPage.jsx`, `SignupPage.jsx`, `NotFoundPage.jsx` | 화면 |
| `pages/MyPage.jsx`, `PreferencesForm.jsx`, `WithdrawDialog.jsx` | 마이페이지 |
| `test/setup.js`, `test/helpers.jsx` | 테스트 준비, 가짜 API |

`App.jsx`는 라우터만 띄우고, 지도 코드는 `MapPage.jsx`로 옮긴다. 테스트는 각 파일 옆에 `*.test.jsx`로 둔다.

---

### 작업 1: 테스트 준비, 로그인 상태, API 호출

**내보내는 것**
- `session.js`: `getSession(): {token, expiresAt} | null`, `startSession({access_token, expires_in})`, `endSession(reason: 'logout' | 'withdrawn' | 'expired')`, `getEndReason()`, `useSession()`. 저장 이름은 `roundy.session`
- `api.js`: `request(path, {method = 'GET', body} = {}): Promise<any>`(204는 `null`), `class ApiError extends Error {status, code, fields}`. `fields`는 422에서 틀린 칸 이름 목록이고 `message`는 화면에 그대로 쓰는 문장
- `helpers.jsx`: `fakeApi({'POST /auth/login': {status, body, headers} | (요청) => 응답})`는 보낸 요청 목록 `calls`를 돌려준다. `/health`는 기본으로 답하고, 정하지 않은 요청은 테스트를 실패시킨다. `renderApp(path)`는 실제 라우트를 메모리 라우터로 띄우고 `router`를 돌려준다(작업 2부터)

- [x] **0. Vite 올리기.** `npm install -D vite@8.3.8`. 8.3.0~8.3.6은 개발 서버를 네트워크에 열었을 때 외부에서 코드를 실행할 수 있다(GHSA-p4f5-76q4-ffq7). 지금은 `localhost`에만 열어서 해당하지 않지만 미리 막는다. `npm audit`이 0개인지 확인한다.
- [x] **1. 준비.** `vite.config.js`에 `test: { environment: 'jsdom', setupFiles: './src/test/setup.js', restoreMocks: true, unstubGlobals: true }`, `package.json`에 `"test": "vitest run"`. `setup.js`는 테스트마다 화면, `localStorage`, 로그인 상태를 비우고 `lib/kakaoMap.js`를 가짜로 바꾼다. jsdom에는 `<dialog>`의 `showModal`과 `close`가 없어서 `open` 속성을 켜고 끄는 대신 함수를 넣는다.
- [x] **2. 실패하는 테스트.** `lib/session.test.js`, `lib/api.test.js`

| 테스트 | 확인하는 것 |
|---|---|
| 저장하고 다시 읽는다 | `startSession` 뒤 모듈을 새로 불러도(`vi.resetModules`) 같은 토큰. 저장한 값의 이름은 `token`, `expiresAt`뿐 |
| 만료된 값은 지운다 | `expiresAt`이 지난 값으로 새로 부르면 `null`이고 저장한 값도 없음 |
| 깨진 값은 로그아웃으로 본다 | `"{"`, `"null"`, `{"token": 1}` |
| 저장할 수 없어도 동작한다 | `Storage.prototype.setItem`과 `getItem`이 오류를 내도 `getSession()`에 토큰이 있음 |
| 다른 탭의 로그아웃과 로그인을 따른다 | `storage` 이벤트로 `null`과 새 값. `key`가 `null`(전체 삭제)일 때도 로그아웃 |
| 토큰을 붙여 보낸다 | `Authorization: Bearer ...`, 로그인 전에는 헤더 없음, 본문은 JSON |
| 서버 오류를 그대로 전한다 | 409 → `code`, `message` |
| 422는 칸 이름을 알려준다 | `fields`가 `['nickname']`, `message`는 "입력한 내용을 확인해 주세요."(서버의 422에는 화면에 쓸 문장이 없음) |
| 429는 초를 알려준다 | `Retry-After: 42` → "요청이 많아요. 42초 후 다시 시도해 주세요.", 헤더가 없으면 서버 문장 |
| 연결 실패, 시간 초과, JSON이 아닌 500 | 셋 다 "서버에 연결하지 못했어요. 잠시 후 다시 시도해 주세요." |
| 401 `TOKEN_INVALID`면 끝낸다 | 상태가 `null`, 이유가 `'expired'`. `LOGIN_FAILED` 401은 끝내지 않음 |
| 늦은 401은 새 로그인을 풀지 않는다 | 토큰 A로 보낸 뒤 B로 로그인하고 401을 받음 → B 유지 |

- [x] **3. 구현.** `session.js`는 `useSyncExternalStore`로 읽는다. 제한 시간은 `AbortSignal.timeout(10_000)`. 401을 처리할 때 보낸 토큰과 지금 토큰이 같은지 비교한다.
- [x] **4. 색.** `index.css`를 새싹 라임 변수와 밝은 화면 하나(`color-scheme: light`)로 바꾸고, `App.css`가 쓰는 옛 변수를 새 이름으로 바꾼다.
- [x] **5. 테스트, 린트, 빌드 통과**

### 작업 2: 주소와 이동

**내보내는 것:** `routes.jsx`의 `routes`(배열), `Page({title, backTo, children})`

이동 규칙은 여기에만 둔다.

| 감싸는 것 | 상황 | 보내는 곳 (모두 `replace`) |
|---|---|---|
| `RequireLogin` | 들어올 때부터 로그인 안 함 | `/login`, `state: {from}` |
| | 보던 중 `expired` | `/login`, `state: {from, expired: true}` |
| | 보던 중 `logout` | `/` |
| | 보던 중 `withdrawn` | `/`, `state: {notice: '탈퇴했어요. 그동안 고마웠어요.'}` |
| | 보던 중 다른 탭에서 로그아웃 | `/login`, `state: {from}` |
| `GuestOnly` | 로그인함 | `state.from` 또는 `/` |

로그인과 가입은 성공하면 `startSession`만 부르고, 이동은 `GuestOnly`가 한다. 로그아웃과 탈퇴도 `endSession`만 부른다. 화면이 직접 이동하면 `RequireLogin`과 겹쳐 로그인 화면이 잠깐 보인다.

- [x] **1. 실패하는 테스트.** `routes.test.jsx`

| 테스트 | 확인하는 것 |
|---|---|
| 지도 화면의 링크 | 로그인 전 "로그인", 로그인 후 "마이페이지" |
| 로그인 없이 `/mypage` | `/login`, 만료 안내 없음, `state.from === '/mypage'` |
| 보던 중 만료 | `/login`과 "로그인이 만료됐어요. 다시 로그인하면 보던 화면으로 돌아가요." |
| 로그인한 채 `/login`, `/signup` | `/`로 |
| 로그아웃 뒤 다시 `/mypage` | `/`가 아니라 `/login`으로 |
| 다른 탭에서 로그아웃 | `/mypage`에서 `/login`으로 |
| 없는 주소 | "없는 화면이에요", 링크를 누르면 `/` |
| 탭 제목 | `로그인 \| Roundy`, 지도는 `Roundy` |
| 안내는 한 번만 | `/`에 `notice`를 넘기면 보이고, 이동 정보에서는 지워짐 |

- [x] **2. 구현.** `RequireLogin`은 처음 들어올 때 로그인했는지를 `useState`로 기억한다. 그래야 예전에 로그아웃한 이유가 다음 방문에 영향을 주지 않는다. 지도 화면은 `state.notice`를 자기 상태로 옮겨 `role="status"`로 보여주고, 같은 주소로 `replace`해서 이동 정보를 비운다. 지도를 불러오는 중에 다른 화면으로 가면 지도를 만들지 않는다.
- [x] **3. 테스트, 린트, 빌드 통과**

### 작업 3: 로그인과 회원가입

**내보내는 것**
- `rules.js`: `emailError(text)`, `newPasswordError(text)`, `nicknameError(text)`는 문제가 없으면 `null`, 있으면 안내 문장. `countCharacters(text)`는 `[...text].length`(파이썬 `len`과 같음)
- `TextField({label, error, hint, ...input})`, `PasswordField`(같은 값 + "보기" 버튼, `aria-pressed`), `FormMessage({kind: 'error' | 'success', children})`

| 규칙 | 문장 |
|---|---|
| 이메일 | "이메일을 입력해 주세요." / "이메일 모양을 확인해 주세요. 예: runner@example.com" |
| 비밀번호 | "비밀번호를 입력해 주세요." / "비밀번호는 8자 이상 64자 이하로 써 주세요." |
| 닉네임 | "닉네임은 1자 이상 20자 이하로 써 주세요." / 서버 422: "쓸 수 없는 글자가 있어요. 다른 닉네임을 써 주세요." |

- [x] **1. 실패하는 테스트.** `LoginPage.test.jsx`, `SignupPage.test.jsx`

| 테스트 | 확인하는 것 |
|---|---|
| 보던 화면으로 돌아간다 | `/mypage` → 로그인 → `/mypage`. 바로 `/login`이면 `/` |
| 뒤로 가도 로그인 화면이 없다 | `/` → 로그인 링크 → 로그인 → `router.navigate(-1)` 뒤에도 `/login`이 아님. 가입을 거쳐도 같음 |
| 빈 칸은 보내지 않는다 | 요청 0개, 이메일 칸에 커서, 칸 아래 안내가 `aria-describedby`로 이어짐 |
| 로그인 실패 | 서버 문장이 `role="alert"`로 나오고 이메일과 비밀번호가 남음 |
| 고치면 오류가 사라진다 | 그 칸의 안내만 사라짐 |
| 이메일 공백과 자동 채우기 | `" a@b.kr "`을 보낼 수 있음. `autocomplete`는 `email`, `current-password`, 가입은 `new-password`, `nickname` |
| 가입 규칙 | 비밀번호 7자와 65자, 빈 닉네임, 이모지 21개는 안내가 나오고 요청 0개. 이모지 20개는 보냄 |
| 가입 안내 | "8자 이상. 잊으면 되찾을 수 없으니 꼭 기억해 두세요." |
| 이미 가입한 이메일 | 이메일 칸 아래 "이미 가입한 이메일이에요."와 로그인 링크. 링크를 눌러도 `from`이 유지됨 |
| 서버 422 | `nickname`이 틀렸다고 오면 닉네임 칸 아래에 안내하고 커서를 옮김 |
| 보기 버튼 | `type`이 `password` ↔ `text`. 눌러도 폼을 보내지 않음 |
| 두 번 눌러도 한 번만 | 답을 미뤄 두고 두 번 누름 → 요청 1개, 버튼 글 "로그인 중…" / "가입 중…" |
| 429와 연결 실패 | 버튼 위에 안내, 다시 보낼 수 있음 |

- [x] **2. 구현.** 두 화면이 같은 검사 흐름을 쓰므로 `lib/useForm.js`에 `useForm({initial, validate, submit})` → `{field(name), message, sending, onSubmit}`으로 묶는다. 두 번 보내는 것은 `ref`로 막는다(상태는 다음 그리기까지 늦다).
- [x] **3. 테스트, 린트, 빌드 통과**

### 작업 4: 마이페이지와 선호 조건

**내보내는 것:** `PreferencesForm({preferences, onSaved})`, `rules.js`의 `parseDistance(text): number | null`, `parsePace(minutes, seconds): number | null`. 규칙에 맞지 않으면 `null`이고, 전각 숫자와 쉼표도 받지 않는다.

| 규칙 | 문장 |
|---|---|
| 거리 | "2km부터 10km까지, 소수 첫째 자리까지 쓸 수 있어요." |
| 페이스 | "3분 0초부터 15분 0초까지 쓸 수 있어요. 초는 0~59예요." |

- [x] **1. 실패하는 테스트.** `MyPage.test.jsx`

| 테스트 | 확인하는 것 |
|---|---|
| 내 정보를 보여준다 | 닉네임, 이메일, 5km 선택됨, 평지 켜짐, 6분 30초. 받기 전 "불러오는 중…" |
| 3, 5, 10이 아닌 거리 | 7.5 → "직접 입력"이 켜지고 칸에 7.5 |
| 불러오기 실패 | 안내와 "다시 시도", 누르면 다시 불러 보여줌 |
| 바꾼 항목만 보낸다 | 평지만 끄면 본문이 `{"flat": false}`, "저장했어요.", 저장 버튼이 다시 막힘 |
| 되돌리면 저장할 수 없다 | 5km → 3km → 5km |
| 정하지 않음 | 본문이 `{"distance_km": null}` |
| 범위 밖은 보내지 않는다 | 거리 1.9, 10.1, 3.33, `３`, 빈 칸. 페이스 2분 59초, 15분 1초, 6분 60초. 안내와 요청 0개 |
| 저장 실패 | 서버 문장, 고른 값은 남음 |
| 다른 계정으로 바뀜 | `storage` 이벤트로 새 토큰이 오면 다시 불러 새 닉네임을 보여줌 |
| 로그아웃 | 저장한 토큰이 없고 `/` |
| 아직 없는 기능 | "즐겨찾기", "저장된 장소"라는 글이 없음 |

- [x] **2. 구현.** 고르는 버튼은 `aria-pressed`, 묶음은 `role="group"`과 이름. PC에서는 카드 두 줄(`grid-template-columns: repeat(auto-fit, minmax(min(420px, 100%), 1fr))`, 최대 1120px).
- [x] **3. 테스트, 린트, 빌드 통과**

### 작업 5: 탈퇴

**내보내는 것:** `WithdrawDialog({onClose})`

- [x] **1. 실패하는 테스트.** `WithdrawDialog.test.jsx`

| 테스트 | 확인하는 것 |
|---|---|
| 무엇이 지워지는지 알린다 | "계정과 저장한 장소, 즐겨찾기가 모두 지워지고 되돌릴 수 없어요." |
| 취소와 Esc | 요청 0개, 다시 열면 비밀번호 칸이 빔. Esc는 `cancel` 이벤트로 확인 |
| 비밀번호가 비었음 | 안내, 요청 0개 |
| 비밀번호가 틀림 | 403 → 칸 아래 서버 문장, 창이 열려 있고 로그인 유지 |
| 보내는 동안 닫을 수 없다 | 취소가 막히고 `cancel` 이벤트가 취소됨. 두 번 눌러도 요청 1개 |
| 탈퇴한다 | 본문이 `{"password": ...}`, 저장한 토큰 없음, `/`에서 "탈퇴했어요. 그동안 고마웠어요." |

- [x] **2. 구현.** `<dialog>`와 `showModal()`을 쓴다. 커서를 가두고 Esc를 처리하는 일을 브라우저가 해준다. 열려 있을 때만 그려서 닫으면 비밀번호가 사라지게 한다.
- [x] **3. 테스트, 린트, 빌드 통과**

### 작업 6: 실제로 확인하고 문서 맞추기

- [x] **1. 브라우저에서 끝까지.** 개발 서버와 실제 백엔드로 `check-{무작위}@example.com` 가입 → 선호 조건 저장 → 새로고침 → 로그아웃 → 틀린 비밀번호로 로그인 → 로그인 → 틀린 비밀번호로 탈퇴 → 탈퇴. 횟수 제한(1분 10회)에 걸리지 않게 나눠서 한다. 시험용 회원이 남지 않았는지 확인한다.
- [x] **2. 모양.** 375px와 1440px에서 화면마다 스크린샷을 찍어 와이어프레임과 비교한다. 긴 이메일도 넣어 본다. 지도 화면이 전처럼 나오는지 본다.
- [x] **3. 키보드.** Tab과 Enter, Esc만으로 가입, 저장, 탈퇴 창을 쓰고 지금 고른 곳이 보이는지 확인한다.
- [x] **4. 문서.** `member-screens.md` 완료 조건 표시와 "승인". `CLAUDE.md`에 `npm test`와 "화면은 `request`로만 API를 부르고, 이동은 `routes.jsx`가 정한다"를 더한다.
- [x] **5. 새 에이전트 검토.** 회원 화면의 변경만 넘긴다.
