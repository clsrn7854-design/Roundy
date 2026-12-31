"""에어코리아 측정소 목록에서 "도시대기" 측정소만 골라 백엔드가 읽을 파일로 만든다.

실행: docker compose exec backend python /data/build_air_stations.py 서울 경기
- 시도마다 한 번만 받아 data/raw/에 저장하고, 다음부터는 저장한 파일을 쓴다. 새로 받으려면 파일을 지운다.
- 응답이 15초 넘게 걸릴 때가 있다.
"""

import json
import os
import sys
from pathlib import Path

import httpx

RAW_DIR = Path(__file__).resolve().parent / "raw"
OUTPUT = Path("/app/app/data/air_stations.json")
URL = "https://apis.data.go.kr/B552584/MsrstnInfoInqireSvc/getMsrstnList"


def load(province: str) -> list[dict]:
    raw = RAW_DIR / f"air_stations_{province}.json"
    if not raw.exists():
        params = {
            "serviceKey": os.environ["DATA_GO_KR_SERVICE_KEY"],
            "returnType": "json",
            "numOfRows": 500,
            "addr": province,
        }
        response = httpx.get(URL, params=params, timeout=60)
        # raise_for_status는 오류 글에 서비스 키가 든 주소를 넣어서 쓰지 않는다.
        if response.status_code != 200:
            sys.exit(f"{province}: 상태 코드 {response.status_code}")
        raw.write_text(response.text, encoding="utf-8")
    payload = json.loads(raw.read_text(encoding="utf-8"))
    return payload.get("response", payload)["body"]["items"]


def main(provinces: list[str]) -> None:
    stations = [
        {"name": s["stationName"], "lat": float(s["dmX"]), "lng": float(s["dmY"])}
        for province in provinces
        for s in load(province)
        # 주소 검색이라 "울산 ... 경기장"처럼 다른 지역이 섞여 온다.
        if s["mangName"] == "도시대기" and s["addr"].startswith(province)
    ]
    stations.sort(key=lambda s: s["name"])
    lines = ",\n".join("  " + json.dumps(s, ensure_ascii=False) for s in stations)
    OUTPUT.write_text(f"[\n{lines}\n]\n", encoding="utf-8")
    print(f"{len(stations)}곳 저장: {OUTPUT}")


if __name__ == "__main__":
    main(sys.argv[1:] or sys.exit("시도 이름을 적는다. 예: 서울 경기"))
