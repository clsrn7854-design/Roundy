"""잘라낸 OSM 파일로 걷는 길 그래프와 공원 경계를 만든다.

실행: docker compose exec backend python /data/build_graph.py songpa
결과(data/processed/):
- {지역}_nodes.csv    id, lng, lat, elevation_m, component_id (component_id 0이 가장 큰 연결 묶음)
- {지역}_edges.csv    id, source, target, length_m, type, name, wkt
- {지역}_parks.geojson 공원 경계
- {지역}_water.csv    name, wkt (강, 하천, 호수의 물가 선. 강변 길 판정과 코스 이름에 쓴다)
"""

import csv
import json
import sys
from collections import Counter, defaultdict

import osmium
import rasterio
from osmium import osm
from regions import PROCESSED_DIR, RAW_DIR, load_region

# 사람이 걸을 수 있는 길. 자동차 전용 성격의 motorway, trunk, *_link는 넣지 않는다.
ALWAYS = {"footway", "path", "pedestrian", "steps", "living_street", "residential", "track"}
ALWAYS |= {"unclassified", "service"}
# 차도지만 옆에 인도가 있다고 보는 길. 인도가 따로 그려져 있으면(sidewalk=separate) 중복이라 뺀다.
ROADSIDE = {"primary", "secondary", "tertiary"}
SKIP_SERVICE = {"parking_aisle", "driveway", "driving_learning", "emergency_access"}
FOOT_OK = {"yes", "designated", "permissive"}
BLOCKED = {"no", "private"}
# 강변 길 판정에 쓰는 물. 분수, 연못, 하수처리장, 수영장은 뺀다.
WATER_KINDS = {"river", "stream", "lake", "reservoir"}


def is_walkable(tags) -> bool:
    highway, foot = tags.get("highway"), tags.get("foot")
    if foot in BLOCKED or tags.get("indoor") == "yes":
        return False
    # 엘리베이터가 보행로(footway)로 그려진 곳이 있다. 뛰는 코스에는 넣을 수 없다.
    if "엘리베이터" in tags.get("name", ""):
        return False
    if tags.get("access") in BLOCKED and foot not in FOOT_OK:
        return False
    if highway in ALWAYS:
        return tags.get("service") not in SKIP_SERVICE
    if highway in ROADSIDE:
        return (tags.get("sidewalk") or tags.get("sidewalk:both")) not in {"separate", "no", "none"}
    if highway == "cycleway":
        return True  # 보행 금지(foot=no)는 위에서 이미 뺐다
    return False


def edge_type(tags) -> str:
    """OSM highway 값. 코스를 만들 때 구별해야 하는 두 가지만 따로 이름을 붙인다."""
    highway = tags["highway"]
    if highway == "cycleway" and tags.get("foot") not in FOOT_OK:
        return "cycleway_unverified"  # 걸어도 되는지 데이터에 표시가 없는 자전거도로
    if highway == "footway" and tags.get("footway") in {"sidewalk", "crossing"}:
        return "sidewalk"  # 차도 옆 인도와 횡단보도. 강가에 있어도 산책로로 보지 않는다
    return highway


