from app.bundle.schema import ModelSpec
from app.compiler.dbt_compiler import compile_dbt_model

def test_compile_dbt_model_without_rls():
    spec = ModelSpec(layer="dwh", sql="select 1 as entity_code", materialized="table", rls=False)
    sql, schema_yml = compile_dbt_model(spec, "dim_test")
    assert "ROW LEVEL SECURITY" not in schema_yml
    assert "p_entity_isolation" not in schema_yml

def test_compile_dbt_model_with_rls_generates_post_hooks():
    spec = ModelSpec(layer="dwh", sql="select 1 as entity_code", materialized="table", rls=True)
    sql, schema_yml = compile_dbt_model(spec, "fact_test")
    assert "ENABLE ROW LEVEL SECURITY" in schema_yml
    assert "CREATE POLICY p_entity_isolation" in schema_yml
    assert "dwh.get_current_user_entities()" in schema_yml

def test_compile_dbt_model_rls_on_staging_does_not_generate_post_hooks():
    spec = ModelSpec(layer="staging", sql="select 1 as entity_code", materialized="view", rls=True)
    sql, schema_yml = compile_dbt_model(spec, "stg_test")
    assert "ENABLE ROW LEVEL SECURITY" not in schema_yml
