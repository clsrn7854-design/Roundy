"""지역 설정(regions.json)을 읽는다. 다른 지역은 regions.json에 항목만 추가하면 된다."""

import json
import math
from pathlib import Path

DATA_DIR = Path(__file__).resolve().parent
RAW_DIR = DATA_DIR / "raw"
PROCESSED_DIR = DATA_DIR / "processed"
METERS_PER_DEGREE_LAT = 111_320


def load_region(key: str) -> dict:
    regions = json.loads((DATA_DIR / "regions.json").read_text("utf-8"))
    if key not in regions:
        raise SystemExit(f"regions.json에 없는 지역: {key} (가능: {', '.join(regions)})")
    region = regions[key]
    # 구 경계에서 길이 끊기지 않도록 여유(margin_m)를 더한 범위 [서, 남, 동, 북]
    west, south, east, north = region["bbox"]
    dlat = region["margin_m"] / METERS_PER_DEGREE_LAT
    dlng = dlat / math.cos(math.radians((south + north) / 2))
    region["extract_bbox"] = [west - dlng, south - dlat, east + dlng, north + dlat]
    return region
