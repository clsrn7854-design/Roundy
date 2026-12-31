# API 명세

> 관련 요구사항: FR-A ~ FR-F의 P0 (docs/기획서.md). DB는 [db-schema.md](db-schema.md).
> 2026-12-28 초안. 화면과 백엔드가 주고받는 모양을 정한다. 계산 방법과 테스트 목록은 기능을 만들기 전에 기능별 명세에 쓴다.

## 공통 규칙

- 주소는 `http://localhost:8000`(개발). 요청과 응답은 JSON이고 이름은 `snake_case`를 쓴다.
- **시각**은 시간대를 붙인 ISO 8601로 보낸다. 예: `2026-12-28T14:00:00+09:00`
- **좌표**: 점 하나는 `{"lat": 37.5096, "lng": 127.1028}`, 경로와 경계는 GeoJSON(`[경도, 위도]`)이다.
- **단위**는 이름에 붙인다. `_m` 미터, `_km` 킬로미터, `_ms` 초속 미터, `_c` 섭씨, `_ratio` 0~1.
- **인증**: "필요"인 API는 `Authorization: Bearer <토큰>`을 보낸다. 없거나 만료되면 401이다.
- **값이 없으면** 항목을 빼지 않고 `null`로 보낸다.
- **위치와 주소는 URL에 넣지 않는다.** 접속 기록에 집 주소가 남을 수 있어 검색도 POST 본문으로 보낸다. 컨디션 조회만 소수 둘째 자리(약 1km)로 줄인 좌표를 URL로 받는다.

**오류 응답**

```json
{"detail": {"code": "OUT_OF_SERVICE_AREA", "message": "지금은 송파구에서 출발하는 코스만 찾을 수 있어요."}}
```

화면은 `code`로 상황을 구분하고 `message`를 그대로 보여준다. 422만 FastAPI 기본 형식(`detail`이 목록)을 쓰되, 비밀번호가 되돌아가지 않게 입력값(`input`)은 뺀다.

| 상태 | code | 언제 |
|---|---|---|
| 400 | `OUT_OF_SERVICE_AREA` | 출발지나 저장할 장소가 서비스 지역 밖 |
| 400 | `ADDRESS_NOT_LOCATED` | 저장할 주소의 좌표가 없음 |
| 401 | `LOGIN_FAILED` | 이메일이나 비밀번호가 틀림. 어느 쪽인지 알려주지 않음 |
| 401 | `TOKEN_INVALID` | 토큰이 없거나 만료됨 |
| 403 | `PASSWORD_MISMATCH` | 탈퇴할 때 비밀번호가 틀림 |
| 404 | `NOT_FOUND` | 없거나 내 것이 아님. 삭제된 코스 포함 |
| 409 | `EMAIL_TAKEN` | 이미 가입한 이메일 |
| 409 | `PLACE_LABEL_TAKEN`, `PLACE_LIMIT` | 같은 이름의 장소가 있음, 이미 5곳 |
| 409 | `ALREADY_FAVORITE` | 이미 즐겨찾기한 코스 |
| 422 | (FastAPI 기본) | 입력 형식이나 범위 오류 |
| 429 | `TOO_MANY_REQUESTS` | 요청 횟수 초과. `Retry-After` 헤더를 함께 보냄 |
| 500 | `INTERNAL_ERROR` | 데이터베이스 오류 |
| 503 | `EXTERNAL_UNAVAILABLE` | 장소·주소 검색 서비스를 쓸 수 없음 |
| 503 | `COURSES_UNAVAILABLE` | 10초 안에 코스를 만들지 못함 |

**요청 횟수 제한 (초안, IP마다 1분)**: 코스 생성 10회, 문장으로 찾기 10회, 추천 이유 10회, 가입·로그인·탈퇴 합쳐서 10회, 장소·주소 검색 60회.

## 목록

