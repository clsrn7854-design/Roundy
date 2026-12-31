# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Roundy는 출발지와 거리를 정하면 가까운 강변·공원에서 뛰고 제자리로 돌아오는 러닝 코스를 추천하고, 날씨·대기질로 러닝 지수를 알려주는 반응형 웹 서비스다. MVP 대상은 서울 송파구이고, 광주광역시 자치구 한 곳은 5주차 이후 추천 코스를 직접 뛰어 검증하는 용도로만 쓴다(화면에 공개하지 않음). 지역 범위는 코드에 고정하지 않고 설정값으로 둔다. 요구사항(FR-xx), 데이터 모델, API 초안, 핵심 로직은 모두 [docs/기획서.md](docs/기획서.md)에 있다. 사용자와는 한국어로 대화한다.

## 작업 규칙

- 기획서의 P0 기능만 구현한다. P1은 사용자가 요청할 때만 만든다.
- 새 라이브러리 설치, DB 스키마 변경, 데이터 삭제 전에는 반드시 먼저 묻는다.
- 외부 API와 LLM은 테스트에서 mock으로 대체한다. 실제 LLM API를 호출하는 테스트는 만들지 않는다.
- 외부 API를 반복문에서 호출하지 않는다. 개발 중에는 응답을 파일로 저장해 재사용한다. 크롤링은 하지 않는다.
- 코드를 작성한 뒤 핵심 로직을 짧게 설명한다.
- 커밋은 사용자가 요청할 때만 한다. 커밋 메시지는 `docs:`, `feat:`, `fix:` 같은 접두어와 한국어 설명을 쓴다.
- 기능 개발 순서: `docs/specs/_template.md`를 복사해 명세를 먼저 쓰고(SDD), 명세의 완료 조건을 테스트로 먼저 옮긴다(TDD). 단, 1주차 순환 코스 시제품 같은 실험 코드는 예외다.

## 명령어

백엔드는 **반드시 Docker 컨테이너 안에서** 실행한다. 이 PC는 Windows 스마트 앱 컨트롤이 켜져 있어 pip로 받은 네이티브 DLL(`pydantic_core` 등)이 차단된다. `backend/.venv`는 에디터 자동완성용일 뿐 실행되지 않는다.

```bash
docker compose up -d --build          # 백엔드 + PostgreSQL(PostGIS, pgRouting) + Redis
docker compose logs -f backend        # 백엔드 로그
docker compose exec backend pytest                                   # 전체 테스트
docker compose exec backend pytest tests/test_health.py::test_health_all_ok   # 테스트 하나
docker compose exec backend ruff check .
docker compose exec backend ruff format .
docker compose exec backend alembic upgrade head                     # DB 구조 변경 적용

cd frontend
npm run dev      # http://localhost:5173
npm run build
npm run lint     # oxlint
npm test         # 화면 테스트 (Vitest)
npx vitest run src/pages/LoginPage.test.jsx   # 파일 하나
```

- 백엔드 코드는 볼륨(`./backend:/app`)으로 연결돼 있고 `uvicorn --reload`가 polling으로 변경을 감지한다. 코드 수정은 재빌드가 필요 없다.
- 백엔드 패키지 추가: `backend/requirements.in`에 이름을 적고 `requirements.txt`에 `==` 버전으로 고정한 뒤 `docker compose up -d --build`. 개발 도구는 `requirements-dev.txt`.
- 데이터 스크립트는 `./data:/data`로 연결돼 있고 `docker compose exec backend python /data/build_graph.py songpa`처럼 컨테이너에서 실행한다. Git Bash에서는 `/data`가 Windows 경로로 바뀌므로 앞에 `MSYS_NO_PATHCONV=1`을 붙인다. 지역 범위는 `data/regions.json`에 있다.
- 이 셸에서 `docker`를 못 찾으면 PATH가 갱신되지 않은 것이다(Docker Desktop 설치 직후).
- 컨테이너 포트는 모두 `127.0.0.1`에만 열려 있다. **호스트에서 Docker PostgreSQL은 5433 포트**다. 5432는 이 PC에 따로 설치된 Windows PostgreSQL 16 서비스이므로 데이터 적재 스크립트나 DB 도구를 5432에 연결하지 않는다.

## 구조와 설정

- **환경 변수는 저장소 루트의 `.env` 하나**를 docker compose, 백엔드, 프론트엔드가 함께 쓴다. 새 변수는 `.env.example`에도 추가한다.
  - 백엔드: `backend/app/core/config.py`의 pydantic-settings `Settings`가 읽는다. 컨테이너 안에서는 `docker-compose.yml`의 `environment`가 `DATABASE_URL`, `REDIS_URL`을 서비스 이름(`postgres`, `redis`) 기준으로 덮어쓴다. `.env`의 `localhost` 값은 호스트에서 직접 접속할 때용이다.
  - 프론트엔드: `vite.config.js`의 `envDir: '..'`로 루트 `.env`를 읽고, `VITE_`로 시작하는 변수만 브라우저에 노출된다(`VITE_KAKAO_JS_KEY`). 카카오 REST 키 같은 비밀 키는 `VITE_`를 붙이지 않고 백엔드에서만 쓴다.
