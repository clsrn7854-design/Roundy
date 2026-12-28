-- DB 볼륨을 처음 만들 때 한 번만 실행된다. 이미 있는 볼륨에서는 직접 실행해야 한다.
CREATE EXTENSION IF NOT EXISTS postgis;
-- 순환 코스 경로 탐색(pgr_dijkstra 등)
CREATE EXTENSION IF NOT EXISTS pgrouting;
