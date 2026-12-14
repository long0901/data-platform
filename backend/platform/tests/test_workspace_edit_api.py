"""Tests for Workspace Edit module & Dynamic Source CRUD API."""
from __future__ import annotations

import io
import yaml
import pytest
from fastapi.testclient import TestClient

from app.bundle.workspace_edit import (
    delete_source_from_bundle,
    get_current_bundle_entries,
    upsert_source_to_bundle,
)
from app.main import app


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("PLATFORM_WORKSPACE_DIR", str(tmp_path / "workspace"))
    monkeypatch.setenv("PLATFORM_API_TOKEN", "test-token")
    monkeypatch.setenv("PLATFORM_CONNECTION_NAMES", "pg_prod,nav_prod")
    return TestClient(app)


def test_upsert_source_to_bundle_standalone():
    initial_dag = {
        "kind": "dag",
        "version": 1,
        "metadata": {"name": "daily_sales"},
        "spec": {
            "dag_id": "daily_elt_sales",
            "schedule": "0 6 * * *",
            "dlt_sources": ["old_source"],
            "dbt_models": [],
        },
    }
    entries = {
        "system.yaml": yaml.safe_dump({"kind": "system", "version": 1, "metadata": {"name": "ws"}, "spec": {}}).encode("utf-8"),
        "connections.yaml": b"connections:\n  - name: pg_prod\n    type: postgres\n",
        "dags/daily_sales.yaml": yaml.safe_dump(initial_dag).encode("utf-8"),
    }

    # Upsert a new source (standalone, no auto-sync)
    spec = {
        "source_type": "postgres",
        "connection": "pg_prod",
        "table": "customers",
        "primary_key": "id",
        "write_disposition": "merge",
    }
    new_entries = upsert_source_to_bundle(entries, "customers_pg", spec)

    # Verify source created in flat sources/{source_name}.yaml
    assert "sources/customers_pg.yaml" in new_entries
    src_data = yaml.safe_load(new_entries["sources/customers_pg.yaml"])
    assert src_data["kind"] == "dlt_source"
    assert src_data["metadata"]["name"] == "customers_pg"
    assert src_data["spec"]["source_type"] == "postgres"
    assert src_data["spec"]["table"] == "customers"

    # Verify DAG was NOT auto-synced (independent)
    dag_data = yaml.safe_load(new_entries["dags/daily_sales.yaml"])
    assert dag_data["spec"]["dlt_sources"] == ["old_source"]


def test_delete_source_from_bundle_and_sync_dag():
    dag = {
        "kind": "dag",
        "version": 1,
        "metadata": {"name": "daily_sales"},
        "spec": {
            "dag_id": "daily_elt_sales",
            "schedule": "0 6 * * *",
            "dlt_sources": ["source_to_keep", "source_to_delete"],
            "dbt_models": [],
        },
    }
    src_keep = {
        "kind": "dlt_source",
        "version": 1,
        "metadata": {"name": "source_to_keep"},
        "spec": {"source_type": "postgres", "connection": "pg_prod", "table": "keep"},
    }
    src_del = {
        "kind": "dlt_source",
        "version": 1,
        "metadata": {"name": "source_to_delete"},
        "spec": {"source_type": "postgres", "connection": "pg_prod", "table": "del"},
    }
    entries = {
        "system.yaml": yaml.safe_dump({"kind": "system", "version": 1, "metadata": {"name": "ws"}, "spec": {}}).encode("utf-8"),
        "sources/source_to_keep.yaml": yaml.safe_dump(src_keep).encode("utf-8"),
        "sources/source_to_delete.yaml": yaml.safe_dump(src_del).encode("utf-8"),
        "dags/daily_sales.yaml": yaml.safe_dump(dag).encode("utf-8"),
    }

    new_entries = delete_source_from_bundle(entries, "source_to_delete")
    assert "sources/source_to_delete.yaml" not in new_entries
    assert "sources/source_to_keep.yaml" in new_entries

    dag_data = yaml.safe_load(new_entries["dags/daily_sales.yaml"])
    assert "source_to_delete" not in dag_data["spec"]["dlt_sources"]
    assert "source_to_keep" in dag_data["spec"]["dlt_sources"]


def test_api_workspace_source_crud_flow(client):
    headers = {"X-API-Token": "test-token"}

    # 1. Setup initial workspace bundle via plan/apply
    from app.bundle.zipper import zip_entries
    initial_dag = {
        "kind": "dag",
        "version": 1,
        "metadata": {"name": "daily_sales"},
        "spec": {
            "dag_id": "daily_elt_sales",
            "schedule": "0 6 * * *",
            "dlt_sources": [],
            "dbt_models": [],
        },
    }
    initial_bundle = {
        "system.yaml": yaml.safe_dump({"kind": "system", "version": 1, "metadata": {"name": "ws"}, "spec": {}}).encode("utf-8"),
        "dags/daily_sales.yaml": yaml.safe_dump(initial_dag).encode("utf-8"),
    }
    zip_bytes = zip_entries(initial_bundle)
    plan_res = client.post("/api/plan", headers=headers, files={"file": ("bundle.zip", zip_bytes, "application/zip")})
    assert plan_res.status_code == 200
    plan_body = plan_res.json()
    assert plan_body.get("plan_id") is not None
    plan_id = plan_body["plan_id"]
    apply_res = client.post("/api/apply", headers=headers, json={"plan_id": plan_id})
    assert apply_res.status_code == 200
    assert apply_res.json()["status"] == "applied"

    # 2. Call POST /api/workspace/sources to create a new source
    upsert_body = {
        "name": "orders_navision",
        "spec": {
            "source_type": "navision",
            "connection": "nav_prod",
            "table": "orders",
            "primary_key": "id",
            "write_disposition": "merge",
        },
    }
    create_res = client.post("/api/workspace/sources", headers=headers, json=upsert_body)
    assert create_res.status_code == 200
    plan_data = create_res.json()
    assert plan_data["plan_id"] is not None
    assert plan_data["errors"] == []
    assert len(plan_data["details"]) > 0

    # 3. Apply the plan
    apply_res2 = client.post("/api/apply", headers=headers, json={"plan_id": plan_data["plan_id"]})
    assert apply_res2.status_code == 200
    assert apply_res2.json()["status"] == "applied"

    # 4. Verify source exists in GET /api/workspace/sources
    list_res = client.get("/api/workspace/sources", headers=headers)
    assert list_res.status_code == 200
    sources = list_res.json()["sources"]
    assert any(s["name"] == "orders_navision" for s in sources)

    # 5. Call DELETE /api/workspace/sources/orders_navision
    delete_res = client.delete("/api/workspace/sources/orders_navision", headers=headers)
    assert delete_res.status_code == 200
    del_plan = delete_res.json()
    assert del_plan["plan_id"] is not None
    assert del_plan["errors"] == []

    # 6. Apply deletion
    apply_res3 = client.post("/api/apply", headers=headers, json={"plan_id": del_plan["plan_id"]})
    assert apply_res3.status_code == 200
    assert apply_res3.json()["status"] == "applied"

    # 7. Verify source removed
    list_res2 = client.get("/api/workspace/sources", headers=headers)
    assert list_res2.status_code == 200
    sources2 = list_res2.json()["sources"]
    assert not any(s["name"] == "orders_navision" for s in sources2)
