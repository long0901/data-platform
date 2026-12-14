import json
import ssl
import urllib.request

import pytest
from fastapi.testclient import TestClient

from app.ai import gateway_router as gateway
from app.ai.profiler import PlatformDataProfiler
from app.ai.providers import OpenAICompatibleProvider
from app.main import app


def test_gateway_bounds_and_redacts_diagnosis(monkeypatch):
    captured: dict[str, str] = {}

    def capture_prompt(prompt: str):
        captured["prompt"] = prompt
        return None

    monkeypatch.setattr(gateway, "call_provider", capture_prompt)

    response = TestClient(app).post(
        "/api/ai/gateway/diagnose",
        json={
            "domain": "ingestion",
            "entity_id": "mysql_orders",
            "log_text": (
                "x" * 5000
                + "\npostgres://user:secret@db:5432/dwh\n"
                "reading /tmp/orders.csv\n"
                "row={'customer_email': 'private@example.com'}\n"
                "connection refused"
            ),
        },
    )

    assert response.status_code == 200
    assert "secret" not in captured["prompt"]
    assert "/tmp/orders.csv" not in captured["prompt"]
    assert "orders.csv" not in captured["prompt"]
    assert "customer_email" not in captured["prompt"]
    assert "private@example.com" not in captured["prompt"]
    assert captured["prompt"].endswith("connection refused")
    assert len(captured["prompt"]) <= 2400
    assert response.json()["data_access"]["raw_rows_read"] is False


def test_diagnosis_rejects_unknown_raw_fields():
    response = TestClient(app).post(
        "/api/ai/gateway/diagnose",
        json={
            "domain": "ingestion",
            "log_text": "connection refused",
            "sample_rows": [{"password": "secret"}],
        },
    )

    assert response.status_code == 422


def test_profile_rejects_raw_rows_and_file_path():
    response = TestClient(app).post(
        "/api/ai/gateway/profile-stats",
        json={
            "schema_name": "raw",
            "table_name": "orders",
            "total_rows": 10,
            "column_stats": [{"name": "order_id", "distinct_count": 10}],
            "sample_rows": [{"order_id": "secret"}],
            "file_path": "/tmp/orders.csv",
        },
    )

    assert response.status_code == 422


@pytest.mark.parametrize(
    "forbidden_field, forbidden_value",
    [
        ("sample_rows", [{"order_id": "secret"}]),
        ("file_path", "/tmp/orders.csv"),
    ],
)
def test_profile_rejects_raw_fields_nested_inside_column_stats(
    forbidden_field,
    forbidden_value,
):
    response = TestClient(app).post(
        "/api/ai/gateway/profile-stats",
        json={
            "schema_name": "raw",
            "table_name": "orders",
            "total_rows": 10,
            "column_stats": [
                {
                    "name": "order_id",
                    "distinct_count": 10,
                    forbidden_field: forbidden_value,
                }
            ],
        },
    )

    assert response.status_code == 422


def test_profile_accepts_only_allowlisted_aggregate_column_stats():
    response = TestClient(app).post(
        "/api/ai/gateway/profile-stats",
        json={
            "schema_name": "raw",
            "table_name": "orders",
            "total_rows": 100,
            "column_stats": [
                {
                    "name": "order_id",
                    "data_type": "bigint",
                    "non_null_count": 5,
                    "distinct_count": 5,
                    "uniqueness_ratio": 1.0,
                    "is_candidate_key": True,
                    "is_datetime": False,
                    "pii_flag": None,
                }
            ],
        },
    )

    assert response.status_code == 200
    assert response.json()["recommended_primary_key"] == "order_id"


def test_call_provider_uses_verified_default_ssl_context(monkeypatch):
    provider = OpenAICompatibleProvider(
        api_key="test-" + "key",
        base_url="https://provider.example/v1",
        model="test-model",
    )
    verified_context = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
    captured: dict[str, object] = {}

    class FakeResponse:
        def __enter__(self):
            return self

        def __exit__(self, *_args):
            return False

        def read(self):
            return json.dumps(
                {"choices": [{"message": {"content": "Provider diagnosis"}}]}
            ).encode("utf-8")

    def fake_urlopen(request, *, context, timeout):
        captured["request"] = request
        captured["context"] = context
        captured["timeout"] = timeout
        return FakeResponse()

    monkeypatch.delenv("PYTEST_CURRENT_TEST", raising=False)
    monkeypatch.setattr(gateway, "get_ai_provider", lambda: provider)
    monkeypatch.setattr(ssl, "create_default_context", lambda: verified_context)
    monkeypatch.setattr(urllib.request, "urlopen", fake_urlopen)

    result = gateway.call_provider("sanitized metadata")

    assert result == ("Provider diagnosis", "test-model")
    assert captured["context"] is verified_context


def test_external_provider_diagnosis_reports_honest_metadata(monkeypatch):
    monkeypatch.setattr(
        gateway,
        "call_provider",
        lambda _prompt: ("Provider-generated diagnosis", "groq-test-model"),
    )

    response = TestClient(app).post(
        "/api/ai/gateway/diagnose",
        json={
            "domain": "ingestion",
            "entity_id": "orders",
            "log_text": "connection refused",
        },
    )

    assert response.status_code == 200
    body = response.json()
    assert body["answer"] == "Provider-generated diagnosis"
    assert body["provider"] == "groq-test-model"
    assert "external" in body["explanation"]["summary"].lower()
    assert any(
        "external" in limitation.lower()
        for limitation in body["explanation"]["limitations"]
    )


def test_profiler_ignores_sample_values_and_uses_trusted_pii_flags():
    profile = PlatformDataProfiler.profile_from_column_stats(
        schema_name="raw",
        table_name="contacts",
        total_rows=2,
        column_stats=[
            {
                "name": "contact_value",
                "data_type": "text",
                "distinct_count": 2,
                "sample_values": ["private@example.com"],
            },
            {
                "name": "preferred_contact",
                "data_type": "text",
                "distinct_count": 2,
                "pii_flag": "phone",
            },
        ],
    )

    assert profile.columns[0].pii_flag is None
    assert profile.columns[1].pii_flag == "phone"
    assert profile.pii_flags == [
        {
            "column": "preferred_contact",
            "pii_type": "phone",
            "severity": "medium",
            "suggestion": "Mask phone digits",
        }
    ]
