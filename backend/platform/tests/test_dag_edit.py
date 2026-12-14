"""Tests cho Pipeline Builder DAG CRUD (app/bundle/dag_edit.py)."""
from __future__ import annotations

import yaml
import pytest

from app.bundle.dag_edit import delete_dag_from_bundle, upsert_dag_in_bundle


def _doc(path_entries: dict[str, dict]) -> dict[str, bytes]:
    return {p: yaml.safe_dump(d, sort_keys=False).encode("utf-8") for p, d in path_entries.items()}


ROOT_DAG = {
    "kind": "dag", "version": 1,
    "metadata": {"name": "daily_elt_sales"},
    "spec": {"dag_id": "daily_elt_sales", "schedule": "@daily",
             "dlt_sources": ["app_events_mysql"]},
}


def test_upsert_creates_new_dag_file_under_dags_dir():
    entries = _doc({"dag.yaml": ROOT_DAG})
    out = upsert_dag_in_bundle(entries, "finance_daily", {
        "dag_id": "finance_daily", "schedule": "0 6 * * *",
        "dlt_sources": ["fin_ledger"], "dbt_selector": "tag:finance",
    })
    assert "dags/finance_daily.yaml" in out
    doc = yaml.safe_load(out["dags/finance_daily.yaml"])
    assert doc["kind"] == "dag"
    assert doc["metadata"] == {"name": "finance_daily"}
    assert doc["spec"]["dbt_selector"] == "tag:finance"
    # DAG cũ giữ nguyên
    assert "dag.yaml" in out


def test_upsert_existing_dag_keeps_original_path():
    entries = _doc({"dag.yaml": ROOT_DAG})
    out = upsert_dag_in_bundle(entries, "daily_elt_sales", {
        "dag_id": "daily_elt_sales", "schedule": "0 2 * * *",
        "dlt_sources": ["app_events_mysql"], "dbt_selector": "tag:sales",
    })
    assert "dags/daily_elt_sales.yaml" not in out  # KHÔNG tạo file trùng
    doc = yaml.safe_load(out["dag.yaml"])
    assert doc["spec"]["schedule"] == "0 2 * * *"
    assert doc["spec"]["dbt_selector"] == "tag:sales"


def test_upsert_rejects_unknown_spec_keys():
    with pytest.raises(ValueError, match="key không hỗ trợ"):
        upsert_dag_in_bundle({}, "x", {"dag_id": "x", "evil_password": "1"})


def test_upsert_rejects_invalid_names():
    with pytest.raises(ValueError):
        upsert_dag_in_bundle({}, "../evil", {"dag_id": "x"})


def test_upsert_rejects_non_list_dlt_sources():
    with pytest.raises(ValueError, match="danh sách"):
        upsert_dag_in_bundle({}, "x", {"dag_id": "x", "dlt_sources": "not-a-list"})


def test_upsert_supports_no_dbt():
    out = upsert_dag_in_bundle({}, "ingest_only", {
        "dag_id": "ingest_only", "schedule": "@hourly",
        "dlt_sources": ["orders"], "no_dbt": True,
    })
    assert "dags/ingest_only.yaml" in out
    doc = yaml.safe_load(out["dags/ingest_only.yaml"])
    assert doc["spec"]["no_dbt"] is True
    assert doc["spec"]["dlt_sources"] == ["orders"]


def test_upsert_supports_explicit_refresh_targets_without_selector():
    out = upsert_dag_in_bundle({}, "refresh_sales", {
        "dag_id": "refresh_sales", "schedule": "*/15 * * * *",
        "refresh_targets": ["mart_regional_sales"],
    })
    doc = yaml.safe_load(out["dags/refresh_sales.yaml"])
    assert doc["spec"]["refresh_targets"] == ["mart_regional_sales"]
    assert "dbt_selector" not in doc["spec"]


def test_delete_removes_dag_doc_and_keeps_everything_else():
    entries = _doc({
        "dag.yaml": ROOT_DAG,
        "sources/app_events_mysql.yaml": {"kind": "dlt_source", "version": 1,
                                          "metadata": {"name": "app_events_mysql"},
                                          "spec": {"source_type": "mysql"}},
    })
    out = delete_dag_from_bundle(entries, "daily_elt_sales")
    assert "dag.yaml" not in out
    assert "sources/app_events_mysql.yaml" in out  # source giữ nguyên


def test_delete_unknown_dag_raises():
    with pytest.raises(ValueError, match="không tồn tại"):
        delete_dag_from_bundle(_doc({"dag.yaml": ROOT_DAG}), "no_such_dag")


def test_upsert_normalizes_backslash_and_removes_old_duplicate_paths():
    entries = _doc({
        "pipelines\\retail_ingest_product_6h.yaml": {
            "kind": "dag",
            "version": 1,
            "metadata": {"name": "retail_ingest_product_6h"},
            "spec": {"schedule": "0 */6 * * *", "no_dbt": True, "dlt_sources": ["postgres_products"]},
        }
    })
    out = upsert_dag_in_bundle(entries, "retail_ingest_product_6h", {
        "schedule": "0 */6 * * *",
        "no_dbt": False,
        "dlt_sources": ["postgres_products"],
    })
    assert "pipelines/retail_ingest_product_6h.yaml" in out
    assert "pipelines\\retail_ingest_product_6h.yaml" not in out
    assert "dags/retail_ingest_product_6h.yaml" not in out
    doc = yaml.safe_load(out["pipelines/retail_ingest_product_6h.yaml"])
    assert doc["spec"]["no_dbt"] is False
