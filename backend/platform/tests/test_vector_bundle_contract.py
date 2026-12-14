import yaml
import pytest
from app.bundle.schema import WorkspaceDoc, ResourceDoc, VectorProfileSpec
from app.bundle.validator import validate_workspace, collect_workspace_warnings
from app.compiler import compile_workspace


def test_vector_profile_validation_success():
    entries = {
        "system.yaml": yaml.safe_dump({"kind": "system", "version": 1, "metadata": {"name": "ws"}, "spec": {}}).encode("utf-8"),
        "vectors/mart_sales.yaml": yaml.safe_dump({
            "kind": "vector_profile",
            "version": 1,
            "metadata": {"name": "mart_sales", "description": "Vector profile for sales"},
            "spec": {
                "mode": "inline",
                "relation": "mart.sales",
                "primary_key": "id",
                "embedding_column": "embedding",
                "content_columns": ["product_name", "category"],
                "dimensions": 1536,
                "distance_metric": "cosine",
                "index": {"method": "hnsw", "options": {"m": 16, "ef_construction": 64}},
                "sync": {"strategy": "incremental", "content_hash_column": "embedding_content_hash"},
            }
        }).encode("utf-8"),
    }
    ws = WorkspaceDoc.load_from_entries(entries)
    errors = validate_workspace(ws)
    assert errors == []

    compiled = compile_workspace(ws, entries=entries)
    assert "vectors/mart_sales.json" in compiled
    import json
    data = json.loads(compiled["vectors/mart_sales.json"])
    assert data["slug"] == "mart_sales"
    assert data["migration_intent"]["schema"] == "mart"
    assert data["migration_intent"]["table"] == "sales"
    assert data["migration_intent"]["dimensions"] == 1536
    assert data["migration_intent"]["distance_metric"] == "cosine"


def test_vector_profile_dimension_validation_rules():
    # 1. Dimension > 2000 on vector + hnsw should fail
    entries = {
        "system.yaml": yaml.safe_dump({"kind": "system", "version": 1, "metadata": {"name": "ws"}, "spec": {}}).encode("utf-8"),
        "vectors/large.yaml": yaml.safe_dump({
            "kind": "vector_profile",
            "version": 1,
            "metadata": {"name": "large", "description": "Large vector"},
            "spec": {
                "relation": "mart.sales",
                "content_columns": ["desc"],
                "dimensions": 3072,
                "vector_type": "vector",
                "index": {"method": "hnsw"},
            }
        }).encode("utf-8"),
    }
    ws = WorkspaceDoc.load_from_entries(entries)
    errors = validate_workspace(ws)
    assert any("vượt quá giới hạn 2000" in e for e in errors)

    # 2. Dimension 3072 on halfvec + hnsw should PASS
    entries["vectors/large.yaml"] = yaml.safe_dump({
        "kind": "vector_profile",
        "version": 1,
        "metadata": {"name": "large", "description": "Large vector"},
        "spec": {
            "relation": "mart.sales",
            "content_columns": ["desc"],
            "dimensions": 3072,
            "vector_type": "halfvec",
            "index": {"method": "hnsw"},
        }
    }).encode("utf-8")
    ws2 = WorkspaceDoc.load_from_entries(entries)
    errors2 = validate_workspace(ws2)
    assert errors2 == []


def test_vector_profile_dbt_model_warning():
    entries = {
        "system.yaml": yaml.safe_dump({"kind": "system", "version": 1, "metadata": {"name": "ws"}, "spec": {}}).encode("utf-8"),
        "models/mart_sales.yaml": yaml.safe_dump({
            "kind": "dbt_model",
            "version": 1,
            "metadata": {"name": "mart_sales"},
            "spec": {
                "schema_name": "mart",
                "table_name": "sales",
                "materialized": "table",
                "sql": "SELECT 1 AS id, 'phone' AS product_name",
            }
        }).encode("utf-8"),
        "vectors/mart_sales.yaml": yaml.safe_dump({
            "kind": "vector_profile",
            "version": 1,
            "metadata": {"name": "mart_sales"},
            "spec": {
                "mode": "inline",
                "relation": "mart.sales",
                "content_columns": ["product_name"],
            }
        }).encode("utf-8"),
    }
    ws = WorkspaceDoc.load_from_entries(entries)
    warnings = collect_workspace_warnings(ws)
    assert any("quản lý bởi dbt model 'mart_sales' (materialized: table)" in w for w in warnings)


def test_vector_profile_endpoints_and_migration(monkeypatch):
    from fastapi.testclient import TestClient
    from app.main import app
    from app.api import check_token
    from app.bundle.schema import ResourceDoc
    from app import store
    from app.apply_engine import apply_vector_profile_migrations
    from app.catalog import get_connection

    monkeypatch.setitem(app.dependency_overrides, check_token, lambda: None)
    client = TestClient(app)

    # 1. Mock workspace docs with a profile
    doc = ResourceDoc(
        kind="vector_profile",
        version=1,
        name="test_live_profile",
        metadata={"name": "test_live_profile", "description": "Test profile for live integration"},
        spec={
            "mode": "inline",
            "relation": "ai.schema_metadata_embeddings",
            "primary_key": "id",
            "embedding_column": "embedding",
            "dimensions": 1536,
            "distance_metric": "cosine",
            "index": {"method": "hnsw"},
        }
    )
    monkeypatch.setattr(store, "get_workspace_docs", lambda: [doc])

    # 2. Test GET /api/vectors/profiles/test_live_profile
    resp = client.get("/api/vectors/profiles/test_live_profile")
    assert resp.status_code == 200
    data = resp.json()
    assert data["slug"] == "test_live_profile"
    assert data["spec"]["relation"] == "ai.schema_metadata_embeddings"

    # 3. Test apply_vector_profile_migrations on existing table
    with get_connection() as conn:
        ws_mock = WorkspaceDoc(resources=[doc])
        # Table already has column and index, so ddl_executed should be idempotent (empty or safe)
        ddl = apply_vector_profile_migrations(ws_mock, conn)
        assert isinstance(ddl, list)


def test_search_relation_index_acceleration_and_warning():
    from app.catalog import get_connection
    from app.ai.vector_service import VectorSearchService

    search_svc = VectorSearchService()
    with get_connection() as conn:
        res = search_svc.search_relation(
            conn=conn,
            relation_schema="ai",
            relation_name="schema_metadata_embeddings",
            embedding_column="embedding",
            id_column="id",
            content_columns=["content"],
            query="sales data table",
            top_k=2,
            distance_metric="cosine",
        )
        assert "results" in res
        assert "index_accelerated" in res
        assert res["index_accelerated"] is True  # idx_schema_embeddings_hnsw exists with vector_cosine_ops!

        # Now search with L2 metric (which doesn't match the cosine index)
        res_l2 = search_svc.search_relation(
            conn=conn,
            relation_schema="ai",
            relation_name="schema_metadata_embeddings",
            embedding_column="embedding",
            id_column="id",
            content_columns=["content"],
            query="sales data table",
            top_k=2,
            distance_metric="l2",
        )
        assert res_l2["index_accelerated"] is False
        assert "exact scan used" in res_l2["index_warning"] or "Falling back" in res_l2["index_warning"]
