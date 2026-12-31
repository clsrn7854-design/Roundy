# DB 구조 명세

> 관련 요구사항: FR-A1, A3, C3, C8, D1, D3, F1, F3, G4 (docs/기획서.md)
> 2026-12-28 승인. 정의는 `backend/migrations/versions/`, 길과 공원 테이블은 `data/road_graph.sql`에 있다.

## 목적

회원, 저장된 장소, 코스, 즐겨찾기, 화장실과 두 가지 기록을 저장한다. 집 위치처럼 민감한 정보는 필요한 곳에만 두고, 길 데이터를 다시 넣어도 저장된 코스가 깨지지 않게 한다.

## 구조

```mermaid
erDiagram
    users ||--o{ saved_places : "저장"
    users ||--o{ favorites : "즐겨찾기"
    courses ||--o{ favorites : "담김"
    users {
        bigint id PK
        text email UK "소문자로만 저장"
        text password_hash
        text nickname
        real pref_distance_km "없으면 NULL"
        boolean pref_flat "평지 선호"
        int pace_sec_per_km "기본 390"
        timestamptz created_at
    }
    saved_places {
        bigint id PK
        bigint user_id FK
        text label "집, 회사. 회원마다 겹치지 않음"
        text address
        geometry location "도로명주소 API 좌표"
        timestamptz created_at
    }
    courses {
        uuid id PK
        text region
        text route_hash UK "같은 길 판별"
        text place "한강, 석촌호수"
        text kind "out_and_back, loop"
        smallint laps "1-4"
        real distance_m
        real elevation_gain_m
        real unverified_ratio "보행 표시가 없는 자전거도로 비율"
        geometry geometry "첫 점이 입구"
        timestamptz created_at
        timestamptz last_recommended_at
    }
    favorites {
        bigint id PK
        bigint user_id FK
        uuid course_id FK
        text name
        timestamptz created_at
    }
    toilets {
        bigint id PK
        text region
        text source "osm, public"
        text source_id
        text name
        text address
        text open_type
        text open_hours
        text place "묶어서 보여줄 장소"
        geometry location "공공데이터는 NULL"
        date base_date
    }
    generation_logs {
        bigint id PK
        text region
        real distance_km
        boolean flat
        boolean toilet
        smallint result_count "0-3"
        int duration_ms
        timestamptz created_at
    }
    llm_logs {
        bigint id PK
        text kind "parse, explain"
        text model
        text request_masked
        jsonb parsed_conditions
        jsonb response
        boolean success
        text error_code
        int input_tokens
        int output_tokens
        int latency_ms
        timestamptz created_at
    }
```

## 처리 규칙

- **저장된 장소는 최대 5곳**: DB 제약이 아니라 백엔드에서 검사한다. 동시에 두 번 등록해도 넘지 않도록 `users` 행을 잠그고(`SELECT ... FOR UPDATE`) 개수를 센다.
- **같은 길 판별(`route_hash`)**: 지나는 길 지점(OSM 점 번호) 순서와 바퀴 수를 SHA-256으로 바꾼 값. 반대 방향으로 돌아도 같은 값이 나오게 두 방향 중 작은 쪽을 쓴다. 이미 있으면 새로 만들지 않고 `last_recommended_at`만 바꾼다.
- **코스에 저장하지 않는 것**: 사용자가 정한 출발지, 입구까지 거리, 점수, 추천 이유. 출발지마다 달라지는 값이라 생성 응답에만 넣는다. 카카오에서 받은 이름·주소·좌표는 어느 테이블에도 넣지 않는다.
- **주변 공원과 화장실**: 연결 테이블 없이 코스를 볼 때 계산한다. 길 데이터를 다시 넣으면 공원 번호가 새로 매겨지기 때문이다. 개발 PC에서 공원 최대 1.5ms, 화장실 193곳 최대 19.5ms가 걸렸다(2026-12-28).
- **화장실**: OSM은 지도 마커와 점수에, 공공데이터는 `place`로 묶어 "공공 화장실 13곳, 상시 개방" 안내에 쓴다. 두 출처를 같은 화장실로 합치지 않는다. OSM 193곳은 2026-12-31에 `data/load_toilets.py`로 넣었고 공공데이터는 아직 넣지 않았다.
- **길마다 장소 이름(`road_edges.place`)**: 데이터를 넣을 때 정한다. 강변 길은 100m 안에서 가장 가까운 강·호수, 공원 길은 가장 넓은 공원의 이름이고, 이름이 없으면 비워 둔다. 자세한 규칙은 [courses.md](courses.md)에 있다.
- **생성 기록**: 형식이 올바른 요청만 남긴다. 성공률은 `result_count >= 1`인 비율이다. 회원 번호와 출발지는 남기지 않는다.

**삭제**

| 대상 | 규칙 |
|---|---|
| 코스 | 즐겨찾기가 없고 `last_recommended_at`이 7일 지나면 삭제 |
| 즐겨찾기한 코스 | DB가 삭제를 막음 |
| AI 기록 | 30일 지나면 삭제. 새 기록을 남길 때 함께 지운다(`db/llm_logs.py`) |
| 회원 | 저장된 장소와 즐겨찾기를 함께 삭제. 코스는 남지만 누가 만들었는지 기록이 없음 |

정리 작업을 실행하는 코드는 이 명세에 포함하지 않는다.

## 완료 조건

- [x] 빈 DB에 적용하면 테이블 7개가 생기고, 되돌리면 모두 사라진다
- [x] 이메일은 소문자만 받고 중복을 거절한다
- [x] 한 회원이 같은 이름의 장소나 같은 코스를 두 번 저장할 수 없다
- [x] 같은 길(`route_hash`)은 두 번 저장할 수 없다
- [x] 회원을 지우면 저장된 장소와 즐겨찾기가 지워지고 코스는 남는다
- [x] 즐겨찾기한 코스는 지울 수 없다
- [x] 화장실은 좌표나 주소 중 하나가 있어야 한다

## 검토한 방법

| 방법 | 장단점 |
|---|---|
| **Alembic + SQL (선택)** | 바뀐 순서가 남고 되돌리거나 배포 서버에 적용하기 쉽다. PostGIS 타입을 그대로 쓸 수 있다 |
| SQL 파일 직접 실행 | 설치할 것이 없지만 어디까지 적용했는지 알기 어렵다 |
| 코스-공원·화장실 연결 테이블 | 조회는 빠르지만 길 데이터를 다시 넣을 때 연결이 깨진다 |

## 열린 질문

- 다른 지역을 추가하면 OSM 점 번호가 겹치는 경계 지역의 처리 (지역 확장 전까지)
- 공공 화장실을 어떤 규칙으로 장소에 묶을지 (공공 화장실을 넣기 전까지)
