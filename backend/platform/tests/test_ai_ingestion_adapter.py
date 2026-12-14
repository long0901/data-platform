import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.ai.profiler import PlatformDataProfiler
from app.ai.gateway_router import GatewayDiagnoseRequest, GatewayProfileStatsRequest

client = TestClient(app)


def test_profiler_metadata_only_adapter():
    """Verify that profiler takes column stats only and generates safe recommendations."""
    col_stats = [
        {"name": "order_id", "uniqueness_ratio": 1.0, "non_null_count": 100, "is_datetime": False},
        {"name": "customer_email", "uniqueness_ratio": 0.9, "non_null_count": 98, "is_datetime": False},
        {"name": "updated_at", "uniqueness_ratio": 0.7, "non_null_count": 100, "is_datetime": True},
    ]

    profile = PlatformDataProfiler.profile_from_column_stats(
        schema_name="raw",
        table_name="orders",
        total_rows=100,
        column_stats=col_stats,
    )

    assert profile.table_name == "orders"
    assert profile.schema_name == "raw"
    assert profile.recommended_primary_key == "order_id"
    assert profile.recommended_cursor == "updated_at"
    assert profile.recommended_disposition == "merge"
    assert profile.sample_available is False

    # Check PII flag detected from column name / metadata
    assert any(flag["column"] == "customer_email" and flag["pii_type"] == "email" for flag in profile.pii_flags)


def test_gateway_diagnose_sanitizes_credentials_and_enforces_metadata_only():
    """Verify that diagnose endpoint scrubs credentials and guarantees zero raw rows read."""
    raw_log = """
    2026-09-09 10:00:00 [ERROR] Connection failed to postgresql://superadmin:supersecretpassword@db.internal:5432/dwh
    psycopg2.errors.InvalidTextRepresentation: invalid input syntax for type numeric: "N/A"
    CONTEXT: COPY orders, line 50, column amount: "N/A"
    """

    res = client.post(
        "/api/ai/gateway/diagnose",
        json={
            "log_text": raw_log,
            "domain": "ingestion",
            "entity_id": "orders_source",
        },
    )
    assert res.status_code == 200
    data = res.json()

    assert data["status"] == "success"
    assert "numeric" in data["answer"].lower() or "kiểu dữ liệu" in data["answer"].lower()

    # Verify explainability and data access contract
    data_access = data["data_access"]
    assert data_access["mode"] == "metadata_only"
    assert data_access["raw_rows_read"] is False
    assert data_access["redactions_applied"] is True

    # Check that secrets are NOT leaked in evidence
    assert "supersecretpassword" not in str(data)


def test_gateway_profile_stats_endpoint():
    """Test the POST /api/ai/gateway/profile-stats endpoint."""
    res = client.post(
        "/api/ai/gateway/profile-stats",
        json={
            "schema_name": "raw",
            "table_name": "users",
            "total_rows": 50,
            "column_stats": [
                {"name": "user_id", "uniqueness_ratio": 1.0, "non_null_count": 50, "is_datetime": False},
                {"name": "phone_number", "uniqueness_ratio": 0.8, "non_null_count": 45, "is_datetime": False},
            ],
        },
    )
    assert res.status_code == 200
    data = res.json()
    assert data["recommended_primary_key"] == "user_id"
    assert data["sample_available"] is False
    assert len(data["pii_flags"]) >= 1
