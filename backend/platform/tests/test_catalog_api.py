import psycopg2
import pytest
from unittest.mock import patch
from fastapi.testclient import TestClient

from app.main import app
from app.api import check_token

@pytest.fixture(autouse=True)
def override_auth():
    app.dependency_overrides[check_token] = lambda: None
    yield
    app.dependency_overrides.pop(check_token, None)

client = TestClient(app)



@patch("app.catalog.list_schemas")
def test_get_schemas_success(mock_list_schemas):
    mock_list_schemas.return_value = [{"name": "raw", "owner": "dlt_user", "is_protected": True}]
    r = client.get("/api/pg/schemas")
    assert r.status_code == 200
    assert r.json() == {"schemas": [{"name": "raw", "owner": "dlt_user", "is_protected": True}]}


@patch("app.catalog.drop_schema")
def test_drop_schema_forbidden_mapped_403(mock_drop):
    mock_drop.side_effect = ValueError("Không được phép xóa schema hệ thống raw")
    r = client.delete("/api/pg/schemas/raw")
    assert r.status_code == 403


@patch("app.catalog.list_schemas")
def test_operational_error_mapped_502(mock_list):
    mock_list.side_effect = psycopg2.OperationalError("connection refused")
    r = client.get("/api/pg/schemas")
    assert r.status_code == 502
    assert "PostgreSQL không phản hồi" in r.json()["detail"]


@patch("app.catalog.create_schema")
def test_post_schema_success_201(mock_create):
    r = client.post("/api/pg/schemas", json={"name": "test_schema"})
    assert r.status_code == 201
    assert r.json() == {"name": "test_schema"}


@patch("app.catalog.create_table")
def test_post_table_success_201(mock_create):
    r = client.post("/api/pg/schemas/public/tables", json={
        "name": "my_table",
        "description": "Bảng dữ liệu báo cáo",
        "columns": [
            {"name": "id", "data_type": "bigint", "nullable": False, "primary_key": True, "description": "Mã định danh duy nhất"},
            {"name": "embedding", "data_type": "vector(1536)", "nullable": True, "description": "Vector embedding 1536"}
        ]
    })
    assert r.status_code == 201
    assert r.json() == {"schema": "public", "name": "my_table"}


@patch("app.catalog.update_table_description")
def test_patch_table_description_success(mock_update):
    r = client.patch("/api/pg/schemas/public/tables/my_table/description", json={
        "description": "Mô tả bảng mới sau khi cập nhật"
    })
    assert r.status_code == 200
    assert r.json() == {
        "status": "updated",
        "schema": "public",
        "table": "my_table",
        "description": "Mô tả bảng mới sau khi cập nhật"
    }


@patch("app.catalog.add_column")
def test_post_column_with_description(mock_add_col):
    r = client.post("/api/pg/schemas/public/tables/my_table/columns", json={
        "name": "status",
        "data_type": "varchar",
        "nullable": True,
        "description": "Trạng thái đơn hàng"
    })
    assert r.status_code == 201
    assert r.json() == {"status": "created", "schema": "public", "table": "my_table", "column": "status"}


@patch("app.catalog.alter_column")
def test_patch_column_with_description(mock_alter_col):
    r = client.patch("/api/pg/schemas/public/tables/my_table/columns/status", json={
        "description": "Mô tả trạng thái đơn hàng đã cập nhật"
    })
    assert r.status_code == 200
    assert r.json() == {"status": "altered", "schema": "public", "table": "my_table", "column": "status"}

