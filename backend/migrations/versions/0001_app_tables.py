"""회원, 저장된 장소, 코스, 즐겨찾기, 화장실, 기록 테이블. 설명은 docs/specs/db-schema.md."""

from alembic import op

revision = "0001"
down_revision = None
branch_labels = None
depends_on = None

# asyncpg는 한 번에 한 문장만 실행하므로 문장마다 나눈다. 뒤 테이블이 앞 테이블을 참조한다.
UPGRADE = [
    """
    CREATE TABLE users (
        id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        email            text NOT NULL UNIQUE CHECK (email = lower(email)),
        password_hash    text NOT NULL,
        nickname         text NOT NULL,
        pref_distance_km real CHECK (pref_distance_km > 0),
        pref_flat        boolean NOT NULL DEFAULT false,
        pace_sec_per_km  integer NOT NULL DEFAULT 390 CHECK (pace_sec_per_km > 0),
        created_at       timestamptz NOT NULL DEFAULT now()
    )
    """,
    """
    CREATE TABLE saved_places (
        id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        user_id    bigint NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        label      text NOT NULL,
        address    text NOT NULL,
        location   geometry(Point, 4326) NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE (user_id, label)
    )
    """,
    """
    CREATE TABLE courses (
        id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        region              text NOT NULL,
        route_hash          text NOT NULL UNIQUE,
        place               text NOT NULL,
        kind                text NOT NULL CHECK (kind IN ('out_and_back', 'loop')),
        laps                smallint NOT NULL DEFAULT 1 CHECK (laps BETWEEN 1 AND 4),
        distance_m          real NOT NULL CHECK (distance_m > 0),
        elevation_gain_m    real NOT NULL CHECK (elevation_gain_m >= 0),
        unverified_ratio    real NOT NULL CHECK (unverified_ratio BETWEEN 0 AND 1),
        geometry            geometry(LineString, 4326) NOT NULL,
        created_at          timestamptz NOT NULL DEFAULT now(),
        last_recommended_at timestamptz NOT NULL DEFAULT now()
    )
    """,
    "CREATE INDEX courses_last_recommended_at_idx ON courses (last_recommended_at)",
    """
    CREATE TABLE favorites (
        id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        user_id    bigint NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        course_id  uuid NOT NULL REFERENCES courses (id),
        name       text NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE (user_id, course_id)
    )
    """,
    "CREATE INDEX favorites_course_id_idx ON favorites (course_id)",
    """
    CREATE TABLE toilets (
        id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        region     text NOT NULL,
        source     text NOT NULL CHECK (source IN ('osm', 'public')),
        source_id  text NOT NULL,
        name       text,
        address    text,
        open_type  text,
        open_hours text,
        place      text,
        location   geometry(Point, 4326),
        base_date  date,
        UNIQUE (region, source, source_id),
        CHECK (location IS NOT NULL OR address IS NOT NULL)
    )
    """,
    "CREATE INDEX toilets_location_idx ON toilets USING gist (location)",
    """
    CREATE TABLE generation_logs (
        id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        region       text NOT NULL,
        distance_km  real NOT NULL,
        flat         boolean NOT NULL,
        toilet       boolean NOT NULL,
        result_count smallint NOT NULL CHECK (result_count BETWEEN 0 AND 3),
        duration_ms  integer NOT NULL,
        created_at   timestamptz NOT NULL DEFAULT now()
    )
    """,
    """
    CREATE TABLE llm_logs (
        id                bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        kind              text NOT NULL CHECK (kind IN ('parse', 'explain')),
        model             text NOT NULL,
        request_masked    text NOT NULL,
        parsed_conditions jsonb,
        response          jsonb,
        success           boolean NOT NULL,
        error_code        text,
        input_tokens      integer,
        output_tokens     integer,
        latency_ms        integer NOT NULL,
        created_at        timestamptz NOT NULL DEFAULT now()
    )
    """,
    "CREATE INDEX llm_logs_created_at_idx ON llm_logs (created_at)",
]
TABLES = [
    "llm_logs",
    "generation_logs",
    "toilets",
    "favorites",
    "courses",
    "saved_places",
    "users",
]


def upgrade() -> None:
    for statement in UPGRADE:
        op.execute(statement)


def downgrade() -> None:
    for table in TABLES:
        op.execute(f"DROP TABLE {table}")
