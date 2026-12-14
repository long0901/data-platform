"""Tests for Pgvector Hybrid Control Plane, Vector Collections, and Search Service."""
import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.api import check_token
from app.catalog import get_connection, list_indexes, get_vector_summary
from app.ai.vector_service import (
    VectorCollectionRepository,
    VectorSearchService,
    EmbeddingSyncService,
)

@pytest.fixture(autouse=True)
def override_auth():
    app.dependency_overrides[check_token] = lambda: None
    yield
    app.dependency_overrides.pop(check_token, None)

client = TestClient(app)



def test_vector_collections_repository():
    """Verify registry queries list enabled collections."""
    with get_connection() as conn:
        collections = VectorCollectionRepository.list_collections(conn)
        assert len(collections) >= 1
        slugs = [c["slug"] for c in collections]
        assert "schema-metadata" in slugs

        schema_col = VectorCollectionRepository.get_collection(conn, "schema-metadata")
        assert schema_col is not None
        assert schema_col["dimensions"] == 1536
        assert schema_col["distance_metric"] == "cosine"
        assert schema_col["relation_name"] == "schema_metadata_embeddings"


def test_embedding_sync_and_search_flow():
    """Verify idempotent sync and cosine similarity search."""
    sample_items = [
        {
            "name": "mart.mart_sales_summary",
            "type": "dbt_model",
            "layer": "mart",
            "description": "Daily sales aggregate by legal entity and revenue metrics",
            "columns": [{"name": "entity_code", "type": "varchar"}, {"name": "revenue", "type": "numeric"}],
        },
        {
            "name": "dwh.dim_customers",
            "type": "dbt_model",
            "layer": "dwh",
            "description": "Customer dimension with master profile and contact info",
            "columns": [{"name": "customer_id", "type": "integer"}, {"name": "email", "type": "varchar"}],
        },
    ]

    with get_connection() as conn:
        sync_svc = EmbeddingSyncService()
        sync_res = sync_svc.sync_collection(conn, "schema-metadata", sample_items)
        assert sync_res["status"] == "success"
        assert sync_res["scanned"] == 2
        assert sync_res["upserted"] >= 0

        # Run again to verify idempotency (skipped count should match)
        sync_res2 = sync_svc.sync_collection(conn, "schema-metadata", sample_items)
        assert sync_res2["status"] == "success"
        assert sync_res2["skipped"] == 2

        # Search
        search_svc = VectorSearchService()
        res = search_svc.search(conn, "schema-metadata", "sales and revenue metrics", top_k=2)
        assert res["collection_slug"] == "schema-metadata"
        assert len(res["results"]) > 0
        top_match = res["results"][0]
        assert top_match["score"] >= 0.0
        assert "source_relation" in top_match


def test_vector_api_endpoints():
    """Verify FastAPI routes /api/vectors/*."""
    # List collections
    resp = client.get("/api/vectors/collections")
    assert resp.status_code == 200
    data = resp.json()
    assert "items" in data
    assert len(data["items"]) >= 1

    # Get single collection
    resp2 = client.get("/api/vectors/collections/schema-metadata")
    assert resp2.status_code == 200
    col = resp2.json()
    assert col["slug"] == "schema-metadata"

    # Search
    resp3 = client.post("/api/vectors/search", json={
        "collection_slug": "schema-metadata",
        "query": "revenue aggregate by entity",
        "top_k": 3,
    })
    assert resp3.status_code == 200
    search_data = resp3.json()
    assert "results" in search_data
    assert search_data["dimensions"] == 1536

    # Sync runs history
    resp4 = client.get("/api/vectors/collections/schema-metadata/sync-runs")
    assert resp4.status_code == 200
    runs = resp4.json()
    assert "items" in runs


def test_catalog_index_and_vector_summary():
    """Verify PostgreSQL catalog returns HNSW index and vector summary."""
    indexes = list_indexes("ai", "schema_metadata_embeddings")
    assert len(indexes) >= 1
    idx_names = [i["name"] for i in indexes]
    assert "idx_schema_embeddings_hnsw" in idx_names

    hnsw_idx = next(i for i in indexes if i["name"] == "idx_schema_embeddings_hnsw")
    assert hnsw_idx["access_method"] == "hnsw"

    # Vector summary
    summary = get_vector_summary("ai", "schema_metadata_embeddings", "embedding")
    assert summary["has_data"] is True
    assert summary["dimensions"] == 1536
    assert len(summary["sample_head"]) > 0
    assert summary["l2_norm"] is not None


