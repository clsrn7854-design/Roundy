"""원본 데이터(길, 고도)를 data/raw/에 내려받는다.

실행: python data/download_raw.py
- 표준 라이브러리만 쓰므로 가상환경 없이 실행할 수 있다.
- 이미 받은 파일은 건너뛴다. 새로 받으려면 파일을 지우고 다시 실행한다.
- 받은 날짜와 원본 기준 시각은 data/raw/manifest.json에 남긴다.
"""

import hashlib
import json
import sys
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime
from pathlib import Path

RAW_DIR = Path(__file__).resolve().parent / "raw"
MANIFEST = RAW_DIR / "manifest.json"
CHUNK = 1024 * 1024
TIMEOUT_SEC = 60

GEOFABRIK = "https://download.geofabrik.de/asia/south-korea-latest.osm.pbf"
DEM_TILE = "Copernicus_DSM_COG_10_N37_00_E127_00_DEM"

SOURCES = [
    # 한국 전체 길 데이터. 송파구 범위는 적재할 때 잘라낸다.
    {"file": "south-korea-latest.osm.pbf", "url": GEOFABRIK, "md5_url": f"{GEOFABRIK}.md5"},
    # 송파구가 들어 있는 북위 37~38도, 동경 127~128도 고도 타일
    {
        "file": f"{DEM_TILE}.tif",
        "url": f"https://copernicus-dem-30m.s3.amazonaws.com/{DEM_TILE}/{DEM_TILE}.tif",
    },
]


def open_url(url: str):
    req = urllib.request.Request(url, headers={"User-Agent": "raw-data-downloader"})
    return urllib.request.urlopen(req, timeout=TIMEOUT_SEC)


def download(source: dict) -> dict | None:
    target = RAW_DIR / source["file"]
    if target.exists():
        print(f"건너뜀(이미 있음): {target.name}")
        return None

    # 받는 중에 끊겨도 불완전한 파일이 완성본처럼 남지 않게 .part에 먼저 쓴다.
    part = target.with_name(target.name + ".part")
    md5 = hashlib.md5()
    size = 0
    with open_url(source["url"]) as res, part.open("wb") as f:
        expected_size = int(res.headers["Content-Length"])
        last_modified = res.headers["Last-Modified"]
        while chunk := res.read(CHUNK):
            f.write(chunk)
            md5.update(chunk)
            size += len(chunk)

    if size != expected_size:
        raise ValueError(f"{target.name}: 크기가 다름 (받음 {size}, 원본 {expected_size})")
    if "md5_url" in source:
        with open_url(source["md5_url"]) as res:
            expected_md5 = res.read().decode().split()[0]
        if md5.hexdigest() != expected_md5:
            raise ValueError(f"{target.name}: MD5가 다름. 다시 실행하세요.")

    part.replace(target)
    print(f"완료: {target.name} ({size / 1e6:.0f}MB, 원본 기준 {last_modified})")
    return {
        "url": source["url"],
        "size_bytes": size,
        "md5": md5.hexdigest(),
        "source_last_modified": last_modified,
        "downloaded_at": datetime.now(UTC).isoformat(timespec="seconds"),
    }


def main() -> int:
    RAW_DIR.mkdir(parents=True, exist_ok=True)
    manifest = json.loads(MANIFEST.read_text("utf-8")) if MANIFEST.exists() else {}
    failed = False
    with ThreadPoolExecutor(max_workers=len(SOURCES)) as pool:
        jobs = {source["file"]: pool.submit(download, source) for source in SOURCES}
        for name, job in jobs.items():
            try:
                if info := job.result():
                    manifest[name] = info
            except (OSError, ValueError) as e:
                failed = True
                print(f"실패: {name}: {e}", file=sys.stderr)
    MANIFEST.write_text(json.dumps(manifest, ensure_ascii=False, indent=2), "utf-8")
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main())
