from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

# 저장소 루트의 .env 하나를 docker compose, 백엔드, 프론트엔드가 함께 쓴다.
ROOT_ENV = Path(__file__).resolve().parents[3] / ".env"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=ROOT_ENV, extra="ignore")

    data_go_kr_service_key: str = ""
    kakao_rest_api_key: str = ""
    juso_search_key: str = ""
    juso_coord_key: str = ""
    anthropic_api_key: str = ""
    openai_api_key: str = ""
    llm_model: str = "claude-haiku-5-5"

    database_url: str = "postgresql+asyncpg://roundy:roundy@localhost:5432/roundy"
    redis_url: str = "redis://localhost:6379/0"

    jwt_secret_key: str = ""
    jwt_expire_minutes: int = 60

    # 서비스 지역. app/data/regions/에 있는 파일 이름이다.
    service_region: str = "songpa"

    cors_origins: str = "http://localhost:5173"

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    def check_jwt_secret(self) -> None:
        """서버를 켤 때만 부른다. 값을 읽을 때 검사하면 DB 구조 변경(Alembic)까지 막힌다."""
        if len(self.jwt_secret_key) < 32:
            raise RuntimeError(".env의 JWT_SECRET_KEY를 32자 이상으로 넣어야 합니다.")


@lru_cache
def get_settings() -> Settings:
    return Settings()
