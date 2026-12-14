from app.compiler.dbt_compiler import _LAYER_SCHEMA, DBT_PROJECT_YML, compile_dbt_model
from app.bundle.schema import ModelSpec
from app.compiler.dbt_manifest_lineage import extract_dbt_lineage

def test_layer_schema_mapping():
    assert _LAYER_SCHEMA == {
        "staging": "staging",
        "dwh": "dwh",
        "mart": "mart",
    }

def test_compile_dbt_model_schemas():
    stg_spec = ModelSpec(layer="staging", sql="select 1 as id")
    sql, schema_yml = compile_dbt_model(stg_spec, "stg_test")
    assert "schema: staging" in schema_yml

    dwh_spec = ModelSpec(layer="dwh", sql="select 1 as id")
    sql, schema_yml = compile_dbt_model(dwh_spec, "dim_test")
    assert "schema: dwh" in schema_yml

    mart_spec = ModelSpec(layer="mart", sql="select 1 as id")
    sql, schema_yml = compile_dbt_model(mart_spec, "mart_test")
    assert "schema: mart" in schema_yml

def test_dbt_project_yml_4layer():
    assert "staging:" in DBT_PROJECT_YML
    assert "dwh:" in DBT_PROJECT_YML
    assert "mart:" in DBT_PROJECT_YML
    assert "intermediate:" not in DBT_PROJECT_YML
    assert "+persist_docs:" in DBT_PROJECT_YML
    assert "relation: true" in DBT_PROJECT_YML
    assert "columns: true" in DBT_PROJECT_YML

def test_compile_dbt_model_descriptions():
    import yaml
    spec = ModelSpec(
        layer="mart",
        sql="select 1 as id, 'north' as region",
        description="Regional sales mart summary table",
        columns={
            "id": {"description": "Primary order identification"},
            "region": "Sales territory code"
        }
    )
    sql, schema_yml = compile_dbt_model(spec, "mart_regional_sales")
    parsed = yaml.safe_load(schema_yml)
    model = parsed["models"][0]
    assert model["description"] == "Regional sales mart summary table"
    cols = {c["name"]: c for c in model["columns"]}
    assert cols["id"]["description"] == "Primary order identification"
    assert cols["region"]["description"] == "Sales territory code"

def test_manifest_lineage_normalization():
    manifest = {
        "nodes": {
            "model.archetype_dwh.int_orders": {
                "name": "int_orders",
                "resource_type": "model",
                "original_file_path": "models/intermediate/int_orders.sql",
                "depends_on": {"nodes": ["source.archetype_dwh.raw.orders"]},
            },
            "model.archetype_dwh.dim_customers": {
                "name": "dim_customers",
                "resource_type": "model",
                "original_file_path": "models/dimensions/dim_customers.sql",
                "depends_on": {"nodes": []},
            }
        },
        "sources": {
            "source.archetype_dwh.raw.orders": {
                "resource_type": "source",
                "source_name": "raw",
                "name": "orders",
            }
        }
    }
    lineage = extract_dbt_lineage(manifest)
    node_map = {n["id"]: n for n in lineage["nodes"]}
    assert node_map["int_orders"]["layer"] == "dwh"
    assert node_map["dim_customers"]["layer"] == "dwh"
