"""Fixtures chung: mỗi test 1 workspace tạm — không test nào phụ thuộc test khác."""
import pathlib
import sys

import pytest


@pytest.fixture(autouse=True)
def isolated_workspace(tmp_path, monkeypatch):
    monkeypatch.setenv("PLATFORM_WORKSPACE_DIR", str(tmp_path / "ws"))
    # Test API mặc định chạy ở chế độ local không yêu cầu bearer token.
    # Các test authentication tự thiết lập token riêng trong phạm vi test đó.
    monkeypatch.delenv("PLATFORM_API_TOKEN", raising=False)
    # danh sách connection hợp lệ cho validator/compiler trong test
    monkeypatch.setenv("PLATFORM_CONNECTION_NAMES", "navision_prod,mysql_orders")
    # Mặc định tắt dbt parse trong test để không phụ thuộc binary dbt bên ngoài
    monkeypatch.setenv("PLATFORM_DBT_PARSE", "off")
    yield


_CANDIDATE_DAGS = [
    pathlib.Path("/opt/airflow/dags"),
    pathlib.Path("/srv/backend/airflow/dags"),
    pathlib.Path(__file__).resolve().parent.parent.parent / "backend" / "airflow" / "dags",
]
for p in _CANDIDATE_DAGS:
    try:
        if p.exists() and str(p) not in sys.path:
            sys.path.insert(0, str(p))
            break
    except Exception:
        pass
