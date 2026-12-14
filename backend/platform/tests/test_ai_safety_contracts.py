import pytest
from app.ai.contracts import (
    RedactionFilter,
    AIPlatformResponse,
    ExplanationContract,
    EvidenceItem,
    ProposedAction,
    DataAccessSummary,
)


def test_redaction_filter_removes_credentials_and_secrets():
    groq_key = "gsk_" + "99998888777766665555"
    openai_key = "sk-proj-" + "abcdef1234567890"
    google_key = "AIzaSy" + "D9876543210ZYXWVUTSRQPONMLKJI"
    raw_texts = [
        "Connection failed: postgresql://admin:SuperSecretPass123@10.0.0.1:5432/dwh",
        f"Header sent: Authorization: Bearer {groq_key}",
        f"API Key rejected: {openai_key}",
        f"Google key exposed: {google_key}",
    ]

    for raw in raw_texts:
        sanitized = RedactionFilter.sanitize(raw)
        assert "SuperSecretPass123" not in sanitized
        assert groq_key not in sanitized
        assert openai_key not in sanitized
        assert google_key not in sanitized
        assert "***" in sanitized or "[REDACTED]" in sanitized


def test_ai_response_contract_enforces_metadata_only_and_approval():
    resp = AIPlatformResponse(
        request_id="req-test-001",
        status="success",
        answer="Khuyến nghị cấu hình khóa chính cho bảng raw_orders.",
        explanation=ExplanationContract(
            summary="Cột order_id có tính duy nhất 100%.",
            evidence=[
                EvidenceItem(
                    source="catalog_metadata",
                    reference="table:raw.raw_orders",
                    fact="Column order_id distinct ratio is 1.0",
                )
            ],
            assumptions=["Dữ liệu được nạp theo lô hàng ngày."],
            limitations=["Không kiểm tra trực tiếp dòng dữ liệu thô (metadata-only)."],
            confidence=0.96,
        ),
        proposed_actions=[
            ProposedAction(
                type="update_workspace_file",
                path="workspace/sources/orders.yaml",
                preview_diff="+ primary_key: [order_id]",
                requires_approval=True,
            )
        ],
        data_access=DataAccessSummary(
            mode="metadata_only",
            raw_rows_read=False,
            tables_queried=["raw.raw_orders"],
            redactions_applied=True,
        ),
    )

    # Assert strict governance contracts
    assert resp.data_access.raw_rows_read is False
    assert resp.data_access.mode == "metadata_only"
    assert resp.proposed_actions[0].requires_approval is True
    assert resp.status == "success"


def test_ai_response_contract_defaults_enforce_safety():
    data_access = DataAccessSummary()
    assert data_access.mode == "metadata_only"
    assert data_access.raw_rows_read is False
    assert data_access.redactions_applied is True

    action = ProposedAction(type="create_workspace_file")
    assert action.requires_approval is True


def test_redaction_filter_sanitizes_conversation_history():
    openai_key = "sk-proj-" + "abcdef1234567890123"
    history = [
        {"role": "user", "content": "Here is my token Bearer super_secret_token_123456789"},
        {"role": "assistant", "content": "I received credentials for postgresql://admin:MySecretPass999@localhost:5432/dwh"},
        {"role": "user", "content": f"Can you configure the source with API key {openai_key}?"},
    ]

    sanitized = RedactionFilter.sanitize_history(history)
    assert len(sanitized) == 3
    assert "super_secret_token_123456789" not in sanitized[0]["content"]
    assert "Bearer ***" in sanitized[0]["content"]
    assert "MySecretPass999" not in sanitized[1]["content"]
    assert "***:***@localhost:5432" in sanitized[1]["content"]
    assert openai_key not in sanitized[2]["content"]
    assert "[REDACTED]" in sanitized[2]["content"]


def test_ai_gateway_reports_tables_queried_and_honest_degraded_state():
    from fastapi.testclient import TestClient
    from unittest.mock import patch
    from app.main import app

    client = TestClient(app)

    # 1. Successful access query must report actual PostgreSQL metadata tables
    resp = client.post(
        "/api/ai/gateway/query",
        json={"question": "Kiểm tra danh sách role", "domain": "access", "history": []},
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["status"] in ("success", "degraded", "error")
    assert "data_access" in data
    assert data["data_access"]["raw_rows_read"] is False
    assert "tables_queried" in data["data_access"]
    if data["status"] == "success":
        assert "pg_roles" in data["data_access"]["tables_queried"]

    # 2. When database query fails, gateway reports transparent degraded or error state
    with patch("app.access_governance.AccessGovernanceService.get_access_overview", side_effect=Exception("DB Down")):
        resp_degraded = client.post(
            "/api/ai/gateway/query",
            json={"question": "Kiểm tra danh sách role", "domain": "access", "history": []},
        )
        assert resp_degraded.status_code == 200
        deg_data = resp_degraded.json()
        assert deg_data["status"] in ("degraded", "error")
        assert deg_data["data_access"]["mode"] == "metadata_only"
        assert deg_data["data_access"]["tables_queried"] == []