- **DB 연결**: `backend/app/db/connections.py`의 `Connections`가 PostgreSQL(SQLAlchemy async + asyncpg), Redis(redis.asyncio) 연결을 하나씩 만들고, `main.py`의 lifespan이 `app.state.connections`에 넣는다. 핸들러는 `request.app.state.connections`로 꺼내 쓴다.
- **DB 구조 변경**: 앱 테이블은 `backend/migrations/versions/`에 Alembic 변경 파일을 SQL로 추가한다(이미 적용한 파일은 고치지 않는다). 자동 생성(`--autogenerate`)은 쓰지 않는다. 길과 공원 테이블만 `data/road_graph.sql`이 따로 만든다. 설명은 `docs/specs/db-schema.md`.
- **테스트 패턴**: `tests/test_health.py`처럼 `app.state.connections`를 같은 메서드를 가진 가짜 객체로 바꿔서 실제 DB 없이 테스트한다. 회원처럼 DB 제약에 기대는 기능과 DB 구조는 `tests/conftest.py`의 `temp_db`(모듈마다 임시 DB를 만들고 지움)와 `members`로 확인한다. 길 탐색은 `road_db`와 `tests/road_map.py`로 작은 길 그래프를 그려 실제 pgRouting으로 확인한다.
- **공통 부품**: 오류는 `ApiError`(`app/core/errors.py`), 로그인이 필요한 API는 `CurrentUser`(`app/api/deps.py`), 요청 횟수 제한은 `seconds_to_wait`(`app/core/rate_limit.py`)를 쓴다.
- **서비스 지역**: 이름, 처음 출발지, 경계는 `backend/app/data/regions/{지역}.json`에 있고 `data/build_region.py`가 만든다. `SERVICE_REGION`으로 고르며, 코드에서는 `services/region.py`의 `service_region()`을 쓰고 지역 이름을 적지 않는다.
- **코스 생성**: `POST /courses/generate`는 `services/course_search.py`(pgRouting으로 후보 만들기) → `services/courses.py`(조건 적용, 3개 고르기, 제안) → `db/courses.py`(저장, 기록) 순서다. 점수·겹침·고도·문구 계산은 DB 없이 `services/course_math.py`에 있다. 탐색 쿼리는 연결을 4개까지만 쓰도록 `connections.routing`(`LimitedDb`)으로만 보낸다. 탐색을 고치면 `data/measure_courses.py`로 전후를 비교하고 지도에서도 확인한다. 규칙은 `docs/specs/courses.md`.
- **지도 화면**: `pages/MapPage.jsx`가 출발지를 들고, `MapView`(카카오맵), `SearchDialog`(검색), `IndexCard`(러닝 지수), `CoursePicker`(거리와 조건), `CourseCards`와 `CoursePanel`(결과, 찾는 중, 실패, 없음)은 받아서 그리기만 한다. 찾은 코스는 상태가 아니라 방문 기록(`location.state.courses`, `lib/courseHistory.js`)에 둬서 뒤로 가기와 새로고침이 그대로 된다. 카카오맵의 `relayout()`은 부르는 즉시 `idle`을 알리므로 가운데를 먼저 꺼내 둔다. 규칙은 `docs/specs/course-screen.md`. 지도가 필요한 테스트는 `helpers.jsx`의 `fakeKakao`를 쓴다.
- **코스 상세와 즐겨찾기**: `pages/DetailPage.jsx`(`/courses/:id`)는 추천 결과에서 받은 순위·이유·출발지를 방문 기록으로만 받고(`lib/courseDetail.js`), 없으면 빼고 그린다. 저장과 로그인 왕복은 `pages/SaveCourse.jsx`, 목록은 `pages/Favorites.jsx`가 맡는다. 창은 `components/Dialog.jsx`를 쓰고, 지도 선과 표시는 `lib/mapDrawing.js`로 그린다. `ResizeObserver`처럼 ref를 읽는 신호는 `useLayoutEffect`에서 연결하고 끊는다(`useEffect`의 정리는 ref가 빈 뒤에 온다). 규칙은 `docs/specs/course-detail.md`.
- **저장된 장소**: 주소 찾기와 좌표는 `services/addresses.py`(도로명주소 API)만 맡고, 검색어는 `safe_query`로 거른 뒤 보낸다(SQL 단어가 있으면 IP가 막힐 수 있다). 좌표는 화면이 보내지 않고 서버가 받아 `db/saved_places.py`에서 PostGIS로 바꾼다. 화면은 `pages/SavedPlaces.jsx`(목록), `PlaceDialog.jsx`(추가와 수정), `components/PlaceShortcuts.jsx`(출발지 검색 창의 바로가기)다. 고른 출발지에 집 위치가 들어갈 수 있어 로그아웃하면 지운다. 규칙은 `docs/specs/saved-places.md`.
- **AI**: AI는 `services/llm.py`의 `LlmClient`만 부르고, 실패를 예외가 아니라 `Answer.error`로 돌려준다. 문장 규칙은 `services/sentence.py`, 추천 이유의 근거와 검사는 `services/reasons.py`에 있고 AI와 DB 없이 테스트한다. 화면은 `components/SentenceBox.jsx`(문장 칸)이고, 추천 이유는 방문 기록의 `reasons`에 코스 목록과 따로 둔다(목록이 바뀌면 지도가 다시 맞춰진다). `.env`에 키가 있으면 코스를 찾을 때마다 실제 AI가 불리므로, 화면을 확인할 때는 `/ai/` 요청을 가짜로 바꾼다. `data/compare_llm.py --call`은 돈이 들어 승인을 받고 실행한다. 규칙은 `docs/specs/ai.md`.
- **화면 구조**: 주소는 `frontend/src/routes.jsx`, API 호출은 `lib/api.js`의 `request`만 쓴다. 로그인 상태는 `lib/session.js`가 맡고, 로그인·로그아웃·만료·탈퇴 때 어디로 보낼지는 `components/guards.jsx`만 정한다(각 화면은 직접 이동하지 않는다). 입력 화면은 `useForm`과 `components/fields.jsx`, 색은 `index.css`의 변수를 쓴다. 화면 테스트는 `src/test/helpers.jsx`의 `fakeApi`와 `renderApp`으로 쓴다.
- **브라우저는 FastAPI만 호출**한다. 외부 API(기상청, 에어코리아, 카카오 로컬, 도로명주소, Claude) 호출과 DB 접근은 모두 백엔드가 맡는다. 카카오맵 JS SDK만 예외로 브라우저에서 불러온다(`frontend/src/lib/kakaoMap.js`).