| Method | Endpoint | 기능 | 인증 | 요구사항 |
|---|---|---|---|---|
| POST | /auth/signup | 회원가입 | 불필요 | FR-A1 |
| POST | /auth/login | 로그인 | 불필요 | FR-A1 |
| GET | /users/me | 내 정보와 선호 조건 | 필요 | FR-A3 |
| PATCH | /users/me/preferences | 선호 조건 수정 | 필요 | FR-A3 |
| POST | /users/me/withdraw | 회원 탈퇴 | 필요 | FR-A5 |
| GET | /users/me/places | 저장된 장소 목록 | 필요 | FR-C8 |
| POST | /users/me/places | 장소 저장 | 필요 | FR-C8 |
| PATCH | /users/me/places/{id} | 장소 이름이나 주소 수정 | 필요 | FR-C8 |
| DELETE | /users/me/places/{id} | 장소 삭제 | 필요 | FR-C8 |
| POST | /places/search | 출발지 검색 (카카오) | 불필요 | FR-C1 |
| POST | /addresses/search | 저장할 주소 검색 (도로명주소) | 필요 | FR-C8 |
| GET | /conditions | 날씨, 대기질, 러닝 지수 | 불필요 | FR-B1, B2, B3, B5, B6 |
| POST | /ai/parse | 자연어를 조건으로 변환 | 불필요 | FR-D1, D2, D4 |
| POST | /ai/explain | 추천 이유 생성 | 불필요 | FR-D3, D4 |
| POST | /courses/generate | 코스 생성과 추천 | 불필요 | FR-C2, C3, C4, C5, C7, C10, C11 |
| GET | /courses/{id} | 코스 상세 | 불필요 | FR-E1, E2, E4 |
| GET | /favorites | 즐겨찾기 목록 | 필요 | FR-F2 |
| POST | /favorites | 즐겨찾기 등록 | 필요 | FR-F1 |
| DELETE | /favorites/{id} | 즐겨찾기 삭제 | 필요 | FR-F3 |

## 회원

### POST /auth/signup

```json
{"email": "runner@example.com", "password": "8자 이상 64자 이하", "nickname": "러너"}
```

이메일은 소문자로 바꿔 저장한다. 닉네임은 1~20자. 가입하면 바로 로그인된다. 응답 201:

```json
{"access_token": "...", "token_type": "bearer", "expires_in": 3600}
```

### POST /auth/login

`email`, `password`를 보내고 가입과 같은 모양을 200으로 받는다. 로그아웃은 화면에서 토큰을 지운다.

### GET /users/me

```json
{
  "id": 1,
  "email": "runner@example.com",
  "nickname": "러너",
  "preferences": {"distance_km": 5, "flat": true, "pace_sec_per_km": 390}
}
```

### PATCH /users/me/preferences

바꿀 항목만 보낸다. `distance_km`는 2~10 또는 `null`, `pace_sec_per_km`는 180~900. 응답은 바뀐 `preferences` 전체다.

```json
{"distance_km": 3}
```

### POST /users/me/withdraw

비밀번호를 한 번 더 확인하고 계정, 저장된 장소, 즐겨찾기를 지운다. 되돌릴 수 없다. 응답은 본문 없이 204다.

```json
{"password": "..."}
```

## 서비스 지역

### GET /region

로그인 없이 부른다. 화면은 `boundary`(GeoJSON, 좌표는 `[경도, 위도]`)로 출발지가 안인지 판단한다.

```json
{
  "name": "송파구",
  "start": {"name": "석촌호수", "location": {"lat": 37.5096, "lng": 127.1028}},
  "boundary": {"type": "MultiPolygon", "coordinates": []}
}
```

## 장소

### POST /places/search

카카오에서 찾는다. 결과는 화면에 보여주고 출발지로 쓰는 데만 쓰고 저장하지 않는다.

```json
{"query": "석촌호수"}
```

`query`는 앞뒤 빈칸을 빼고 1~50자. 서비스 지역 안의 결과만 최대 10개를 보내고, 주소로 찾은 결과는 `name`이 주소이고 `address`가 `null`이다. 없으면 `items`가 빈 목록이다. 로그인 없이 부르고 IP마다 1분에 60번까지다. 카카오를 쓸 수 없으면 503 `EXTERNAL_UNAVAILABLE`이다.

```json
{"items": [{"name": "석촌호수", "address": "서울 송파구 잠실동", "location": {"lat": 37.5096, "lng": 127.1028}}]}
```

### POST /addresses/search

도로명주소 API에서 서비스 지역 안의 주소를 최대 10개 찾는다. 더 있으면 `has_more`가 `true`다. `code`는 화면이 해석하지 않고 저장할 때 그대로 돌려보낸다. 거르기와 오류 처리는 [saved-places.md](saved-places.md)에 있다.

```json
{"query": "올림픽로 300"}
```

```json
{
  "items": [
    {
      "address": "서울특별시 송파구 올림픽로 300 (신천동)",
      "code": {"adm_cd": "0000000000", "rn_mgt_sn": "000000000000", "udrt_yn": "0", "buld_mnnm": 300, "buld_slno": 0}
    }
  ],
  "has_more": false
}
```

### POST /users/me/places