def test_discovered_relations_and_wizard_plan():
    """Verify discovery of catalog tables and generation of declarative vector profile bundle."""
    # 1. Discovered
    resp = client.get("/api/vectors/discovered")
    assert resp.status_code == 200
    data = resp.json()
    assert "items" in data
    assert len(data["items"]) >= 1

    # 2. Wizard Plan
    wizard_payload = {
        "name": "sales_summary_profile",
        "description": "Semantic profile for mart regional sales",
        "relation": "mart.mart_regional_sales",
        "primary_key": "region",
        "embedding_column": "embedding",
        "content_columns": ["region", "category", "source_system"],
        "result_columns": ["region", "category", "total_revenue"],
        "embedding_model": "text-embedding-3-small",
        "dimensions": 1536,
        "distance_metric": "cosine",
        "index_method": "hnsw",
        "add_column_if_missing": True,
        "create_index": True,
    }
    plan_resp = client.post("/api/vectors/profiles/wizard-plan", json=wizard_payload)
    assert plan_resp.status_code == 200
    plan_data = plan_resp.json()
    assert plan_data["status"] == "ready"
    assert plan_data["profile_name"] == "sales_summary_profile"
    assert "kind: vector_profile" in plan_data["yaml_content"]
    assert "dimensions: 1536" in plan_data["yaml_content"]
    assert len(plan_data["ddl_statements"]) >= 1
    assert "ALTER TABLE mart.mart_regional_sales ADD COLUMN IF NOT EXISTS embedding ai.vector(1536)" in plan_data["ddl_statements"][0]


def test_vector_profile_bundle_validation_and_compilation():
    """Verify validator and compiler on vector_profile resources."""
    from app.bundle.schema import WorkspaceDoc
    from app.bundle.validator import validate_workspace
    from app.compiler import compile_workspace
    import yaml

    entries = {
        "system.yaml": yaml.safe_dump({"kind": "system", "version": 1, "metadata": {"name": "ws"}, "spec": {}}).encode("utf-8"),
        "vectors/sales_profile.yaml": yaml.safe_dump({
            "kind": "vector_profile",
            "version": 1,
            "metadata": {"name": "sales_profile", "description": "Profile for sales"},
            "spec": {
                "mode": "inline",
                "relation": "mart.mart_regional_sales",
                "primary_key": "id",
                "embedding_column": "embedding",
                "content_columns": ["region", "category"],
                "dimensions": 1536,
                "distance_metric": "cosine",
                "index": {"method": "hnsw"},
            }
        }).encode("utf-8"),
    }

    ws = WorkspaceDoc.load_from_entries(entries)
    errors = validate_workspace(ws)
    assert len(errors) == 0

    compiled = compile_workspace(ws, entries=entries)
    assert "vectors/sales_profile.json" in compiled
    assert "text-embedding-3-small" in compiled["vectors/sales_profile.json"]


def test_vector_profile_sync_service_and_endpoints(monkeypatch):
    # 1. Setup mock workspace store with vector profile on ai.schema_metadata_embeddings
    from app.bundle.schema import ResourceDoc
    from app import store

    profile_doc = ResourceDoc(
        kind="vector_profile",
        version=1,
        name="test_schema_profile",
        metadata={"name": "test_schema_profile", "description": "Test Schema Profile"},
        spec={
            "mode": "inline",
            "relation": "ai.schema_metadata_embeddings",
            "primary_key": "id",
            "embedding_column": "embedding",
            "content_columns": ["content", "resource_name"],
            "dimensions": 1536,
            "distance_metric": "cosine",
            "index": {"method": "hnsw"},
        }
    )
    monkeypatch.setattr(store, "get_workspace_docs", lambda: [profile_doc])

    # 2. Test status endpoint
    resp_status = client.get("/api/vectors/profiles/test_schema_profile/status")
    assert resp_status.status_code == 200
    status_data = resp_status.json()
    assert status_data["profile_slug"] == "test_schema_profile"
    assert status_data["relation"] == "ai.schema_metadata_embeddings"
    assert status_data["has_embedding_column"] is True
    assert "coverage_pct" in status_data

    # 3. Test sync endpoint
    resp_sync = client.post(
        "/api/vectors/profiles/test_schema_profile/sync",
        json={"batch_size": 10, "force_full": True},
    )
    assert resp_sync.status_code == 200
    sync_data = resp_sync.json()
    assert sync_data["status"] == "success"
    assert sync_data["profile_slug"] == "test_schema_profile"
    assert "upserted" in sync_data

    # 4. Test sync-runs endpoint
    resp_runs = client.get("/api/vectors/profiles/test_schema_profile/sync-runs")
    assert resp_runs.status_code == 200
    runs_data = resp_runs.json()
    assert "items" in runs_data
    assert len(runs_data["items"]) >= 1




