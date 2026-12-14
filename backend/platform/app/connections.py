"""Connections Registry — bundle reference connection theo TÊN, secrets ở env worker.

Control plane: biết tên (PLATFORM_CONNECTION_NAMES) để validate + hiển thị UI.
Worker: giữ giá trị thật PLATFORM_CONN_<NAME> = SQLAlchemy URL nguồn
(vd mssql+pymssql://user:pass@navision-host/db). Đích raw luôn qua
DESTINATION__POSTGRES__CREDENTIALS__* (dlt_user) đã có sẵn trong compose."""

from __future__ import annotations

from .config import get_settings


def list_connection_names() -> list[str]:
    return sorted(get_settings().known_connections())


def env_var_for(name: str) -> str:
    return f"PLATFORM_CONN_{name.upper()}"
