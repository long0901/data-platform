from __future__ import annotations

from functools import lru_cache
from pathlib import Path
from typing import Literal, NamedTuple

from pydantic import Field, SecretStr, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

WEAK_PRODUCTION_TOKENS: frozenset[str] = frozenset(
    {"admin", "123456", "password", "secret", "changeme"}
)


class AirflowCredentials(NamedTuple):
    username: str
    password: str


class PgCredentials(NamedTuple):
    host: str
    port: int
    database: str
    username: str
    password: str


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="PLATFORM_")

    # Môi trường chạy (env: PLATFORM_ENV)
    env: Literal["development", "staging", "production"] = "development"

    workspace_dir: str = "/opt/platform/workspace"
    # Base URL của Airflow 3 API server — client tự nối /auth/token và /api/v2
    airflow_api_url: str = "http://airflow-api-server:8080"
    airflow_username: str | None = None
    airflow_password: SecretStr | None = None

    # Token bảo vệ platform API (header X-API-Token); None = dev mode (log warning)
    api_token: SecretStr | None = None
    # Nhãn runtime không nhạy cảm dùng để xác minh automation đang gọi đúng instance
    instance_marker: str | None = None
    # Danh sách tên connection hợp lệ, phân tách bằng dấu phẩy: "navision_prod,mysql_orders"
    connection_names: str = ""

    # PostgreSQL DWH Connection
    pg_host: str = "postgres"
    pg_port: int = Field(default=5432, ge=1, le=65535)
    pg_database: str = "dwh"
    pg_username: str | None = None
    pg_password: SecretStr | None = None

    # dbt parse mode (env: PLATFORM_DBT_PARSE)
    dbt_parse: Literal["strict", "warn", "off"] = "strict"

    @field_validator("api_token", "airflow_password", "pg_password", mode="before")
    @classmethod
    def _empty_secret_is_unset(cls, v: str | SecretStr | None) -> str | SecretStr | None:
        """Coi chuỗi rỗng như chưa set (docker-compose truyền `""` khi biến `.env` trống)."""
        if isinstance(v, SecretStr):
            return v if v.get_secret_value().strip() else None
        if isinstance(v, str):
            return v if v.strip() else None
        return None

    @property
    def is_production(self) -> bool:
        return self.env == "production"

    def known_connections(self) -> set[str]:
        return {c.strip() for c in self.connection_names.split(",") if c.strip()}


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """Trả về singleton `Settings` đã cache."""
    return Settings()


def require_airflow_creds(settings: Settings) -> AirflowCredentials:
    if not settings.airflow_username or settings.airflow_password is None:
        raise RuntimeError(
            "PLATFORM_AIRFLOW_USERNAME / PLATFORM_AIRFLOW_PASSWORD are required when calling "
            "Airflow REST API — no default credentials. Set them via environment variables."
        )
    return AirflowCredentials(
        username=settings.airflow_username,
        password=settings.airflow_password.get_secret_value(),
    )


def require_pg_creds(settings: Settings) -> PgCredentials:
    if not settings.pg_username or settings.pg_password is None:
        raise RuntimeError(
            "PLATFORM_PG_USERNAME / PLATFORM_PG_PASSWORD are required for Postgres Catalog operations "
            "— no default credentials. Set them via environment variables."
        )
    return PgCredentials(
        host=settings.pg_host,
        port=settings.pg_port,
        database=settings.pg_database,
        username=settings.pg_username,
        password=settings.pg_password.get_secret_value(),
    )


def validate_startup_config(settings: Settings) -> None:
    """Fail-fast lúc khởi động nếu workspace không ghi được hoặc Production dùng token yếu."""
    try:
        ws = Path(settings.workspace_dir)
        ws.mkdir(parents=True, exist_ok=True)
        if not ws.is_dir():
            raise RuntimeError(f"Path '{settings.workspace_dir}' is not a directory.")
    except Exception as e:
        raise RuntimeError(
            f"CRITICAL CONFIGURATION ERROR: PLATFORM_WORKSPACE_DIR "
            f"'{settings.workspace_dir}' is invalid or inaccessible: {e}"
        ) from e

    if settings.is_production:
        if settings.api_token is None:
            raise RuntimeError(
                "CRITICAL CONFIGURATION ERROR: In Production mode, PLATFORM_API_TOKEN "
                "must be configured and cannot be empty."
            )
        token_value = settings.api_token.get_secret_value()
        if token_value.lower() in WEAK_PRODUCTION_TOKENS:
            raise RuntimeError(
                "CRITICAL CONFIGURATION ERROR: In Production mode, PLATFORM_API_TOKEN "
                "cannot use a weak/default secret. Configure a strong token."
            )
