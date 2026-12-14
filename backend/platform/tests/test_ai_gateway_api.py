import json
import pytest
from fastapi.testclient import TestClient
from unittest.mock import patch, MagicMock

from app.main import app

client = TestClient(app)
AUTH_HEADERS = {"X-API-Token": "admin"}


def test_gateway_query_returns_standard_contract_and_metadata_only():
    res = client.post(
        "/api/ai/gateway/query",
        json={"question": "Kiểm tra cấu trúc pipeline bán hàng", "domain": "workspace"},
        headers=AUTH_HEADERS,
    )
    assert res.status_code == 200
    body = res.json()
    assert "request_id" in body
    assert body["request_id"].startswith("req-")
    assert body["status"] in ("success", "degraded")
    assert "explanation" in body
    assert "evidence" in body["explanation"]
    assert "data_access" in body
    assert body["data_access"]["mode"] == "metadata_only"
    assert body["data_access"]["raw_rows_read"] is False


def test_gateway_diagnose_redacts_credentials():
    dirty_log = "Error connecting to postgresql://admin:MySecret123@postgres:5432 with token Bearer bad_token_999\nInvalid input syntax for type numeric: 'N/A'"
    res = client.post(
        "/api/ai/gateway/diagnose",
        json={"log_text": dirty_log, "domain": "ingestion"},
        headers=AUTH_HEADERS,
    )
    assert res.status_code == 200
    body = res.json()
    assert "MySecret123" not in body["answer"]
    assert "MySecret123" not in str(body["explanation"])
    assert "bad_token_999" not in body["answer"]
    assert body["data_access"]["redactions_applied"] is True


def test_gateway_profile_stats_deterministic_metadata_only():
    req_payload = {
        "schema_name": "raw",
        "table_name": "customers",
        "total_rows": 50,
        "column_stats": [
            {"name": "id", "data_type": "integer", "non_null_count": 50, "distinct_count": 50},
            {"name": "email", "data_type": "text", "non_null_count": 48, "distinct_count": 45},
            {"name": "updated_at", "data_type": "timestamp", "non_null_count": 50, "distinct_count": 40},
        ],
    }
    res = client.post(
        "/api/ai/gateway/profile-stats",
        json=req_payload,
        headers=AUTH_HEADERS,
    )
    assert res.status_code == 200
    profile = res.json()
    assert profile["recommended_primary_key"] == "id"
    assert profile["recommended_cursor"] == "updated_at"
    assert profile["recommended_disposition"] == "merge"
    assert profile["sample_available"] is False
    assert "sample_rows" not in profile


def test_gateway_model_config_flow():
    test_key = "gsk_" + "test_secret_sample_key_9999"
    # 1. Initially get model config
    res = client.get("/api/ai/gateway/model-config", headers=AUTH_HEADERS)
    assert res.status_code == 200
    cfg = res.json()
    assert "is_connected" in cfg
    assert "provider" in cfg
    assert "model" in cfg

    # 2. Update model config with valid test key
    update_res = client.post(
        "/api/ai/gateway/model-config",
        json={
            "provider": "groq",
            "api_key": test_key,
            "model": "llama-3.3-70b-versatile",
        },
        headers=AUTH_HEADERS,
    )
    assert update_res.status_code == 200
    updated = update_res.json()
    assert updated["is_connected"] is True
    assert updated["provider"] == "groq"
    assert updated["model"] == "llama-3.3-70b-versatile"
    assert test_key not in str(updated)
    assert updated["key_masked"].endswith("9999")

    # 3. Verify get reflects updated status without raw secret
    get_res = client.get("/api/ai/gateway/model-config", headers=AUTH_HEADERS)
    assert get_res.status_code == 200
    latest = get_res.json()
    assert latest["is_connected"] is True
    assert latest["key_masked"].endswith("9999")
    assert test_key not in str(latest)


