from __future__ import annotations

import io
import json
from fastapi.testclient import TestClient
from app.main import app

client = TestClient(app)
headers = {"X-API-Token": "test"}


def test_inspect_uploaded_csv():
    csv_content = b"CustName,OrderDate,Total,Region\nAlice,2026-08-20,1500.00,North\nBob,2026-08-21,25.00,South\n"
    res = client.post(
        "/api/landing/inspect-upload",
        files={"file": ("test_sales.csv", io.BytesIO(csv_content), "text/csv")},
        headers=headers,
    )
    assert res.status_code == 200
    data = res.json()
    assert data["format"] == "CSV"
    assert len(data["columns"]) == 4
    assert [c["name"] for c in data["columns"]] == ["CustName", "OrderDate", "Total", "Region"]
    assert len(data["sample_rows"]) == 2
    assert data["sample_rows"][0]["CustName"] == "Alice"


def test_preview_and_download_landing_file():
    csv_content = b"CustName,Total\nAlice,100\nBob,200\nCharlie,300\n"
    upload_res = client.post(
        "/api/landing/upload",
        files={"file": ("preview_test.csv", io.BytesIO(csv_content), "text/csv")},
        headers=headers,
    )
    assert upload_res.status_code == 200

    # Preview API
    preview_res = client.get("/api/landing/preview/preview_test.csv", headers=headers)
    assert preview_res.status_code == 200
    preview_data = preview_res.json()
    assert len(preview_data["columns"]) == 2
    assert len(preview_data["sample_rows"]) == 3
    assert preview_data["sample_rows"][2]["CustName"] == "Charlie"

    # Download API
    download_res = client.get("/api/landing/download/preview_test.csv", headers=headers)
    assert download_res.status_code == 200
    assert download_res.content == csv_content


def test_file_import_logs_crud():
    log_payload = {
        "filename": "sales_august.csv",
        "file_path": "sales_august.csv",
        "format": "CSV",
        "size_bytes": 1024,
        "source_name": "sales_august_file",
        "dest_table": "sales_orders",
        "write_disposition": "merge",
        "primary_key": "order_id",
        "columns_map": {"CustName": "customer_name", "Total": "revenue"},
        "entity_code": "HN",
        "entity_column": "branch_id",
        "status": "success",
        "rows_loaded": 1250,
    }
    create_res = client.post("/api/landing/logs", json=log_payload, headers=headers)
    assert create_res.status_code == 200

    list_res = client.get("/api/landing/logs", headers=headers)
    assert list_res.status_code == 200
    logs = list_res.json().get("logs", [])
    assert len(logs) >= 1
    found = next((l for l in logs if l["filename"] == "sales_august.csv"), None)
    assert found is not None
    assert found["entity_code"] == "HN"
    assert found["columns_map"] == {"CustName": "customer_name", "Total": "revenue"}
