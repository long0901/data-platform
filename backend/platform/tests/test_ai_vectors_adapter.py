"""Unit tests for VectorsAssistantAdapter in pgvector Knowledge & Embeddings Studio.

Validates:
1. Registration in static adapter registry.
2. Metadata-only reasoning with zero raw vector array leakage.
3. Resolution of slash commands (/list, /info, /hnsw, /search, /create).
4. Action normalization and risk classification.
"""
import pytest
from app.ai.adapters.base import get_domain_adapter
from app.ai.adapters.vectors_adapter import VectorsAssistantAdapter
from app.ai.contracts import ProposedAction


@pytest.fixture
def mock_vectors_context():
    return {
        "domain": "vectors",
        "data_access_mode": "metadata_only",
        "metadata": {
            "vector_relations": [
                {
                    "relation_schema": "ai",
                    "relation_name": "schema_metadata_embeddings",
                    "embedding_column": "embedding",
                    "data_type": "vector(1536)",
                    "dimensions": 1536,
                    "id_column": "id",
                    "index_name": "idx_schema_embeddings_hnsw",
                    "access_method": "hnsw",
                    "opclass": "vector_cosine_ops",
                    "description": "Enterprise schema semantic embeddings",
                },
                {
                    "relation_schema": "dwh",
                    "relation_name": "product_reviews_vec",
                    "embedding_column": "review_embedding",
                    "data_type": "vector(768)",
                    "dimensions": 768,
                    "id_column": "review_id",
                    "index_name": None,
                    "access_method": None,
                    "opclass": None,
                    "description": "Unindexed product reviews",
                },
            ],
            "vector_profiles": ["schema-metadata", "product-catalog-embeddings"],
        },
    }


def test_vectors_adapter_registration():
    adapter = get_domain_adapter("vectors")
    assert isinstance(adapter, VectorsAssistantAdapter)
    assert adapter.domain == "vectors"


def test_vectors_adapter_queries_only_catalogs(mock_vectors_context):
    adapter = VectorsAssistantAdapter()
    queried = adapter.get_queried_tables(mock_vectors_context)
    assert "pg_class" in queried
    assert "pg_am" in queried
    assert "pg_index" in queried
    # Zero raw embedding data access
    assert all("embedding" not in t.lower() or "columns" in t for t in queried)


def test_vectors_command_list(mock_vectors_context):
    adapter = VectorsAssistantAdapter()
    resp = adapter.resolve_command("/list", mock_vectors_context, lang="vi")
    assert resp is not None
    assert "Danh Sách Quan Hệ Vector" in resp
    assert "ai.schema_metadata_embeddings.embedding" in resp
    assert "HNSW" in resp
    assert "dwh.product_reviews_vec.review_embedding" in resp
    assert "Seq Scan (No Index)" in resp
    assert "schema-metadata" in resp


def test_vectors_command_info(mock_vectors_context):
    adapter = VectorsAssistantAdapter()
    resp = adapter.resolve_command("/info ai.schema_metadata_embeddings", mock_vectors_context, lang="vi")
    assert resp is not None
    assert "Chi Tiết Cấu Hình Quan Hệ Vector: `ai.schema_metadata_embeddings`" in resp
    assert "`1536` dimensions" in resp
    assert "vector_cosine_ops" in resp
    assert "idx_schema_embeddings_hnsw" in resp


def test_vectors_command_hnsw_accelerated(mock_vectors_context):
    adapter = VectorsAssistantAdapter()
    resp = adapter.resolve_command("/hnsw ai.schema_metadata_embeddings", mock_vectors_context, lang="vi")
    assert resp is not None
    assert "TĂNG TỐC INDEX THÀNH CÔNG (HNSW ACCELERATED)" in resp
    assert "O(log N)" in resp
    assert "m = 16" in resp
    assert "ef_construction = 64" in resp


def test_vectors_command_hnsw_missing_warning(mock_vectors_context):
    adapter = VectorsAssistantAdapter()
    resp = adapter.resolve_command("/hnsw dwh.product_reviews_vec", mock_vectors_context, lang="vi")
    assert resp is not None
    assert "CHƯA CÓ CHỈ MỤC HNSW (SEQUENTIAL SCAN PENALTY)" in resp
    assert "O(N)" in resp
    assert "CREATE INDEX idx_product_reviews_vec_hnsw" in resp
    assert "vector_cosine_ops" in resp


def test_vectors_command_search(mock_vectors_context):
    adapter = VectorsAssistantAdapter()
    resp = adapter.resolve_command("/search ai.schema_metadata_embeddings dbt models", mock_vectors_context, lang="vi")
    assert resp is not None
    assert "Thực Thi Tìm Kiếm Ngữ Nghĩa" in resp
    assert "dbt models" in resp
    assert "Cosine Similarity" in resp


def test_vectors_command_create_profile(mock_vectors_context):
    adapter = VectorsAssistantAdapter()
    resp = adapter.resolve_command("/create profile dwh.products", mock_vectors_context, lang="vi")
    assert resp is not None
    assert "Kích Hoạt Vector Search Cho Bảng: `dwh.products`" in resp
    assert "text-embedding-3-small" in resp


def test_vectors_validate_action_normalization():
    adapter = VectorsAssistantAdapter()

    # 1. Spotlight Vector Target (VIEW)
    act1 = ProposedAction(
        type="spotlight_vector_target",
        vector_target="ai.schema_metadata_embeddings",
        target_tab="invalid_tab",
        requires_approval=True,
    )
    validated1 = adapter.validate_action(act1)
    assert validated1.target_tab == "search"
    assert validated1.requires_approval is False

    # 2. Execute Vector Search (VIEW)
    act2 = ProposedAction(
        type="execute_vector_search",
        vector_target="ai.schema_metadata_embeddings",
        search_query="financial metrics",
        requires_approval=True,
    )
    validated2 = adapter.validate_action(act2)
    assert validated2.target_tab == "search"
    assert validated2.requires_approval is False

    # 3. Audit Vector HNSW (VIEW)
    act3 = ProposedAction(
        type="audit_vector_hnsw",
        vector_target="ai.schema_metadata_embeddings",
        target_tab="invalid_tab",
        requires_approval=True,
    )
    validated3 = adapter.validate_action(act3)
    assert validated3.target_tab == "schema"
    assert validated3.requires_approval is False

    # 4. Prefill Vector Profile (DRAFT)
    act4 = ProposedAction(
        type="prefill_vector_profile",
        relation_name="dwh.orders",
        requires_approval=False,
    )
    validated4 = adapter.validate_action(act4)
    assert validated4.target_tab == "overview"
    assert validated4.requires_approval is True
