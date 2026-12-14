from app.catalog import PROTECTED_SCHEMAS, SCHEMA_LAYER_ORDER, HIDDEN_SCHEMAS

def test_protected_schemas_excludes_intermediate():
    assert "intermediate" not in PROTECTED_SCHEMAS
    assert "raw" in PROTECTED_SCHEMAS
    assert "raw_smoke" in PROTECTED_SCHEMAS
    assert "staging" in PROTECTED_SCHEMAS
    assert "dwh" in PROTECTED_SCHEMAS
    assert "mart" in PROTECTED_SCHEMAS

def test_hidden_schemas():
    assert "raw_staging" in HIDDEN_SCHEMAS
    assert "raw_smoke" not in HIDDEN_SCHEMAS
    assert "raw_smoke_staging" in HIDDEN_SCHEMAS

def test_schema_layer_order():
    assert "intermediate" not in SCHEMA_LAYER_ORDER
    assert SCHEMA_LAYER_ORDER["raw"] < SCHEMA_LAYER_ORDER["raw_smoke"] < SCHEMA_LAYER_ORDER["staging"]
    assert SCHEMA_LAYER_ORDER["staging"] < SCHEMA_LAYER_ORDER["dwh"]
    assert SCHEMA_LAYER_ORDER["dwh"] < SCHEMA_LAYER_ORDER["mart"]