## 데이터 저장 위치 (기획서 기준)

- PostgreSQL(+PostGIS): 회원, 코스, 공원, 화장실, 저장된 장소, LLM 호출 로그(JSONB 컬럼, 별도 로그 DB 없음)
- PostgreSQL(+pgRouting): OSM 보행로 그래프와 지점별 고도. 순환 코스 탐색용. 길 비용(공원 가중치, 이미 지난 길 감점)은 저장하지 않고 탐색할 때 SQL로 계산한다. Neo4j는 2026-12-28에 뺐고 MVP 이후 AI 검색용으로만 재검토한다.
- 확장(`postgis`, `pgrouting`)은 `docker/postgres/init.sql`이 볼륨을 처음 만들 때만 켠다. 확장을 추가하면 기존 볼륨에는 직접 실행한다.
- Redis: MVP에서는 기상청·에어코리아·기상특보 응답 캐시와 요청 횟수 제한만 둔다. 다른 캐시는 성능을 측정한 뒤 추가한다.
- **카카오 로컬 API 결과(장소 이름, 주소, 좌표)는 DB나 Redis에 저장하지 않는다**(카카오 정책). 저장된 장소(집, 회사)는 행정안전부 도로명주소 API로 주소와 좌표를 구한다.
- 공공데이터포털 API(기상청, 에어코리아, 두루누비)는 `DATA_GO_KR_SERVICE_KEY` 하나를 함께 쓴다.
- OSM, DEM 같은 원본 데이터는 `data/raw/`에 두고 Git에 올리지 않는다. 다운로드 스크립트만 올린다.

## 핵심 로직 원칙 (자세한 식과 예시는 기획서 "핵심 로직")

- **LLM은 코스를 만들지 않는다.** 자연어를 검색 조건(Pydantic 스키마로 고정한 JSON)으로 바꾸고, DB에서 찾은 결과를 설명하는 일만 한다. 설명 속 숫자는 원본 데이터와 대조하고, LLM 호출이 실패하면 일반 필터 검색으로 대신 처리한다. 기본 모델은 `LLM_MODEL`(claude-haiku-5-5), LangChain으로 호출한다.
- **러닝 지수**: 위험 조건(강수 중, 미세먼지 매우 나쁨, 폭염·한파 특보)을 먼저 검사하고, 해당하면 점수를 내지 않고 "실내 운동 권장"을 반환한다. 대기질은 PM10과 PM2.5 중 나쁜 등급을 쓴다. 기획서의 40.5점 예시는 단위 테스트로 고정한다.
- **순환 코스**: 코스는 강변이나 1만㎡ 이상 공원 **안에서만** 돈다(도심 길을 섞지 않는다). 출발지에서 입구까지 가는 길은 코스 거리에 넣지 않고 따로 보여준다. 입구마다 왕복·순환·여러 바퀴 후보를 만들고, 목표 거리 ±10%, 입구 복귀, 강변·공원 비율 90% 이상 같은 필수 조건을 통과한 후보만 점수를 매겨 최대 3개를 추천한다.
