# Roundy

> 오늘 뛰기 좋은 우리 동네 한 바퀴

Roundy는 출발지와 원하는 거리만 정하면 **가까운 강변과 공원에서 뛰고 제자리로 돌아오는 러닝 코스**를 만들어 추천하는 반응형 웹 서비스입니다. 날씨와 대기질로 오늘 뛰기 좋은지도 함께 알려줍니다.
MVP는 **서울 송파구**를 대상으로 하고, 광주광역시 일부에서 추천 코스를 직접 뛰어 검증할 예정입니다.

> 현재 상태: 기획을 마치고 개발을 준비하고 있습니다. 실행 방법과 화면은 개발하면서 채웁니다.

## 왜 만들었나

| 문제 | Roundy의 해결 |
|---|---|
| 뛰기 전에 날씨, 미세먼지, 지도, 편의시설을 앱마다 따로 확인해야 함 | 러닝 지수, 순환 코스, 주변 화장실을 한 화면에 제공 |
| "5km, 평지, 출발한 곳으로 돌아오는 코스"처럼 조건에 맞는 코스를 찾기 어려움 | 출발지와 거리만 정하면 길 그래프로 순환 코스 생성 |
| 공식 코스는 장거리 여행길 위주라 동네 코스 정보가 부족함 | 공원과 강변 길을 우선하는 동네 코스 생성 |

MVP가 답해야 할 질문은 세 가지입니다.

1. 실제 길 데이터로 강변·공원에서 뛰고 제자리로 돌아오는 코스를 만들 수 있는가
2. 만든 코스가 원하는 거리와 조건(평지, 공원·강변, 화장실)을 만족하는가
3. 날씨와 대기질을 근거로 오늘 뛸지 판단할 수 있는가

## 주요 기능 (MVP)

- **오늘의 러닝 컨디션**: 날씨와 미세먼지를 0~100점 러닝 지수로 보여주고, 위험한 날에는 실내 운동을 권장
- **순환 코스 추천**: 출발지와 거리를 정하면 가까운 강변·공원 안에서 도는 코스를 최대 3개 생성. 평지와 화장실 조건 선택
- **자연어 검색**: "퇴근 후 5km 평지 화장실 있는 곳"을 검색 조건으로 변환하고, 실제 데이터로만 추천 이유를 설명
- **코스 상세와 저장**: 지도 경로, 거리, 오르막, 예상 시간, 데이터 출처, 즐겨찾기
- **자주 쓰는 출발지**: 집, 회사 같은 장소를 저장해 한 번에 선택

코스 검색과 추천은 로그인 없이 쓸 수 있고, 저장 기능만 로그인이 필요합니다.

## 기술 스택

| 구분 | 기술 | 역할 |
|---|---|---|
| 프론트엔드 | React | 반응형 화면, 카카오맵 JavaScript SDK |
| 백엔드 | FastAPI | API 서버, 외부 API 비동기 호출 |
| 메인 DB | PostgreSQL + PostGIS | 회원, 코스, 공원, 화장실, LLM 로그(JSONB) |
| 경로 탐색 | pgRouting (PostgreSQL 확장) | 보행로 그래프, 순환 코스 탐색 |
| 캐시 | Redis | 날씨, 대기질, 기상특보 응답 캐시 |
| AI | LangChain + Claude API | 자연어를 검색 조건으로 변환, 추천 이유 생성 |
| 인프라 | Docker, AWS EC2, GitHub Actions | 개발 환경, 배포, CI/CD |

일부 기술은 1주차 검증 결과에 따라 바뀔 수 있습니다.
- 순환 코스는 pgRouting으로 만들고, 송파구 출발지 40곳에서 재니 모두 1.1초 안에 만들어졌습니다.
- LLM은 Claude Haiku 5.5로 시작하고, 6주차에 OpenAI GPT-6 Luna와 비교해 확정합니다.

## 아키텍처

```
[React 웹] ──HTTPS·JSON──▶ [FastAPI 서버 · AWS EC2 (Docker)] ──▶ 외부 API
                                │                                  (기상청, 에어코리아,
                                │                                   카카오 로컬, Claude API)
                       ┌────────┴────────┐
                       ▼                 ▼
                  PostgreSQL           Redis
             (PostGIS, pgRouting)
```

브라우저는 FastAPI만 호출하고, 외부 API 호출과 DB 접근은 모두 FastAPI가 맡습니다.

## 폴더 구조 (예정)

```
Roundy/
├── frontend/   # React 앱
├── backend/    # FastAPI 서버
├── data/       # 데이터 수집·전처리·적재 스크립트 (원본 데이터 파일은 올리지 않음)
└── docs/       # 기획서와 설계 문서
```

## 시작하기

필요한 것: Docker Desktop, Node.js 24 이상, Python 3.11 이상 (데이터 내려받기용)

