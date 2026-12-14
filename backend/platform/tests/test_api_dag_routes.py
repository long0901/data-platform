"""Tests for DAG routes validation in app/api.py."""
import pytest
from fastapi.testclient import TestClient

from app.main import app


@pytest.fixture
def client():
    return TestClient(app)


def test_trigger_rejects_invalid_or_unknown_dag_id(client, monkeypatch):
    # Mock get_active_dag_ids
    import app.store as store
    monkeypatch.setattr(store, "get_active_dag_ids", lambda: ["daily_elt_sales"])

    # 1. Invalid name format
    res = client.post("/api/trigger/test-run", json={"dag_id": "../../evil"})
    assert res.status_code == 400

    # 2. Unknown active dag
    res = client.post("/api/trigger/test-run", json={"dag_id": "non_existent_dag"})
    assert res.status_code == 404


def test_pause_rejects_invalid_or_unknown_dag_id(client, monkeypatch):
    import app.store as store
    monkeypatch.setattr(store, "get_active_dag_ids", lambda: ["daily_elt_sales"])

    # 1. Invalid name format (hyphens not allowed in NAME_RE)
    res = client.post("/api/dags/bad-dag-name/pause")
    assert res.status_code == 400

    # 2. Unknown active dag
    res = client.post("/api/dags/non_existent_dag/pause")
    assert res.status_code == 404
