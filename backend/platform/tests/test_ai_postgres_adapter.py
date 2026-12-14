import pytest
from app.ai.adapters.base import DomainAssistantAdapter, get_domain_adapter
from app.ai.adapters.postgres_adapter import PostgresAssistantAdapter
from app.ai.contracts import ProposedAction
from app.ai.gateway_router import (
    extract_pg_spotlight_action,
    extract_pg_bloat_action,
    extract_pg_vacuum_action,
    extract_pg_prefill_action,
)


def test_postgres_adapter_protocol_compliance():
    adapter = PostgresAssistantAdapter()
    assert isinstance(adapter, DomainAssistantAdapter)
    assert adapter.domain == "postgres"
    assert get_domain_adapter("postgres") is not None
    assert get_domain_adapter("database") is not None
    assert get_domain_adapter("explorer") is not None


def test_postgres_adapter_slash_command_list():
    adapter = PostgresAssistantAdapter()
    mock_context = {
        "metadata": {
            "schemas": [
                {"name": "raw", "owner": "dlt_user"},
                {"name": "staging", "owner": "dbt_user"},
                {"name": "dwh", "owner": "dbt_user"},
                {"name": "mart", "owner": "dbt_user"},
            ],
            "tables": [
                {"schema": "raw", "name": "customers", "type": "table", "row_estimate": 1000},
                {"schema": "staging", "name": "stg_customers", "type": "view", "row_estimate": 1000},
                {"schema": "dwh", "name": "dim_customers", "type": "table", "row_estimate": 1000},
            ]
        }
    }

    # 1. /list schemas
    resp_schemas = adapter.resolve_command("/list", mock_context, lang="vi")
    assert resp_schemas is not None
    assert "Danh Mục Phân Tầng Schemas PostgreSQL" in resp_schemas
    assert "raw" in resp_schemas
    assert "staging" in resp_schemas
    assert "dwh" in resp_schemas
    assert "mart" in resp_schemas

    # 2. /list raw
    resp_raw = adapter.resolve_command("/list raw", mock_context, lang="vi")
    assert resp_raw is not None
    assert "Danh Sách Quan Hệ Trong Schema: `raw`" in resp_raw
    assert "raw.customers" in resp_raw


def test_postgres_adapter_slash_command_info():
    adapter = PostgresAssistantAdapter()
    mock_context = {
        "metadata": {
            "tables": [
                {
                    "schema": "raw",
                    "name": "customers",
                    "type": "table",
                    "owner": "dlt_user",
                    "row_estimate": 25000,
                    "total_size_bytes": 10485760,  # 10 MB
                }
            ]
        }
    }

    resp = adapter.resolve_command("/info raw.customers", mock_context, lang="vi")
    assert resp is not None
    assert "Chi Tiết Quan Hệ Database: `raw.customers`" in resp
    assert "25,000" in resp
    assert "rows" in resp
    assert "10.00 MB" in resp
    assert "dlt_user" in resp
    assert "Focus Table / View" in resp

    # Test unknown table
    unknown = adapter.resolve_command("/info raw.phantom_table", mock_context, lang="vi")
    assert unknown is not None
    assert "Không tìm thấy bảng/view `raw.phantom_table`" in unknown


def test_postgres_adapter_slash_command_bloat():
    adapter = PostgresAssistantAdapter()
    mock_context = {
        "metadata": {
            "tables": [
                {
                    "schema": "raw",
                    "name": "orders",
                    "live_tuples": 50000,
                    "dead_tuples": 8500,
                    "dead_tuple_pct": 14.53,
                },
                {
                    "schema": "raw",
                    "name": "customers",
                    "live_tuples": 20000,
                    "dead_tuples": 200,
                    "dead_tuple_pct": 0.99,
                },
            ]
        }
    }

    resp = adapter.resolve_command("/bloat", mock_context, lang="vi")
    assert resp is not None
    assert "Kiểm Tra Dead Tuples & Độ Phình Bảng" in resp
    assert "raw.orders" in resp
    assert "8,500 dead tuples" in resp
    assert "14.53% bloat" in resp
    assert "VACUUM (ANALYZE)" in resp