def test_gateway_model_config_rejects_invalid_key():
    with patch("shutil.which", return_value="/usr/bin/curl"), patch("subprocess.run") as mock_run:
        mock_proc = MagicMock()
        mock_proc.stdout = '{"error":{"message":"Invalid API Key","type":"invalid_request_error","code":"invalid_api_key"}}\n401\n'
        mock_proc.stderr = ""
        mock_run.return_value = mock_proc

        res = client.post(
            "/api/ai/gateway/model-config",
            json={
                "provider": "groq",
                "api_key": "gsk_" + "live_invalid_bad_key_12345",
                "model": "qwen/qwen3.8-27b",
            },
            headers=AUTH_HEADERS,
        )
        assert res.status_code == 400
        assert "Invalid or expired Groq API key (401 Unauthorized)" in res.json()["detail"]


def test_gateway_query_with_history_and_token_budgeting():
    # Submit 20 history items (10 turns) + question
    history = [
        {"role": "user" if i % 2 == 0 else "assistant", "content": f"Turn {i} message text"}
        for i in range(20)
    ]
    res = client.post(
        "/api/ai/gateway/query",
        json={
            "question": "What is the primary key configuration?",
            "domain": "ingestion",
            "history": history,
        },
        headers=AUTH_HEADERS,
    )
    assert res.status_code == 200
    body = res.json()
    assert body["status"] in ("success", "degraded", "error")
    assert "answer" in body


def test_gateway_model_switch_without_reentering_key():
    # 1. First ensure a key is stored
    r1 = client.post(
        "/api/ai/gateway/model-config",
        json={
            "provider": "groq",
                "api_key": "gsk_" + "test_setup_key_5555",
            "model": "qwen/qwen3.8-27b",
        },
        headers=AUTH_HEADERS,
    )
    assert r1.status_code == 200
    assert r1.json()["model"] == "qwen/qwen3.8-27b"

    # 2. Switch model without passing api_key
    r2 = client.post(
        "/api/ai/gateway/model-config",
        json={
            "provider": "groq",
            "model": "openai/gpt-oss-120b",
        },
        headers=AUTH_HEADERS,
    )
    assert r2.status_code == 200
    res_data = r2.json()
    assert res_data["model"] == "openai/gpt-oss-120b"
    assert res_data["is_connected"] is True
    assert res_data["key_masked"].endswith("5555")


def test_gateway_live_groq_payload_execution():
    fake_pass1 = '{"rewritten_query_en": "Can you summarize active dlt sources?", "matched_scenario_id": null, "keywords": ["dlt sources"], "is_follow_up": false}'
    fake_pass2 = '{"choices":[{"message":{"content":"Mocked English answer with context."}}]}'

    mock_resp_pass1 = MagicMock()
    mock_resp_pass1.read.return_value = fake_pass1.encode("utf-8")
    mock_resp_pass1.__enter__.return_value = mock_resp_pass1

    mock_resp_pass2 = MagicMock()
    mock_resp_pass2.read.return_value = fake_pass2.encode("utf-8")
    mock_resp_pass2.__enter__.return_value = mock_resp_pass2

    with patch("urllib.request.urlopen", side_effect=[mock_resp_pass1, mock_resp_pass2]):
        res = client.post(
            "/api/ai/gateway/query",
            json={
                "question": "Can you summarize active dlt sources?",
                "domain": "ingestion",
                "history": [
                    {"role": "user", "content": "Hi"},
                    {"role": "assistant", "content": "Hello! How can I help with your data platform today?"},
                ],
            },
            headers=AUTH_HEADERS,
        )
        assert res.status_code == 200
        body = res.json()
        assert body["status"] == "success"
        assert body["answer"] == "Mocked English answer with context."


