"""Cấu hình platform — đọc env MỖI LẦN GỌI, không fail-fast lúc import.

Vì sao không validate credential lúc import (khác v1): /api/plan, /api/apply
không cần Airflow — bắt buộc creds lúc import khiến mọi test/endpoint phải set
env giả và code rải lazy-import workaround. Creds chỉ được require tại
airflow_client (nơi thật sự dùng) qua require_airflow_creds()."""

from __future__ import annotations

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="PLATFORM_")

    # env: PLATFORM_WORKSPACE_DIR (v1 đặt field platform_workspace_dir
    # -> pydantic-settings đọc PLATFORM_PLATFORM_WORKSPACE_DIR — sai tên)
    workspace_dir: str = "/opt/platform/workspace"
    # BASE của api-server Airflow 3 — client tự nối /auth/token và /api/v2
    airflow_api_url: str = "http://airflow-api-server:8080"
    airflow_username: str | None = None
    airflow_password: str | None = None
    # token bảo vệ platform API (header X-API-Token); None = dev mode (log warning)
    api_token: str | None = None
    # Nhãn runtime không nhạy cảm dùng để xác minh automation đang gọi đúng instance.
    instance_marker: str | None = None
    # danh sách tên connection hợp lệ, phẩy ngăn cách: "navision_prod,mysql_orders"
    connection_names: str = ""
    # PostgreSQL DWH Connection
    pg_host: str = "postgres"
    pg_port: int = 5432
    pg_database: str = "dwh"
    pg_username: str | None = None
    pg_password: str | None = None
    # dbt parse mode: "strict" | "warn" | "off" (env: PLATFORM_DBT_PARSE)
    dbt_parse: str = "strict"

    @field_validator("api_token", mode="before")
    @classmethod
    def _empty_token_is_unset(cls, v: str | None) -> str | None:
        """Critical 2: coi chuỗi rỗng như CHƯA set. docker-compose.platform.yml khai
        `PLATFORM_API_TOKEN: ${PLATFORM_API_TOKEN:-}` — biến này LUÔN được set vào môi
        trường container (rỗng khi `.env` không có), nên "hoàn toàn absent" (giá trị
        None thật) qua compose không bao giờ xảy ra được; trước fix này `""` đi thẳng
        vào check_token() như 1 token hợp lệ (khác None) -> `if not (x_api_token and
        hmac.compare_digest(...))` luôn False vì không header nào khớp chuỗi rỗng ->
        MỌI request kể cả /api/health đều 401 -> healthcheck compose (cũng gửi header
        rỗng khi token rỗng) không bao giờ pass -> platform-api không bao giờ "healthy"
        -> platform-web (depends_on: service_healthy) treo ở "Created" vĩnh viễn."""
        return v or None

    def known_connections(self) -> set[str]:
        return {c.strip() for c in self.connection_names.split(",") if c.strip()}


def get_settings() -> Settings:
    """Đọc env mỗi lần gọi (rẻ) — test monkeypatch env là ăn ngay, không cache."""
    return Settings()


def require_airflow_creds(settings: Settings) -> tuple[str, str]:
    """Fail rõ ràng TẠI NƠI DÙNG (mục 11: không default admin/admin)."""
    if not settings.airflow_username or not settings.airflow_password:
        raise RuntimeError(
            "PLATFORM_AIRFLOW_USERNAME / PLATFORM_AIRFLOW_PASSWORD bắt buộc khi gọi "
            "Airflow REST — không có default. Set qua env khi chạy."
        )
    return settings.airflow_username, settings.airflow_password


def require_pg_creds(settings: Settings) -> tuple[str, int, str, str, str]:
    """Fail rõ ràng TẠI NƠI DÙNG cho kết nối PostgreSQL DWH."""
    if not settings.pg_username or not settings.pg_password:
        raise RuntimeError(
            "PLATFORM_PG_USERNAME / PLATFORM_PG_PASSWORD bắt buộc khi thao tác Postgres Catalog "
            "— không có default. Set qua env khi chạy."
        )
    return (
        settings.pg_host,
        settings.pg_port,
        settings.pg_database,
        settings.pg_username,
        settings.pg_password,
    )


def validate_startup_config(settings: Settings) -> None:
    """Fail-fast lúc khởi động ứng dụng nếu cấu hình nền tảng thiếu hoặc không an toàn."""
    import os
    from pathlib import Path

    # 1. Cổng DB hợp lệ
    if not (1 <= settings.pg_port <= 65535):
        raise RuntimeError(
            f"CRITICAL CONFIGURATION ERROR: Cổng kết nối Postgres không hợp lệ: {settings.pg_port} (yêu cầu 1-65535)"
        )

    # 2. Kiểm tra thư mục workspace
    try:
        ws = Path(settings.workspace_dir)
        ws.mkdir(parents=True, exist_ok=True)
        if not ws.is_dir():
            raise RuntimeError(f"Path '{settings.workspace_dir}' không phải là thư mục.")
    except Exception as e:
        raise RuntimeError(
            f"CRITICAL CONFIGURATION ERROR: PLATFORM_WORKSPACE_DIR '{settings.workspace_dir}' không hợp lệ hoặc không có quyền truy cập: {e}"
        ) from e

    # 3. Chế độ Production: cấm token rỗng hoặc token mặc định nguy hiểm
    env_mode = (os.getenv("PLATFORM_ENV") or os.getenv("ENVIRONMENT") or "").lower().strip()
    if env_mode in ("production", "prod"):
        if not settings.api_token or not settings.api_token.strip():
            raise RuntimeError(
                "CRITICAL CONFIGURATION ERROR: Trong môi trường Production, PLATFORM_API_TOKEN "
                "bắt buộc phải được cấu hình và không được để trống!"
            )
        if settings.api_token.lower() in ("admin", "123456", "password", "secret", "changeme"):
            raise RuntimeError(
                f"CRITICAL CONFIGURATION ERROR: Trong môi trường Production, PLATFORM_API_TOKEN "
                f"không được sử dụng mật khẩu yếu/mặc định '{settings.api_token}'! Hãy cấu hình chuỗi token bảo mật cao."
            )