```json
{
  "label": "회사",
  "address": "서울특별시 송파구 올림픽로 300 (신천동)",
  "code": {"adm_cd": "0000000000", "rn_mgt_sn": "000000000000", "udrt_yn": "0", "buld_mnnm": 300, "buld_slno": 0}
}
```

- `label`은 1~20자. 좌표는 화면이 보내지 않고 **서버가 `code`로 조회**한다. 카카오 좌표가 저장되는 것을 막는다.
- 서비스 지역 안의 주소만 저장한다. 밖이면 400 `OUT_OF_SERVICE_AREA`, 좌표가 없는 주소면 400 `ADDRESS_NOT_LOCATED`다.

응답 201. 수정(PATCH)은 `label`만, 또는 `address`와 `code`를 함께 보내고 200으로 같은 모양을 받는다.

```json
{"id": 3, "label": "회사", "address": "서울특별시 송파구 올림픽로 300 (신천동)", "location": {"lat": 37.5131, "lng": 127.1025}}
```

### GET /users/me/places, DELETE /users/me/places/{id}

목록은 `{"items": [...]}`에 위 모양을 저장한 순서로 담는다. 삭제는 본문 없이 204다.

## 러닝 컨디션

### GET /conditions?lat=37.51&lng=127.10

날씨는 격자로, 대기질은 가장 가까운 측정소로 찾는다. 더 자세한 좌표가 와도 서버가 소수 둘째 자리로 줄인다.

```json
{
  "index": {"status": "scored", "score": 40.5, "grade": "caution", "reasons": [], "low_factors": ["temperature", "air"]},
  "weather": {
    "temperature_c": 30,
    "precipitation": "none",
    "precipitation_mm": 0,
    "precipitation_probability": 20,
    "humidity": 55,
    "wind_speed_ms": 2,
    "observed_at": "2026-12-28T14:00:00+09:00",
    "stale": false
  },
  "air": {
    "station": "송파구",
    "pm10": 60,
    "pm10_grade": "normal",
    "pm25": 50,
    "pm25_grade": "bad",
    "observed_at": "2026-12-28T14:00:00+09:00",
    "stale": false
  },
  "alerts": [],
  "missing": []
}
```

| 항목 | 값 |
|---|---|
| `index.status` | `scored` 점수 있음, `indoor` 실내 운동 권장, `unavailable` 비나 눈이 오는지 모르거나 기온과 대기질이 모두 없음. 뒤의 둘은 `score`와 `grade`가 `null` |
| `index.grade` | `good` 좋음(80점 이상), `normal` 보통(60 이상 80 미만), `caution` 주의(40 이상 60 미만), `poor` 나쁨(40 미만) |
| `index.reasons` | `indoor`일 때 이유. `rain`, `snow`, `air_very_bad`, `heat_alert`, `cold_alert` |
| `index.low_factors` | `scored`일 때 점수를 낮춘 항목(항목 점수가 60점보다 낮은 것). 많이 깎은 순서로 `temperature`, `air`, `rain`, `wind` |
| `precipitation` | `none`, `rain`, `snow`, `rain_snow` |
| `pm10_grade`, `pm25_grade` | `good`, `normal`, `bad`, `very_bad` |
| `alerts` | 예: `{"type": "cold", "level": "주의보", "issued_at": "..."}`. 폭염과 한파만 담음 |
| `stale` | 기준 시각이 3시간 넘게 지났으면 `true` |
| `missing` | 가져오지 못한 것. `weather`, `forecast`, `air`, `alerts` |

서비스 지역에서 먼 좌표(경계를 감싸는 네모에서 0.01도 넘게 밖)는 400 `OUT_OF_SERVICE_AREA`다. 외부 API가 모두 실패해도 200을 보낸다. 가져오지 못한 묶음은 `null`이고 `missing`에 이름이 들어간다. 특보를 확인하지 못했으면 화면에 "특보를 확인하지 못했어요"를 표시한다.

## 코스

### POST /courses/generate

```json
{"start": {"lat": 37.5096, "lng": 127.1028}, "distance_km": 5, "flat": false, "toilet": true}
```

`distance_km`는 2~10이고 소수 첫째 자리까지 받는다. `flat`과 `toilet`은 없으면 `false`다. 최대 3개를 점수순으로 보낸다. 규칙은 [courses.md](courses.md)에 있다.

