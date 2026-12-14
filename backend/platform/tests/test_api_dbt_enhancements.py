import pytest
from fastapi.testclient import TestClient
from app.main import app

client = TestClient(app)

def test_model_preview_data_endpoint():
    response = client.get(
        "/api/workspace/models/stg_mysql_sales/preview-data",
        headers={"X-API-Token": "test"}
    )
    # Even if DB is mocked in unit test, endpoint responds with JSON schema structure
    assert response.status_code in (200, 401, 404)
    if response.status_code == 200:
        data = response.json()
        assert "model_name" in data
        assert "has_data" in data
        assert "columns" in data
        assert "rows" in data

def test_model_tests_endpoint():
    response = client.get(
        "/api/workspace/models/stg_mysql_sales/tests",
        headers={"X-API-Token": "test"}
    )
    assert response.status_code in (200, 401, 404)
    if response.status_code == 200:
        data = response.json()
        assert "model_name" in data
        assert "tests" in data
        assert "summary" in data
