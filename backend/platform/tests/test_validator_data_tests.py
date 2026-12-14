"""Unit tests for dbt model data tests validation in validator.py."""
import pytest
from app.bundle.schema import ResourceDoc, WorkspaceDoc
from app.bundle.validator import validate_workspace, collect_workspace_warnings


def _make_ws_with_model(spec: dict, name: str = "stg_orders") -> WorkspaceDoc:
    return WorkspaceDoc(
        system={"kind": "system", "version": 1, "metadata": {"name": "ws"}, "spec": {}},
        resources=[
            ResourceDoc(
                kind="dbt_model",
                path=f"transformation/{name}.yaml",
                metadata={"name": name},
                spec=spec,
            )
        ],
    )


def test_validator_accepts_valid_data_tests():
    spec = {
        "layer": "staging",
        "materialized": "view",
        "sql": "select 1 as id, 'completed' as status, 'POS' as channel",
        "tests": {
            "id": ["not_null", "unique"],
            "status": [
                {"accepted_values": {"values": ["completed", "cancelled"]}}
            ],
            "channel": [
                {"relationships": {"to": "ref('dim_stores')", "field": "store_id"}}
            ],
        },
    }
    ws = _make_ws_with_model(spec)
    errors = validate_workspace(ws)
    assert errors == []


def test_validator_detects_test_name_typo():
    spec = {
        "layer": "staging",
        "materialized": "view",
        "sql": "select 1 as id",
        "tests": {
            "id": ["unqiue", "not_nul"],
        },
    }
    ws = _make_ws_with_model(spec)
    errors = validate_workspace(ws)
    assert len(errors) == 2
    assert "sai chính tả — gợi ý: 'unique'" in errors[0]
    assert "sai chính tả — gợi ý: 'not_null'" in errors[1]


def test_validator_rejects_accepted_values_without_values_list():
    spec = {
        "layer": "staging",
        "materialized": "view",
        "sql": "select 1 as id, 'A' as status",
        "tests": {
            "status": [{"accepted_values": {"values": []}}],
        },
    }
    ws = _make_ws_with_model(spec)
    errors = validate_workspace(ws)
    assert any("yêu cầu argument 'values' là danh sách không rỗng" in e for e in errors)


def test_validator_rejects_relationships_missing_to_or_field():
    spec = {
        "layer": "dwh",
        "materialized": "table",
        "sql": "select 1 as store_id",
        "tests": {
            "store_id": [{"relationships": {"to": "dim_stores"}}],
        },
    }
    ws = _make_ws_with_model(spec)
    errors = validate_workspace(ws)
    assert any("yêu cầu argument 'field'" in e for e in errors)


def test_validator_warns_when_staging_model_lacks_tests():
    spec = {
        "layer": "staging",
        "materialized": "view",
        "sql": "select 1 as id",
    }
    ws = _make_ws_with_model(spec)
    warnings = collect_workspace_warnings(ws)
    assert any("chưa có data tests nào" in w for w in warnings)
