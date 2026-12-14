import pytest
from app.bundle.schema import ModelSpec, ResourceDoc, DocMetadata, WorkspaceDoc
from app.bundle.validator import validate_workspace, collect_workspace_warnings

def test_model_spec_supports_rls_flag():
    m = ModelSpec(layer="dwh", sql="select 1 as entity_code", rls=True)
    assert m.rls is True

def test_model_spec_default_rls_is_false():
    m = ModelSpec(layer="staging", sql="select 1")
    assert m.rls is False

def test_validator_warns_if_rls_on_staging():
    doc = ResourceDoc(
        kind="dbt_model",
        version=1,
        path="models/staging/stg_test.yaml",
        metadata=DocMetadata(name="stg_test"),
        spec={"layer": "staging", "sql": "select 1", "rls": True}
    )
    ws = WorkspaceDoc(resources=[doc])
    warnings = collect_workspace_warnings(ws)
    assert any("RLS" in w for w in warnings)

def test_validator_no_warning_when_rls_on_dwh():
    doc = ResourceDoc(
        kind="dbt_model",
        version=1,
        path="models/dwh/fact_test.yaml",
        metadata=DocMetadata(name="fact_test"),
        spec={"layer": "dwh", "sql": "select 1 as entity_code", "rls": True}
    )
    ws = WorkspaceDoc(resources=[doc])
    warnings = collect_workspace_warnings(ws)
    assert not any("RLS" in w for w in warnings)
