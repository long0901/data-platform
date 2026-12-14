import yaml
from app.compiler.dbt_compiler import compile_dbt_model
from app.bundle.schema import ModelSpec

def test_compile_dbt_model_incremental():
    spec = ModelSpec(
        layer="dwh",
        materialized="incremental",
        unique_key="order_id",
        incremental_strategy="merge",
        on_schema_change="append_new_columns",
        sql="select * from {{ ref('stg_sales') }}",
        tests={
            "order_id": ["not_null", "unique"],
            "status": [{"accepted_values": {"values": ["completed", "pending"]}}]
        },
        columns={
            "order_id": {"description": "Primary Key of the order"},
            "revenue": {"description": "Total revenue in VND"}
        }
    )
    sql, schema_yml = compile_dbt_model(spec, "fact_orders")
    
    data = yaml.safe_load(schema_yml)
    assert len(data["models"]) == 1
    model_cfg = data["models"][0]["config"]
    assert model_cfg["materialized"] == "incremental"
    assert model_cfg["unique_key"] == "order_id"
    assert model_cfg["incremental_strategy"] == "merge"
    assert model_cfg["on_schema_change"] == "append_new_columns"
    assert model_cfg["schema"] == "dwh"
    
    cols = {c["name"]: c for c in data["models"][0]["columns"]}
    assert "order_id" in cols
    assert cols["order_id"]["description"] == "Primary Key of the order"
    order_tests = cols["order_id"].get("data_tests") or cols["order_id"].get("tests") or []
    assert "not_null" in order_tests
    assert "unique" in order_tests
    status_tests = cols["status"].get("data_tests") or cols["status"].get("tests")
    assert status_tests == [{"accepted_values": {"arguments": {"values": ["completed", "pending"]}}}]
    assert cols["revenue"]["description"] == "Total revenue in VND"
