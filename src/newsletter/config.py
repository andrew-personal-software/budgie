from functools import lru_cache

from pydantic import field_validator
from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    database_url: str = "postgresql+psycopg://postgres:dev@127.0.0.1:55433/postgres"
    base_url: str = "http://localhost:8000"
    link_signing_secret: str = ""
    resend_api_key: str = ""
    email_from: str = ""
    email_to: str = ""
    youtube_api_key: str = ""

    @field_validator("database_url")
    @classmethod
    def _driver(cls, v: str) -> str:
        # hawk hands out postgres:// URLs; SQLAlchemy needs the driver named.
        for prefix in ("postgres://", "postgresql://"):
            if v.startswith(prefix):
                return "postgresql+psycopg://" + v.removeprefix(prefix)
        return v


@lru_cache
def get_settings() -> Settings:
    return Settings()