def test_postgres_adapter_slash_command_vacuum_guardrail():
    adapter = PostgresAssistantAdapter()
    mock_context = {
        "metadata": {
            "tables": [{"schema": "raw", "name": "orders"}]
        }
    }

    resp = adapter.resolve_command("/vacuum raw.orders", mock_context, lang="vi")
    assert resp is not None
    assert "VACUUM (ANALYZE) raw.orders;" in resp
    assert "CẢNH BÁO CẤM KỴ" in resp
    assert "TUYỆT ĐỐI KHÔNG" in resp
    assert "VACUUM FULL raw.orders;" in resp
    assert "ACCESS EXCLUSIVE" in resp


def test_postgres_adapter_slash_command_create():
    adapter = PostgresAssistantAdapter()
    mock_context = {"metadata": {"tables": []}}

    resp = adapter.resolve_command("/create raw audit_log", mock_context, lang="vi")
    assert resp is not None
    assert "Khởi Tạo Bảng Mới Trong Schema `raw`" in resp
    assert "audit_log" in resp
    assert "Pre-fill Table Form" in resp


def test_postgres_adapter_validate_action():
    adapter = PostgresAssistantAdapter()

    # Spotlight
    act_spotlight = ProposedAction(
        type="spotlight_pg_relation",
        relation_name="raw.customers",
        target_tab="invalid_tab",
        requires_approval=True,
    )
    val_spot = adapter.validate_action(act_spotlight)
    assert val_spot.target_tab == "overview"
    assert val_spot.requires_approval is False

    # Bloat
    act_bloat = ProposedAction(
        type="inspect_pg_bloat",
        relation_name="raw.orders",
        requires_approval=True,
    )
    val_bloat = adapter.validate_action(act_bloat)
    assert val_bloat.target_tab == "overview"
    assert val_bloat.requires_approval is False

    # Vacuum
    act_vac = ProposedAction(
        type="recommend_pg_vacuum",
        relation_name="raw.orders",
        requires_approval=False,
    )
    val_vac = adapter.validate_action(act_vac)
    assert val_vac.target_tab == "overview"
    assert val_vac.requires_approval is True

    # Prefill
    act_prefill = ProposedAction(
        type="prefill_pg_table_form",
        relation_name="raw.new_table",
        requires_approval=False,
    )
    val_pf = adapter.validate_action(act_prefill)
    assert val_pf.target_tab == "schema"
    assert val_pf.requires_approval is True


def test_postgres_gateway_action_extractors():
    mock_context = {
        "metadata": {
            "tables": [
                {"schema": "raw", "name": "customers"},
                {"schema": "raw", "name": "orders"},
                {"schema": "dwh", "name": "fct_orders"},
            ]
        }
    }

    # 1. Spotlight overview
    spot = extract_pg_spotlight_action("/info raw.customers", mock_context)
    assert spot is not None
    assert spot.type == "spotlight_pg_relation"
    assert spot.relation_name == "raw.customers"
    assert spot.schema_name == "raw"
    assert spot.table_name == "customers"
    assert spot.target_tab == "overview"

    # 2. Spotlight DDL
    spot_ddl = extract_pg_spotlight_action("xem cấu trúc ddl bảng raw.customers", mock_context)
    assert spot_ddl is not None
    assert spot_ddl.target_tab == "ddl"

    # 3. Bloat inspection
    bloat = extract_pg_bloat_action("/bloat", mock_context)
    assert bloat is not None
    assert bloat.type == "inspect_pg_bloat"

    # 4. Vacuum recommendation
    vac = extract_pg_vacuum_action("/vacuum raw.orders", mock_context)
    assert vac is not None
    assert vac.type == "recommend_pg_vacuum"
    assert vac.relation_name == "raw.orders"
    assert vac.requires_approval is True
    assert "VACUUM (ANALYZE) raw.orders;" in vac.form_payload["command"]

    # 5. Prefill table form
    pf = extract_pg_prefill_action("/create staging stg_leads", mock_context)
    assert pf is not None
    assert pf.type == "prefill_pg_table_form"
    assert pf.schema_name == "staging"
    assert pf.table_name == "stg_leads"
    assert pf.requires_approval is True


def test_postgres_adapter_metadata_only_guarantee():
    adapter = PostgresAssistantAdapter()
    queried = adapter.get_queried_tables({})
    assert "pg_class" in queried
    assert "pg_namespace" in queried
    assert "pg_stat_user_tables" in queried
    # Zero raw data tables
    assert "raw.customers" not in queried
    assert "dwh.fct_orders" not in queried
