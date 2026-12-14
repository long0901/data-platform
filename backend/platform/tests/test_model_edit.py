"""Tests cho dbt Model CRUD (app/bundle/model_edit.py)."""
from __future__ import annotations

import yaml
import pytest

from app.bundle.model_edit import delete_model_from_bundle, upsert_model_in_bundle


def _doc(path_entries: dict[str, dict]) -> dict[str, bytes]:
    return {p: yaml.safe_dump(d, sort_keys=False).encode("utf-8") for p, d in path_entries.items()}


EXISTING_MODEL = {
    "kind": "dbt_model", "version": 1,
    "metadata": {"name": "stg_app_events"},
    "spec": {"layer": "staging", "sql": "select 1", "tags": ["sales"]},
}


def test_upsert_creates_model_under_layer_dir():
    out = upsert_model_in_bundle({}, "stg_shop_orders", {
        "layer": "staging", "sql": "select * from {{ source('raw', 'shop_orders_raw') }}",
        "tags": ["verify_e2e"],
    })
    assert "models/staging/stg_shop_orders.yaml" in out
    doc = yaml.safe_load(out["models/staging/stg_shop_orders.yaml"])
    assert doc["kind"] == "dbt_model"
    assert doc["spec"]["tags"] == ["verify_e2e"]


def test_upsert_existing_model_keeps_original_path():
    entries = _doc({"models/staging/stg_app_events.yaml": EXISTING_MODEL})
    out = upsert_model_in_bundle(entries, "stg_app_events", {
        "layer": "staging", "sql": "select 2", "tags": ["sales", "core"],
    })
    doc = yaml.safe_load(out["models/staging/stg_app_events.yaml"])
    assert doc["spec"]["sql"] == "select 2"
    assert doc["spec"]["tags"] == ["sales", "core"]
    assert len([p for p in out if "stg_app_events" in p]) == 1  # không tạo file trùng


def test_upsert_rejects_unknown_keys_and_bad_layer_and_empty_sql():
    with pytest.raises(ValueError, match="key không hỗ trợ"):
        upsert_model_in_bundle({}, "m", {"layer": "staging", "sql": "x", "evil": 1})
    with pytest.raises(ValueError, match="layer"):
        upsert_model_in_bundle({}, "m", {"layer": "gold", "sql": "x"})
    with pytest.raises(ValueError, match="sql"):
        upsert_model_in_bundle({}, "m", {"layer": "staging", "sql": "   "})


def test_upsert_rejects_invalid_name_and_bad_tags():
    with pytest.raises(ValueError):
        upsert_model_in_bundle({}, "../evil", {"layer": "staging", "sql": "x"})
    with pytest.raises(ValueError, match="tags"):
        upsert_model_in_bundle({}, "m", {"layer": "staging", "sql": "x", "tags": "sales"})


def test_delete_removes_model_and_keeps_others():
    entries = _doc({
        "models/staging/stg_app_events.yaml": EXISTING_MODEL,
        "dag.yaml": {"kind": "dag", "version": 1, "metadata": {"name": "d", "pipeline": "sales"}, "spec": {}},
    })
    out = delete_model_from_bundle(entries, "stg_app_events")
    assert "models/staging/stg_app_events.yaml" not in out
    assert "dag.yaml" in out


def test_delete_unknown_model_raises():
    with pytest.raises(ValueError, match="không tồn tại"):
        delete_model_from_bundle({}, "no_such_model")
