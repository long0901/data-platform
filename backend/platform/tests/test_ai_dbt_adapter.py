import pytest
from app.ai.adapters.base import DomainAssistantAdapter, get_domain_adapter
from app.ai.adapters.dbt_adapter import DbtAssistantAdapter
from app.ai.contracts import ProposedAction
from app.ai.gateway_router import (
    extract_dbt_spotlight_action,
    extract_dbt_preview_action,
    extract_dbt_prefill_action,
)


def test_dbt_adapter_protocol_compliance():
    adapter = DbtAssistantAdapter()
    assert isinstance(adapter, DomainAssistantAdapter)
    assert adapter.domain == "dbt"
    assert get_domain_adapter("dbt") is not None
    assert get_domain_adapter("transformation") is not None


def test_dbt_adapter_slash_command_list():
    adapter = DbtAssistantAdapter()
    mock_context = {
        "metadata": {
            "models": [
                {"name": "stg_orders", "layer": "staging", "materialized": "view"},
                {"name": "stg_customers", "layer": "staging", "materialized": "view"},
                {"name": "fct_orders", "layer": "dwh", "materialized": "table", "unique_key": "order_id"},
                {"name": "dim_customers", "layer": "dwh", "materialized": "table", "unique_key": "customer_id"},
                {"name": "mart_revenue_daily", "layer": "mart", "materialized": "view"},
            ]
        }
    }

    resp = adapter.resolve_command("/list", mock_context, lang="vi")
    assert resp is not None
    assert "Danh Mục Mô Hình Biến Đổi dbt" in resp
    assert "Staging Layer" in resp
    assert "DWH Layer" in resp
    assert "Mart Layer" in resp
    assert "`stg_orders`" in resp
    assert "`fct_orders`" in resp
    assert "`mart_revenue_daily`" in resp
    assert "intermediate" not in resp.lower()


def test_dbt_adapter_slash_command_info():
    adapter = DbtAssistantAdapter()
    mock_context = {
        "metadata": {
            "models": [
                {"name": "stg_orders", "layer": "staging", "materialized": "view", "path": "models/staging/stg_orders.sql"},
                {"name": "fct_orders", "layer": "dwh", "materialized": "incremental", "unique_key": "order_id", "path": "models/dwh/fct_orders.sql"},
            ]
        }
    }

    resp = adapter.resolve_command("/info fct_orders", mock_context, lang="vi")
    assert resp is not None
    assert "Chi Tiết Mô Hình dbt: `fct_orders`" in resp
    assert "DWH" in resp
    assert "incremental" in resp
    assert "order_id" in resp
    assert "Atomic upsert trên PostgreSQL" in resp

    # Test unknown model
    unknown_resp = adapter.resolve_command("/info non_existent_model", mock_context, lang="vi")
    assert unknown_resp is not None
    assert "Không tìm thấy model `non_existent_model`" in unknown_resp


def test_dbt_adapter_slash_command_preview_guardrail():
    adapter = DbtAssistantAdapter()
    mock_context = {
        "metadata": {
            "models": [{"name": "fct_orders", "layer": "dwh", "materialized": "table"}]
        }
    }

    resp = adapter.resolve_command("/preview fct_orders", mock_context, lang="vi")
    assert resp is not None
    assert "dbt show --limit 5" in resp
    assert "CẢNH BÁO CẤM KỴ" in resp
    assert "dbt --empty" in resp
    assert "XOÁ TRẮNG TOÀN BỘ DỮ LIỆU" in resp


def test_dbt_adapter_slash_command_create():
    adapter = DbtAssistantAdapter()
    mock_context = {"metadata": {"models": []}}

    resp = adapter.resolve_command("/create mart_sales_summary mart", mock_context, lang="vi")
    assert resp is not None
    assert "mart_sales_summary" in resp
    assert "MART" in resp
    assert "chuẩn 4-layer" in resp


def test_dbt_adapter_validate_action():
    adapter = DbtAssistantAdapter()

    # Spotlight action
    act_spotlight = ProposedAction(
        type="spotlight_model",
        model_name="fct_orders",
        target_tab="invalid_tab",
        requires_approval=False,
    )
    validated = adapter.validate_action(act_spotlight)
    assert validated.target_tab == "preview"

    # Preview action
    act_preview = ProposedAction(
        type="preview_model",
        model_name="fct_orders",
        requires_approval=False,
    )
    validated_prev = adapter.validate_action(act_preview)
    assert validated_prev.target_tab == "preview"

    # Prefill dbt model action
    act_prefill = ProposedAction(
        type="prefill_dbt_model",
        model_name="test_model",
        form_payload={"name": "test_model", "layer": "invalid_intermediate"},
        requires_approval=True,
    )
    validated_pf = adapter.validate_action(act_prefill)
    assert validated_pf.form_payload["layer"] == "staging"


def test_dbt_gateway_action_extractors():
    mock_context = {
        "metadata": {
            "models": [
                {"name": "stg_orders", "layer": "staging"},
                {"name": "fct_orders", "layer": "dwh"},
                {"name": "mart_finance", "layer": "mart"},
            ]
        }
    }

    # Spotlight
    spot = extract_dbt_spotlight_action("/info fct_orders", mock_context)
    assert spot is not None
    assert spot.type == "spotlight_model"
    assert spot.model_name == "fct_orders"
    assert spot.requires_approval is False

    # Preview
    prev = extract_dbt_preview_action("/preview stg_orders", mock_context)
    assert prev is not None
    assert prev.type == "preview_model"
    assert prev.model_name == "stg_orders"
    assert prev.form_payload["limit"] == 5

    # Prefill
    pf = extract_dbt_prefill_action("/create mart_churn mart", mock_context)
    assert pf is not None
    assert pf.type == "prefill_dbt_model"
    assert pf.form_payload["name"] == "mart_churn"
    assert pf.form_payload["layer"] == "mart"
    assert pf.form_payload["materialized"] == "view"