def test_gateway_query_with_access_playbook_and_posture():
    res = client.post(
        "/api/ai/gateway/query",
        json={
            "question": "How do I create a new BI user step by step?",
            "domain": "access",
        },
        headers=AUTH_HEADERS,
    )
    assert res.status_code == 200
    body = res.json()
    assert body["status"] in ("success", "degraded", "error")
    evidence = body["explanation"]["evidence"]
    
    # Verify playbook evidence citation
    playbook_ev = next((e for e in evidence if e["source"] == "platform_playbook"), None)
    assert playbook_ev is not None
    assert "access/provision_bi_user" in playbook_ev["reference"]
    assert "Provision a New BI Reporting Database User" in playbook_ev["fact"]


def test_gateway_query_with_vietnamese_intent_resolution():
    import json
    fake_pass1_content = '{"rewritten_query_en": "How to provision a new BI user and grant access?", "matched_scenario_id": "provision_bi_user", "keywords": ["provision", "bi user"], "is_follow_up": false}'
    fake_pass1 = json.dumps({"choices": [{"message": {"content": fake_pass1_content}}]})
    fake_pass2 = json.dumps({"choices": [{"message": {"content": "Follow these steps to create a BI user."}}]})

    mock_resp_pass1 = MagicMock()
    mock_resp_pass1.read.return_value = fake_pass1.encode("utf-8")
    mock_resp_pass1.__enter__.return_value = mock_resp_pass1

    mock_resp_pass2 = MagicMock()
    mock_resp_pass2.read.return_value = fake_pass2.encode("utf-8")
    mock_resp_pass2.__enter__.return_value = mock_resp_pass2

    with patch("urllib.request.urlopen", side_effect=[mock_resp_pass1, mock_resp_pass2]):
        res = client.post(
            "/api/ai/gateway/query",
            json={
                "question": "Làm thế nào để tạo người dùng BI mới và cấp quyền truy cập?",
                "domain": "access",
                "history": [],
            },
            headers=AUTH_HEADERS,
        )
        assert res.status_code == 200
        body = res.json()
        evidence_sources = [e["source"] for e in body["explanation"]["evidence"]]
        assert "intent_router" in evidence_sources
        assert "platform_playbook" in evidence_sources
        facts = " ".join([e["fact"] for e in body["explanation"]["evidence"]])
        assert "provision_bi_user" in facts


def test_gateway_query_zero_playbook_fallback_on_llm_failure():
    """Verify that when LLM provider rejects or fails with 429/413, system reports error directly

    without silently falling back to static authoritative playbooks or proposing rogue action cards.
    """
    import urllib.error

    # Simulate Pass 1 success but Pass 2 LLM call failure (HTTP 429 Too Many Requests)
    fake_pass1_content = '{"rewritten_query_en": "How do I configure primary keys?", "matched_scenario_id": "composite_pk", "keywords": ["primary key"], "is_follow_up": false}'
    fake_pass1 = json.dumps({"choices": [{"message": {"content": fake_pass1_content}}]})

    mock_resp_pass1 = MagicMock()
    mock_resp_pass1.read.return_value = fake_pass1.encode("utf-8")
    mock_resp_pass1.__enter__.return_value = mock_resp_pass1

    err_429 = urllib.error.HTTPError(
        url="https://api.groq.com/openai/v1/chat/completions",
        code=429,
        msg="Too Many Requests: Rate limit exceeded",
        hdrs={},
        fp=None,
    )

    with patch("urllib.request.urlopen", side_effect=[mock_resp_pass1, err_429]):
        res = client.post(
            "/api/ai/gateway/query",
            json={
                "question": "Làm thế nào để cấu hình composite primary key?",
                "domain": "ingestion",
                "history": [],
            },
            headers=AUTH_HEADERS,
        )
        assert res.status_code == 200
        body = res.json()
        assert body["status"] == "error"
        assert body["proposed_actions"] == []
        assert "⚠️ **Dịch vụ AI đang quá tải (HTTP 429: Too Many Requests)**" in body["answer"]
        assert "Phản hồi từ kịch bản tri thức chuẩn hóa" not in body["answer"]
        assert "Kịch bản vận hành:" not in body["answer"]
