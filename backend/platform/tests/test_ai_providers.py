import pytest
from app.ai.providers import MockProvider, get_ai_provider

def test_mock_provider_generates_revenue_sql():
    provider = MockProvider()
    resp = provider.generate_sql("Thống kê doanh thu tháng này", "Table: mart.mart_regional_sales. Description: Regional sales KPIs.")
    assert "mart.mart_regional_sales" in resp.sql
    assert "SELECT" in resp.sql

def test_mock_provider_generates_fact_sales_sql():
    provider = MockProvider()
    resp = provider.generate_sql("Tổng hợp doanh thu từ tất cả nguồn", "Table: dwh.fact_unified_sales. Description: Consolidated sales orders.")
    assert "dwh.fact_unified_sales" in resp.sql
    assert "SELECT" in resp.sql

def test_mock_provider_generates_normalized_vector():
    provider = MockProvider()
    vec1 = provider.generate_embedding("Báo cáo tài chính doanh thu")
    assert len(vec1) == 1536
    # Check L2 normalized
    norm = sum(x * x for x in vec1)
    assert abs(norm - 1.0) < 1e-4

def test_mock_provider_embedding_deterministic():
    provider = MockProvider()
    vec1 = provider.generate_embedding("Test Query")
    vec2 = provider.generate_embedding("Test Query")
    assert vec1 == vec2

def test_get_ai_provider_returns_mock_by_default(monkeypatch, tmp_path):
    monkeypatch.delenv("GROQ_API_KEY", raising=False)
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    monkeypatch.delenv("AI_PROVIDER", raising=False)
    monkeypatch.setattr("app.store.workspace_dir", lambda: tmp_path)
    provider = get_ai_provider()
    assert isinstance(provider, MockProvider)
