"""Tests for Landing Zone storage and API endpoints."""
from __future__ import annotations

import io
from pathlib import Path
import pytest
from fastapi.testclient import TestClient
from app.main import app
from app.landing import get_landing_dir


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("PLATFORM_LANDING_DIR", str(tmp_path / "landing"))
    monkeypatch.setenv("PLATFORM_API_TOKEN", "test-token")
    return TestClient(app)


def test_landing_upload_and_list_and_delete(client):
    headers = {"X-API-Token": "test-token"}

    # 1. Upload CSV
    csv_content = b"id,amount\n1,100\n2,200\n"
    res = client.post(
        "/api/landing/upload",
        headers=headers,
        files={"file": ("test_orders.csv", csv_content, "text/csv")},
    )
    assert res.status_code == 200
    data = res.json()
    assert data["success"] is True
    assert data["file"]["filename"] == "test_orders.csv"
    assert data["file"]["format"] == "CSV"

    # 2. Upload Excel
    xlsx_content = b"mock_excel_bytes"
    res2 = client.post(
        "/api/landing/upload",
        headers=headers,
        files={"file": ("monthly_report.xlsx", xlsx_content, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
    )
    assert res2.status_code == 200
    assert res2.json()["file"]["format"] == "Excel (.xlsx)"

    # 3. Create a legacy file in subfolder sales/ to verify rglob discovery
    landing_dir = get_landing_dir()
    sub_dir = landing_dir / "sales"
    sub_dir.mkdir(parents=True, exist_ok=True)
    (sub_dir / "legacy_orders.csv").write_bytes(b"id,value\n10,500\n")

    # 4. List all files (should find flat files and legacy subfolder files)
    res_list = client.get("/api/landing/files", headers=headers)
    assert res_list.status_code == 200
    files = res_list.json()["files"]
    assert len(files) == 3
    paths = [f["path"] for f in files]
    assert "test_orders.csv" in paths
    assert "monthly_report.xlsx" in paths
    assert "sales/legacy_orders.csv" in paths

    # 5. Delete flat file
    res_del = client.delete("/api/landing/files/test_orders.csv", headers=headers)
    assert res_del.status_code == 200
    assert res_del.json()["success"] is True

    # 6. Delete legacy subfolder file
    res_del2 = client.delete("/api/landing/files/sales/legacy_orders.csv", headers=headers)
    assert res_del2.status_code == 200

    # 7. Verify remaining
    res_list_after = client.get("/api/landing/files", headers=headers)
    assert len(res_list_after.json()["files"]) == 1
    assert res_list_after.json()["files"][0]["filename"] == "monthly_report.xlsx"


def test_landing_upload_rejects_unsupported_ext(client):
    headers = {"X-API-Token": "test-token"}
    res = client.post(
        "/api/landing/upload",
        headers=headers,
        files={"file": ("script.py", b"print(1)", "text/plain")},
    )
    assert res.status_code == 400
    assert "Định dạng file không được hỗ trợ" in res.json()["detail"]


def test_get_landing_dir_env_precedence(monkeypatch, tmp_path):
    p1 = tmp_path / "platform_landing"
    p2 = tmp_path / "worker_landing"
    monkeypatch.setenv("PLATFORM_LANDING_DIR", str(p1))
    monkeypatch.setenv("LANDING_DIR", str(p2))
    assert get_landing_dir() == p1

    monkeypatch.delenv("PLATFORM_LANDING_DIR")
    assert get_landing_dir() == p2
