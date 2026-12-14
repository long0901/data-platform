from __future__ import annotations

import math

import pytest
from fastapi.testclient import TestClient

from app import ingestion_activity as activity
from app import api as api_module
from app.ingestion_activity import ExecutionPolicy
from app.main import app


def source(name: str, dag_id: str) -> dict:
    return {
        "name": name,
        "dag_id": dag_id,
        "task_state": "success",
        "connection": {"name": "mysql_analytics"},
    }


def run(dag_id: str, dag_run_id: str, conf: dict | None = None) -> dict:
    return {
        "dag_id": dag_id,
        "dag_run_id": dag_run_id,
        "state": "success",
        "start_date": "2026-09-09T10:00:00Z",
        "end_date": "2026-09-09T10:00:43Z",
        "conf": conf or {},
        "password": "must-not-escape",
        "log_text": "must-not-escape",
    }


def test_activity_attributes_only_trusted_ingestion_runs(monkeypatch):
    monkeypatch.setattr(activity, "get_ingestion_runtime_status", lambda: {"sources": [source("orders", "retail_orders")]})
    monkeypatch.setattr(activity, "list_recent_dag_runs", lambda limit: [
        run("retail_orders", "batch-1"),
        run("adhoc_ingest", "adhoc-1", {"source": "orders"}),
        run("unrelated_dag", "ignore-1"),
        run("adhoc_ingest", "unknown-1", {"source": "unknown"}),
    ])

    payload = activity.build_ingestion_activity("orders", 50).model_dump()

    assert [item["dag_run_id"] for item in payload["recent_runs"]] == ["batch-1", "adhoc-1"]
    assert [item["dag_run_id"] for item in payload["selected_source_runs"]] == ["batch-1", "adhoc-1"]


def test_activity_enforces_bounds_and_has_no_sensitive_fields(monkeypatch):
    monkeypatch.setattr(activity, "get_ingestion_runtime_status", lambda: {"sources": [source("orders", "retail_orders")]})
    calls: list[int] = []

    def list_runs(limit: int):
        calls.append(limit)
        return [run("retail_orders", str(i)) for i in range(100)]

    monkeypatch.setattr(activity, "list_recent_dag_runs", list_runs)

    payload = activity.build_ingestion_activity("orders", 999).model_dump()

    assert len(payload["recent_runs"]) == 50
    assert calls == [50]

    calls.clear()
    lower_payload = activity.build_ingestion_activity("orders", 0).model_dump()

    assert len(lower_payload["recent_runs"]) == 1
    assert calls == [50]
    assert len(payload["source_status_history"]["orders"]) == 8
    assert payload["sources"] == [{
        "name": "orders",
        "connection": {"name": "mysql_analytics", "display_name": "MYSQL_ANALYTICS"},
        "task_state": "success",
    }]
    assert "password" not in str(payload).lower()
    assert "log_text" not in str(payload).lower()


def test_activity_ignores_malformed_duration_and_timestamps(monkeypatch):
    monkeypatch.setattr(activity, "get_ingestion_runtime_status", lambda: {"sources": [source("orders", "retail_orders")]})
    malformed_duration = run("retail_orders", "bad-duration")
    malformed_duration["duration"] = "not-a-number"
    non_finite_duration = run("retail_orders", "non-finite-duration")
    non_finite_duration["duration"] = math.nan
    malformed_timestamps = run("retail_orders", "bad-timestamps")
    malformed_timestamps["start_date"] = "not-a-timestamp"
    malformed_timestamps["end_date"] = "also-not-a-timestamp"
    monkeypatch.setattr(activity, "list_recent_dag_runs", lambda limit: [
        malformed_duration,
        non_finite_duration,
        malformed_timestamps,
    ])

    payload = activity.build_ingestion_activity("orders").model_dump()

    durations = {item["dag_run_id"]: item["duration_seconds"] for item in payload["recent_runs"]}
    assert durations == {
        "bad-duration": None,
        "non-finite-duration": None,
        "bad-timestamps": None,
    }


def test_activity_endpoint_returns_read_model(monkeypatch):
    monkeypatch.setattr(activity, "get_ingestion_runtime_status", lambda: {"sources": []})
    monkeypatch.setattr(activity, "list_recent_dag_runs", lambda limit: [])

    response = TestClient(app).get("/api/ingestion/activity?recent_limit=1")

    assert response.status_code == 200
    assert response.json()["recent_runs"] == []


def test_execution_policy_blocks_queued_source(monkeypatch):
    response = activity.IngestionActivity(
        sources=[],
        recent_runs=[],
        source_status_history={},
        selected_source_runs=[activity.ActivityRun(
            dag_id="adhoc_ingest",
            dag_run_id="run-1",
            source_name="orders",
            state="queued",
        )],
        execution_policy=activity.ExecutionPolicy(),
        generated_at="2026-09-09T10:00:00+00:00",
    )
    monkeypatch.setattr(activity, "build_ingestion_activity", lambda *args: response)

    policy = activity.get_execution_policy("orders")

    assert policy.can_run is False
    assert policy.retry_after_seconds == 15
    assert policy.reason == "A run for this source is already queued or running."


def test_activity_response_includes_policy_for_selected_active_run(monkeypatch):
    monkeypatch.setattr(
        activity,
        "get_ingestion_runtime_status",
        lambda: {"sources": [source("orders", "retail_orders")]},
    )
    queued_run = run("retail_orders", "queued-1")
    queued_run["state"] = "running"
    monkeypatch.setattr(activity, "list_recent_dag_runs", lambda limit: [queued_run])

    response = activity.build_ingestion_activity("orders")

    assert response.execution_policy.can_run is False
    assert response.execution_policy.retry_after_seconds == 15
    assert response.execution_policy.reason == "A run for this source is already queued or running."


def test_run_endpoint_does_not_trigger_when_policy_denies(monkeypatch):
    monkeypatch.setattr(
        api_module,
        "get_execution_policy",
        lambda name: ExecutionPolicy(
            can_run=False,
            retry_after_seconds=15,
            reason="A run for this source is already queued or running.",
        ),
    )
    monkeypatch.setattr(
        "app.airflow_client.trigger_dag_run",
        lambda *args, **kwargs: pytest.fail("trigger must not run"),
    )

    response = TestClient(app).post("/api/sources/orders/run", json={"test": False, "with_dbt": False})

    assert response.status_code == 429
    assert response.json()["detail"]["retry_after_seconds"] == 15