```json
{
  "courses": [
    {
      "id": "7b0c1f0e-4d2a-4c55-9a53-0d1f3f1f6c11",
      "place": "석촌호수",
      "kind": "loop",
      "laps": 2,
      "direction": null,
      "distance_m": 4890,
      "elevation_gain_m": 4,
      "unverified_ratio": 0,
      "toilet_count": 1,
      "toilets": [{"lat": 37.5101, "lng": 127.1041}],
      "access_m": 10,
      "score": 91.2,
      "reason": "석촌호수에서 두 바퀴 도는 4.9km 코스예요. 오르막이 거의 없어요.",
      "path": {"type": "LineString", "coordinates": [[127.1028, 37.5096], [127.1041, 37.5101]]}
    }
  ],
  "suggestion": null
}
```

- `path`는 **한 바퀴만** 담고 첫 점과 끝점이 입구다. `distance_m`와 `elevation_gain_m`은 모든 바퀴를 합친 값이다.
- `direction`은 왕복 코스가 입구에서 어느 쪽으로 가는지이고(`n`, `ne`, `e`, `se`, `s`, `sw`, `w`, `nw`), 왕복이 아니면 `null`이다. 화면은 "성내천 왕복 · 북쪽"처럼 이름 뒤에 붙인다.
- `toilets`는 지도 마커로 쓸 좌표이고 개수는 `toilet_count`와 같다. 코스에서 직선 100m 안만 센다.
- `access_m`은 출발지에서 코스 입구까지 거리이고 `distance_m`에 넣지 않는다.
- `reason`은 AI 없이 만든 기본 문구다. 화면은 이것을 먼저 보여주고 `/ai/explain` 결과가 오면 바꾼다. 코스 생성이 AI를 기다리지 않는다.
- 고도가 빠진 지점은 지금 데이터에 없다(52,309곳 확인). 생기면 "추정" 표시용 항목을 추가한다.
- `unverified_ratio`가 0보다 크면 "보행로 확인 필요 13%"처럼 표시한다.
- `toilet_count`는 좌표를 아는 화장실만 센다. 0이면 "확인된 화장실 없음"으로 표시한다.

조건에 맞는 코스가 없어도 200이다. `suggestion`은 실제로 만들어 본 조건만 담고, 그것도 없으면 `null`이다. 화장실, 평지, 둘 다 순서로 빼 보고, 그래도 없을 때만 다른 거리를 제안한다.

```json
{
  "courses": [],
  "suggestion": {
    "message": "화장실 조건을 빼면 코스가 있어요.",
    "conditions": {"distance_km": 5, "flat": true, "toilet": false}
  }
}
```

10초 안에 만들지 못하면 503 `COURSES_UNAVAILABLE`이다.

### GET /courses/{id}

생성 응답에서 출발지마다 달라지는 `access_m`, `score`, `reason`을 빼고 지나는 공원을 더한다. 누구나 주소를 알면 볼 수 있다. 규칙은 [course-detail.md](course-detail.md)에 있다.

```json
{
  "id": "7b0c1f0e-4d2a-4c55-9a53-0d1f3f1f6c11",
  "place": "석촌호수",
  "kind": "loop",
  "laps": 2,
  "direction": null,
  "distance_m": 4890,
  "elevation_gain_m": 4,
  "unverified_ratio": 0,
  "toilet_count": 1,
  "toilets": [{"lat": 37.5101, "lng": 127.1041}],
  "path": {"type": "LineString", "coordinates": [[127.1028, 37.5096], [127.1041, 37.5101]]},
  "parks": [{"name": "송파나루공원", "boundary": {"type": "MultiPolygon", "coordinates": []}}]
}
```

- 화장실은 생성할 때와 같은 계산으로 볼 때마다 센다.
- `parks`는 코스가 50m 넘게 지나는 1만㎡ 이상 공원이고 많이 지나는 순서다. 이름이 없으면 `name`이 `null`이다.
- **예상 시간은 화면에서 계산한다**: `distance_m / 1000 × 페이스`. 로그인하지 않았으면 390초/km를 쓴다.
- 데이터 출처는 코스마다 같아서 응답에 넣지 않고 화면에 적는다.
- 없거나 지워졌거나(즐겨찾기 없이 7일) 다른 지역의 코스면 404 `NOT_FOUND`, 번호가 UUID 모양이 아니면 422다.

## AI

### POST /ai/parse

```json
{"text": "퇴근 후 5km 평지 화장실"}
```

`text`는 앞뒤 빈칸을 빼고 1~200자. 규칙은 [ai.md](ai.md)에 있다. 문장에 없는 조건은 `null`로 보내고, 화면은 이미 고른 값을 그대로 둔다.

