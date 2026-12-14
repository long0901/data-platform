import pytest
import yaml
from app.bundle.schema import ModelSpec, IndexSpec
from app.compiler.dbt_compiler import compile_dbt_model


def test_model_spec_indexes_schema():
    spec = ModelSpec(
        layer="facts",
        sql="select 1 as id, '2026-08-19' as updated_at",
        indexes=[
            IndexSpec(columns=["updated_at"]),
            IndexSpec(columns=["id"], unique=True, type="btree"),
        ],
    )
    assert len(spec.indexes) == 2
    assert spec.indexes[0].columns == ["updated_at"]
    assert spec.indexes[0].unique is False
    assert spec.indexes[0].type == "btree"
    assert spec.indexes[1].columns == ["id"]
    assert spec.indexes[1].unique is True


def test_compile_dbt_model_with_indexes():
    spec = ModelSpec(
        layer="facts",
        sql="select 1 as id, '2026-08-19' as updated_at",
        indexes=[
            IndexSpec(columns=["updated_at"]),
            IndexSpec(columns=["id", "updated_at"], unique=True),
        ],
    )
    sql_out, yml_out = compile_dbt_model(spec, "fact_test")
    parsed_yml = yaml.safe_load(yml_out)
    model_cfg = parsed_yml["models"][0]["config"]
    assert "indexes" in model_cfg
    assert len(model_cfg["indexes"]) == 2
    assert model_cfg["indexes"][0] == {"columns": ["updated_at"], "type": "btree", "unique": False}
    assert model_cfg["indexes"][1] == {"columns": ["id", "updated_at"], "type": "btree", "unique": True}


def test_compile_dbt_model_without_indexes_omits_key():
    spec = ModelSpec(
        layer="dimensions",
        sql="select 1 as id",
    )
    sql_out, yml_out = compile_dbt_model(spec, "dim_test")
    parsed_yml = yaml.safe_load(yml_out)
    model_cfg = parsed_yml["models"][0]["config"]
    assert "indexes" not in model_cfg


def test_validator_rejects_empty_index_columns():
    from app.bundle.validator import validate_workspace
    from app.bundle.schema import WorkspaceDoc, ResourceDoc, SystemSpec, DocMetadata

    doc = WorkspaceDoc(
        system=SystemSpec(name="test"),
        resources=[
            ResourceDoc(
                kind="dbt_model",
                version=1,
                metadata=DocMetadata(name="fact_invalid"),
                path="models/facts/fact_invalid.yaml",
                spec={
                    "layer": "facts",
                    "sql": "select 1 as id",
                    "indexes": [{"columns": []}],
                },
            )
        ],
    )
    errors = validate_workspace(doc)
    assert any("columns" in err.lower() for err in errors)


def test_validator_rejects_invalid_index_type():
    from app.bundle.validator import validate_workspace
    from app.bundle.schema import WorkspaceDoc, ResourceDoc, SystemSpec, DocMetadata

    doc = WorkspaceDoc(
        system=SystemSpec(name="test"),
        resources=[
            ResourceDoc(
                kind="dbt_model",
                version=1,
                metadata=DocMetadata(name="fact_invalid_type"),
                path="models/facts/fact_invalid_type.yaml",
                spec={
                    "layer": "facts",
                    "sql": "select 1 as id",
                    "indexes": [{"columns": ["id"], "type": "invalid_type"}],
                },
            )
        ],
    )
    errors = validate_workspace(doc)
    assert any("type" in err.lower() for err in errors)


def test_validator_warns_on_view_layer_with_indexes():
    from app.bundle.validator import collect_workspace_warnings
    from app.bundle.schema import WorkspaceDoc, ResourceDoc, SystemSpec, DocMetadata

    doc = WorkspaceDoc(
        system=SystemSpec(name="test"),
        resources=[
            ResourceDoc(
                kind="dbt_model",
                version=1,
                metadata=DocMetadata(name="stg_warning"),
                path="models/staging/stg_warning.yaml",
                spec={
                    "layer": "staging",
                    "sql": "select 1 as id",
                    "indexes": [{"columns": ["id"]}],
                },
            )
        ],
    )
    warnings = collect_workspace_warnings(doc)
    assert any("staging" in w.lower() or "view" in w.lower() for w in warnings)