def split_points(refs: list[int], usage: Counter) -> list[int]:
    """선을 나눌 위치. 양 끝과, 다른 길과 만나는 점(usage 2 이상)에서 나눈다."""
    points = [i for i, r in enumerate(refs) if i in (0, len(refs) - 1) or usage[r] > 1]
    # 호수 둘레길처럼 시작과 끝이 같은 고리는 가운데를 한 번 더 나눠야 두 지점 사이 길이 된다.
    result = [points[0]]
    for a, b in zip(points, points[1:], strict=False):
        if refs[a] == refs[b] and b - a > 1:
            result.append((a + b) // 2)
        result.append(b)
    return result


def label_components(edges: list[dict]) -> dict[int, int]:
    """서로 이어진 지점끼리 같은 번호를 준다. 총 길이가 긴 묶음부터 0, 1, 2..."""
    neighbors = defaultdict(list)
    for e in edges:
        neighbors[e["source"]].append(e["target"])
        neighbors[e["target"]].append(e["source"])
    group: dict[int, int] = {}
    for start in neighbors:
        if start in group:
            continue
        group[start], stack = start, [start]
        while stack:
            for nxt in neighbors[stack.pop()]:
                if nxt not in group:
                    group[nxt] = start
                    stack.append(nxt)
    length = Counter()
    for e in edges:
        length[group[e["source"]]] += e["length_m"]
    rank = {root: i for i, (root, _) in enumerate(length.most_common())}
    return {node: rank[root] for node, root in group.items()}


def read_edges(path) -> tuple[list[dict], dict]:
    ways, usage, coords = [], Counter(), {}
    for w in osmium.FileProcessor(path).with_locations():
        if not w.is_way() or not is_walkable(w.tags):
            continue
        refs = []
        for n in w.nodes:
            if n.location.valid() and (not refs or refs[-1] != n.ref):
                refs.append(n.ref)
                coords[n.ref] = (n.lon, n.lat)
        if len(refs) < 2:
            continue
        usage.update(refs)
        ways.append((refs, edge_type(w.tags), w.tags.get("name", "")))

    edges = []
    for refs, highway, name in ways:
        cuts = split_points(refs, usage)
        for a, b in zip(cuts, cuts[1:], strict=False):
            line = [coords[r] for r in refs[a : b + 1]]
            length = sum(
                osmium.geom.haversine_distance(osm.Location(*p), osm.Location(*q))
                for p, q in zip(line, line[1:], strict=False)
            )
            edges.append(
                {
                    "id": len(edges) + 1,
                    "source": refs[a],
                    "target": refs[b],
                    "length_m": round(length, 2),
                    "type": highway,
                    "name": name,
                    "wkt": "LINESTRING(" + ",".join(f"{x:.7f} {y:.7f}" for x, y in line) + ")",
                }
            )
    used = {e[k] for e in edges for k in ("source", "target")}
    return edges, {n: coords[n] for n in used}


def read_parks(path) -> list[dict]:
    geojson = osmium.geom.GeoJSONFactory()
    is_area = osmium.filter.EntityFilter(osm.AREA)
    areas = osmium.FileProcessor(path).with_areas(osmium.filter.TagFilter(("leisure", "park")))
    parks = []
    for area in areas.with_filter(is_area):
        if area.tags.get("leisure") == "park":
            parks.append(
                {
                    "type": "Feature",
                    "properties": {"osm_id": area.orig_id(), "name": area.tags.get("name")},
                    "geometry": json.loads(geojson.create_multipolygon(area)),
                }
            )
    return parks


def read_water(path) -> list[tuple[str, str]]:
    """강·하천·호수의 이름과 물가 선(WKT). 한강처럼 큰 강은 여러 선을 묶은 관계로 그려져 있다."""
    shore_ways = {}
    for rel in osmium.FileProcessor(path, osm.RELATION):
        if rel.tags.get("natural") == "water" and rel.tags.get("water") in WATER_KINDS:
            name = rel.tags.get("name", "")
            shore_ways |= {m.ref: name for m in rel.members if m.type == "w"}

    wkt = osmium.geom.WKTFactory()
    lines = []
    for w in osmium.FileProcessor(path).with_locations():
        if not w.is_way():
            continue
        tags = w.tags
        is_shore = tags.get("natural") == "water" and tags.get("water") in WATER_KINDS
        # 이름 있는 하천만. 땅 밑으로 흐르는 구간(tunnel)은 강변이 아니다.
        is_stream = (
            tags.get("waterway") in {"river", "stream"} and "name" in tags and "tunnel" not in tags
        )
        if w.id in shore_ways or is_shore or is_stream:
            name = shore_ways.get(w.id) or tags.get("name", "")
            lines.append((name, wkt.create_linestring(w)))
    return lines


def main(key: str) -> None:
    region = load_region(key)
    source = PROCESSED_DIR / f"{key}.osm.pbf"
    edges, nodes = read_edges(source)
    component = label_components(edges)
    parks = read_parks(source)

    ids = sorted(nodes)
    with rasterio.open(RAW_DIR / region["dem"]) as dem:
        heights = [float(v[0]) for v in dem.sample(nodes[i] for i in ids)]

    def write_csv(name: str, header: list[str], rows) -> None:
        path = PROCESSED_DIR / f"{key}_{name}.csv"
        with path.open("w", encoding="utf-8", newline="") as f:
            writer = csv.writer(f)
            writer.writerow(header)
            writer.writerows(rows)

    write_csv(
        "nodes",
        ["id", "lng", "lat", "elevation_m", "component_id"],
        ([i, *nodes[i], round(h, 2), component[i]] for i, h in zip(ids, heights, strict=True)),
    )
    write_csv("edges", list(edges[0]), (e.values() for e in edges))
    write_csv("water", ["name", "wkt"], read_water(source))
    collection = {"type": "FeatureCollection", "features": parks}
    (PROCESSED_DIR / f"{key}_parks.geojson").write_text(
        json.dumps(collection, ensure_ascii=False), "utf-8"
    )
    total_km = sum(e["length_m"] for e in edges) / 1000
    print(f"지점 {len(nodes):,}개, 길 {len(edges):,}개({total_km:,.0f}km), 공원 {len(parks)}개")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "songpa")