```bash
# 1. 환경 변수: 예시 파일을 복사하고 API 키와 비밀번호를 채운다 (.env는 Git에 올리지 않음)
cp .env.example .env

# 2. 백엔드와 DB: FastAPI, PostgreSQL(PostGIS + pgRouting), Redis를 함께 띄운다
docker compose up -d --build
# 회원, 코스 같은 앱 테이블을 만든다
docker compose exec backend alembic upgrade head

# 3. 원본 데이터: 길(OSM)과 고도(DEM)를 data/raw/에 내려받는다 (약 350MB)
python data/download_raw.py
# 송파구와 주변 3km의 걷는 길, 고도, 공원 경계를 뽑아 data/processed/에 저장한다
docker compose exec backend python /data/extract_region.py songpa
docker compose exec backend python /data/build_graph.py songpa
# DB에 넣는다 (테이블이 없으면 만들고, 같은 지역이면 새로 바꿔 넣는다)
docker compose exec backend python /data/load_graph.py songpa
# 화장실 위치(OSM)를 넣는다
docker compose exec backend python /data/load_toilets.py songpa
# 서비스 지역 경계 파일은 저장소에 있다. 지역을 바꿀 때만 다시 만든다
# docker compose exec backend python /data/build_region.py songpa

# 4. 프론트엔드
cd frontend
npm install
npm run dev
```

| 주소 | 내용 |
|---|---|
| http://localhost:5173 | 웹 화면 |
| http://localhost:8000/health | 백엔드와 DB 연결 상태 |
| http://localhost:8000/docs | API 문서 (Swagger) |
| localhost:5433 | PostgreSQL (DB 도구로 접속할 때) |

백엔드 테스트와 린트는 컨테이너 안에서 실행합니다.

```bash
docker compose exec backend pytest
docker compose exec backend ruff check .
# 송파구 출발지 40곳에서 코스 생성 성공률과 시간을 잰다 (선택)
docker compose exec backend python /data/measure_courses.py
```

- 백엔드 코드는 볼륨으로 연결돼 있어 저장하면 서버가 자동으로 다시 시작됩니다.
- 백엔드 패키지를 추가하면 `backend/requirements.in`에 적고 `requirements.txt`의 버전을 고정한 뒤 `docker compose up -d --build`로 이미지를 다시 만듭니다.
- 기능을 개발하기 전에 `docs/specs/_template.md`를 복사해 명세를 먼저 씁니다.

## 데이터 출처

| 데이터 | 출처 | 용도 |
|---|---|---|
| 보행로 네트워크 | [OpenStreetMap](https://www.openstreetmap.org/) | 순환 코스 생성용 길 그래프 |
| 고도 | Copernicus DEM (30m) | 오르막, 평지 판별 |
| 공원 | 공공데이터포털 전국도시공원정보표준데이터 | 공원 위치, 공원 길 판별 |
| 공중화장실 | OpenStreetMap(위치), 행정안전부 공중화장실정보 조회서비스(이름, 개방 시간) | 코스 주변 편의시설 |
| 날씨, 기상특보 | 기상청 단기예보·초단기실황·기상특보 API | 러닝 지수 |
| 대기질 | 한국환경공단 에어코리아 API | 러닝 지수 |
| 공식 코스 (확장) | 한국관광공사 두루누비 API | 장거리 공식 코스 |
| 장소 검색, 지도 | 카카오 로컬 API, 카카오맵 | 출발지 검색(결과 저장 안 함), 지도 표시 |
| 도로명주소 | 행정안전부 도로명주소 API | 저장된 장소(집, 회사)의 주소와 좌표 |

- 지도 데이터 © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL 라이선스
- 고도 데이터: produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved. Copernicus 프로그램을 맡은 기관은 Copernicus WorldDEM-30의 이용에 대해 어떤 책임도 지지 않습니다.
- 공공데이터의 이용허락범위(공공누리 유형)는 API를 신청할 때 확인해 이 표에 추가합니다.
- 합성 데이터는 사용하지 않습니다.

## 참고

- 러닝 지수는 의학적·공식 안전 기준이 아니라 서비스의 참고 지표입니다.
- 자세한 기획 내용은 `docs/기획서.md`에 있습니다.

## 개발 일정 (8주)

| 주차 | 목표 |
|---|---|
| 1주 | 데이터 검증, 순환 코스 시제품 |
| 2주 | 데이터 적재, ERD와 API 설계 |
| 3주 | 회원, 러닝 컨디션 |
| 4주 | 길 그래프 적재, 지도 화면 |
| 5주 | 순환 코스 생성 |
| 6주 | 추천 점수, AI 검색, Claude와 GPT 비교 |
| 7주 | 배포, CI/CD |
| 8주 | 성능 개선, 문서화, 시연 영상 |
