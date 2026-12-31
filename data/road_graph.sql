-- 길 그래프와 공원 테이블. load_graph.py가 실행하며, 이미 있는 테이블과 열은 바꾸지 않는다.
-- region: regions.json의 키(예: songpa). 지역별로 따로 넣고 다시 넣기 위한 컬럼이다.

CREATE TABLE IF NOT EXISTS road_nodes (
    id           bigint PRIMARY KEY,               -- OSM 점 번호
    region       text NOT NULL,
    location     geometry(Point, 4326) NOT NULL,
    elevation_m  real,                             -- 보정 전 값. 보정은 경로 단위로 한다.
    component_id integer NOT NULL                  -- 지역 안에서 가장 크게 이어진 묶음이 0
);

CREATE TABLE IF NOT EXISTS road_edges (
    id        bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    region    text NOT NULL,
    source    bigint NOT NULL REFERENCES road_nodes (id),
    target    bigint NOT NULL REFERENCES road_nodes (id),
    length_m  real NOT NULL,
    type      text NOT NULL,                       -- OSM highway 값 (sidewalk, cycleway_unverified만 따로 구분)
    name      text,
    in_park   boolean NOT NULL DEFAULT false,      -- 길이의 절반 이상이 1만㎡ 이상 공원 안
    riverside boolean NOT NULL DEFAULT false,      -- 강·하천·호수에서 100m 안의 산책로
    geometry  geometry(LineString, 4326) NOT NULL
);

-- 2026-12-31에 더한 열. 이미 만든 테이블에도 붙도록 따로 적는다.
ALTER TABLE road_edges ADD COLUMN IF NOT EXISTS place text;  -- 코스 이름에 쓸 강·호수나 공원 이름

CREATE TABLE IF NOT EXISTS parks (
    id        bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    region    text NOT NULL,
    name      text,
    location  geometry(Point, 4326) NOT NULL,
    boundary  geometry(MultiPolygon, 4326) NOT NULL,
    area_m2   real NOT NULL,
    source    text NOT NULL,
    base_date date
);

CREATE INDEX IF NOT EXISTS road_nodes_location_idx ON road_nodes USING gist (location);
CREATE INDEX IF NOT EXISTS road_edges_geometry_idx ON road_edges USING gist (geometry);
CREATE INDEX IF NOT EXISTS road_edges_source_idx ON road_edges (source);
CREATE INDEX IF NOT EXISTS road_edges_target_idx ON road_edges (target);
CREATE INDEX IF NOT EXISTS parks_boundary_idx ON parks USING gist (boundary);
