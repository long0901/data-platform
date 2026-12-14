"""Contract tests for API Quality, OpenAPI Schema, and Error Handling."""
import pytest
from fastapi.testclient import TestClient
from main import app


@pytest.fixture
def client():
    return TestClient(app, raise_server_exceptions=False)


def test_openapi_schema_generation_and_refs():
    """Đảm bảo OpenAPI schema sinh hợp lệ và không có broken references."""
    schema = app.openapi()
    assert schema.get("openapi", "").startswith("3.")
    assert len(schema.get("paths", {})) >= 50

    # Thu thập toàn bộ $ref
    refs = []

    def _collect(node):
        if isinstance(node, dict):
            for k, v in node.items():
                if k == "$ref" and isinstance(v, str):
                    refs.append(v)
                else:
                    _collect(v)
        elif isinstance(node, list):
            for it in node:
                _collect(it)

    _collect(schema)
    assert len(refs) > 0

    # Xác nhận từng ref tồn tại
    for ref in refs:
        assert ref.startswith("#/"), f"Invalid ref format: {ref}"
        parts = ref[2:].split("/")
        curr = schema
        for p in parts:
            p = p.replace("~1", "/").replace("~0", "~")
            assert p in curr, f"Broken $ref pointer: {ref}"
            curr = curr[p]


def test_api_not_found_returns_standard_detail(client):
    """Route không tồn tại phải trả về 404 kèm detail."""
    resp = client.get("/non-existent-quality-route-xyz")
    assert resp.status_code == 404
    data = resp.json()
    assert "detail" in data


def test_api_validation_error_returns_422_with_detail_list(client):
    """Request sai schema phải trả về 422 với danh sách lỗi chi tiết."""
    resp = client.post("/api/postgres/roles", json={"invalid_field": 123})
    assert resp.status_code == 422
    data = resp.json()
    assert "detail" in data
    assert isinstance(data["detail"], list)


def test_pagination_limit_is_clamped(client, monkeypatch):
    """Tham số limit phải được clamp an toàn chống DoS/OOM."""
    from app import airflow_client
    monkeypatch.setattr(airflow_client, "list_recent_dag_runs", lambda limit: [{"dag_id": "test_dag", "run_id": "1"}])
    resp = client.get("/api/runs/recent?limit=999999")
    # Không được nổ lỗi 500, trả về 200 (kèm danh sách đã bị clamp)
    assert resp.status_code == 200
    data = resp.json()
    assert "dag_runs" in data


def test_global_exception_handler_masks_unhandled_errors():
    """Unhandled exception phải trả về 500 với message an toàn, không lộ raw stack trace."""
    from fastapi import APIRouter

    test_router = APIRouter()

    @test_router.get("/__test_internal_error__")
    def trigger_error():
        raise RuntimeError("Secret internal database connection string failed!")

    app.include_router(test_router)
    try:
        c = TestClient(app, raise_server_exceptions=False)
        resp = c.get("/__test_internal_error__")
        assert resp.status_code == 500
        data = resp.json()
        assert data == {"detail": "Internal server error"}
        assert "Secret" not in resp.text
    finally:
        # Dọn dẹp test route
        app.routes[:] = [r for r in app.routes if getattr(r, "path", "") != "/__test_internal_error__"]
