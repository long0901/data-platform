import pytest
from unittest.mock import patch, MagicMock

from app.ai.profiler import PlatformDataProfiler, ColumnProfileSummary
from app.ai.context_broker import ContextBroker


def test_platform_profiler_computes_metadata_without_raw_rows():
    cols = [
        {"name": "order_id", "data_type": "integer", "non_null_count": 100, "distinct_count": 100},
        {"name": "customer_email", "data_type": "text", "non_null_count": 95, "distinct_count": 80, "sample_values": ["test@company.com"]},
        {"name": "updated_at", "data_type": "timestamp", "non_null_count": 100, "distinct_count": 90, "sample_values": ["2026-09-01T10:00:00Z"]},
        {"name": "amount", "data_type": "numeric", "non_null_count": 100, "distinct_count": 45},
    ]

    profile = PlatformDataProfiler.profile_from_column_stats(
        schema_name="raw",
        table_name="orders",
        total_rows=100,
        column_stats=cols,
    )

    assert profile.table_name == "orders"
    assert profile.schema_name == "raw"
    assert profile.total_rows == 100
    assert profile.sample_available is False
    assert profile.recommended_primary_key == "order_id"
    assert profile.recommended_cursor == "updated_at"
    assert profile.recommended_disposition == "merge"
    assert len(profile.pii_flags) == 1
    assert profile.pii_flags[0]["column"] == "customer_email"
    assert profile.pii_flags[0]["pii_type"] == "email"

    # Strict assertion: no row dictionaries or raw rows exist in the profile object
    profile_dict = profile.model_dump()
    assert "rows" not in profile_dict
    assert "sample_rows" not in profile_dict


def test_context_broker_resolves_metadata_only_for_workspace_domain():
    with patch("app.store.get_workspace_docs") as mock_docs:
        mock_res = MagicMock()
        mock_res.kind = "model"
        mock_res.name = "stg_customers"
        mock_res.metadata = {"name": "stg_customers", "description": "Staging customers"}
        mock_res.spec = {"layer": "staging", "materialized": "view"}
        mock_docs.return_value = [mock_res]

        ctx = ContextBroker.resolve_context(domain="workspace", entity_id=None)
        assert ctx["domain"] == "workspace"
        assert "models" in ctx["metadata"]
        assert ctx["metadata"]["models"][0]["name"] == "stg_customers"
        assert ctx["metadata"]["models"][0]["layer"] == "staging"
        # Zero raw data rows
        assert "rows" not in ctx["metadata"]


def test_context_broker_redacts_sensitive_info():
    dirty_text = "Task failed: user:secretPassWord@db:5432 with token Bearer secretToken12345"
    sanitized = ContextBroker.sanitize_context_text(dirty_text)
    assert "secretPassWord" not in sanitized
    assert "secretToken12345" not in sanitized
    assert "***" in sanitized


def test_context_broker_eliminates_silent_mock_fallback_on_db_failure():
    """Verifies that when database query fails, context broker reports degraded mode and does NOT inject synthetic mock roles."""
    with patch("app.access_governance.AccessGovernanceService.get_access_overview", side_effect=Exception("Database connection timeout")):
        ctx = ContextBroker.resolve_context(domain="access", entity_id=None)
        
        # Explicit degraded status
        assert ctx["data_access_mode"] == "degraded"
        assert ctx["metadata"].get("context_status") == "unavailable"
        assert "Database connection timeout" in ctx["metadata"].get("context_error", "")
        
        # Must NOT inject synthetic mock roles into evidence
        assert ctx["metadata"].get("roles_list") == []
        assert ctx["metadata"].get("permissions_matrix") == []
        assert ctx["metadata"].get("posture") == {}