```json
{"status": "ok", "conditions": {"distance_km": 5, "flat": true, "toilet": true}}
```

| status | 뜻 | 화면 |
|---|---|---|
| `ok` | 변환됨 | 거리와 조건 버튼을 바꾸고 고칠 수 있게 함 |
| `not_understood` | 조건을 찾지 못함. `conditions`는 `null` | 예시 문장을 보여줌 |
| `unavailable` | AI를 쓸 수 없음. `conditions`는 `null` | 직접 고르라고 알림 |

AI가 실패해도 200이다. 거리는 소수 첫째 자리로 반올림하고, 2~10을 벗어나면 값을 고치지 않고 `not_understood`로 보낸다. 장소와 시간대("석촌호수에서", "퇴근 후")는 MVP에서 쓰지 않는다.

### POST /ai/explain

```json
{"course_ids": ["7b0c1f0e-4d2a-4c55-9a53-0d1f3f1f6c11"], "conditions": {"distance_km": 5, "flat": true, "toilet": true}}
```

코스는 서로 다른 1~3개. AI는 한 번만 호출한다. 근거 숫자는 화면이 보낸 값이 아니라 DB에서 읽는다.

```json
{"items": [{"course_id": "7b0c1f0e-4d2a-4c55-9a53-0d1f3f1f6c11", "reason": "오르막이 거의 없고 가까운 화장실이 3곳 있어요."}]}
```

글이 데이터와 맞지 않거나 없는 코스는 `items`에서 뺀다. AI가 실패해도 200이고 `items`가 빈 목록이다. 화면은 기본 문구를 그대로 둔다.

## 즐겨찾기

### POST /favorites

```json
{"course_id": "7b0c1f0e-4d2a-4c55-9a53-0d1f3f1f6c11", "name": "아침 호수 두 바퀴"}
```

`name`은 앞뒤 빈칸을 빼고 1~30자이고 줄바꿈 같은 제어 문자는 422다. 응답 201:

```json
{
  "id": 12,
  "name": "아침 호수 두 바퀴",
  "created_at": "2026-12-28T20:10:00+09:00",
  "course": {
    "id": "7b0c1f0e-4d2a-4c55-9a53-0d1f3f1f6c11",
    "place": "석촌호수",
    "kind": "loop",
    "laps": 2,
    "direction": null,
    "distance_m": 4890,
    "elevation_gain_m": 4
  }
}
```

없는 코스는 404 `NOT_FOUND`, 이미 저장한 코스는 409 `ALREADY_FAVORITE`이다.

### GET /favorites, DELETE /favorites/{id}

목록은 `{"items": [...]}`에 위 모양을 최근 저장한 순서로 담는다. 삭제는 204이고, 없거나 다른 회원의 것이면 둘 다 404다. 러닝 지수는 코스마다 부르지 않고 화면 위에 `/conditions`를 한 번 불러 보여준다(FR-F2). 송파구 안에서는 날씨 차이가 작다고 본다.

## 추적표

P0 요구사항이 어느 API, 테이블, 테스트로 이어지는지 적는다. 테스트 파일은 기능을 만들 때 생긴다.

| 요구사항 | API | DB | 테스트 (예정) |
|---|---|---|---|
| FR-A1 | /auth/signup, /auth/login | users | test_auth, test_security, test_rate_limit |
| FR-A3 | /users/me, /users/me/preferences | users | test_users |
| FR-A5 | /users/me/withdraw | users, saved_places, favorites | test_users |
| FR-B1, B2, B3, B5, B6 | /conditions | Redis | test_conditions, test_running_index |
| FR-C1 | /places/search | 저장 안 함 | test_places |
| FR-C2, C3, C4, C5, C7, C10, C11 | /courses/generate | road_nodes, road_edges, parks, toilets, courses, generation_logs | test_courses_api, test_courses, test_course_search, test_course_math |
| FR-C8 | /users/me/places, /addresses/search | saved_places | test_saved_places |
| FR-D1, D2, D4 | /ai/parse | llm_logs | test_ai, test_sentence, test_llm |
| FR-D3 | /ai/explain | courses, parks, toilets, llm_logs | test_ai_explain, test_reasons, test_llm |
| FR-E1, E2, E4 | /courses/{id} | courses, parks, toilets | test_course_detail |
| FR-F1, F2, F3 | /favorites | favorites, courses | test_favorites |
| FR-G1, G2, G3, G4 | 없음 (적재 스크립트와 내부 모듈) | road_nodes, road_edges, parks, toilets | test_load_data |

## 열린 질문

- 지금은 없음
