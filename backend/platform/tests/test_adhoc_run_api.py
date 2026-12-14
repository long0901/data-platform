"""API chạy độc lập: POST /api/sources/{name}/run và /api/models/{name}/run.

Hồi quy của vấn đề gốc: trước đây /api/trigger/run trả 409
"Source 'X' chưa được gán vào Pipeline (DAG) nào trong workspace" — nên một source vừa
tạo không có cách nào chạy thử trước khi gắn vào pipeline.
"""
import yaml
from fastapi.testclient import TestClient

import app.airflow_client as airflow_client
from app.bundle.zipper import zip_entries
from app.main import app

client = TestClient(app)


def _zip_with_orphan():
    """`orphan` KHÔNG nằm trong dlt_sources của DAG nào; `orders` thì có."""
    return zip_entries({
        "system.yaml": yaml.safe_dump({"kind": "system", "version": 1,
                                       "metadata": {"name": "ws"}, "spec": {}}),
        "sources/orders.yaml": yaml.safe_dump({
            "kind": "dlt_source", "version": 1, "metadata": {"name": "orders"},
            "spec": {"source_type": "mysql", "connection": "mysql_orders",
                     "table": "orders", "primary_key": "id"}}),
        "sources/orphan.yaml": yaml.safe_dump({
            "kind": "dlt_source", "version": 1, "metadata": {"name": "orphan"},
            "spec": {"source_type": "mysql", "connection": "mysql_orders",
                     "table": "orphan", "primary_key": "id"}}),
        "models/stg_orders.yaml": yaml.safe_dump({
            "kind": "dbt_model", "version": 1, "metadata": {"name": "stg_orders"},
            "spec": {"layer": "staging",
                     "sql": "select 1 as id from {{ source('raw', 'orders') }}"}}),
        "dag.yaml": yaml.safe_dump({
            "kind": "dag", "version": 1, "metadata": {"name": "daily_elt_sales"},
            "spec": {"dag_id": "daily_elt_sales", "dlt_sources": ["orders"]}}),
    })


def _apply():
    p = client.post("/api/plan", files={"file": ("b.zip", _zip_with_orphan(), "application/zip")}).json()
    assert p["errors"] == [], p["errors"]
    r = client.post("/api/apply", json={"plan_id": p["plan_id"]}).json()
    assert r["status"] == "applied", r
    return r


def _capture_trigger(monkeypatch):
    seen = {}

    def fake_trigger(dag_id, conf=None):
        seen["dag_id"] = dag_id
        seen["conf"] = conf
        return "manual__run_1"

    monkeypatch.setattr(airflow_client, "trigger_dag_run", fake_trigger)
    return seen


def test_run_source_that_belongs_to_no_pipeline(monkeypatch):
    """Điểm mấu chốt: `orphan` không thuộc DAG nào nhưng vẫn chạy được."""
    _apply()
    seen = _capture_trigger(monkeypatch)

    r = client.post("/api/sources/orphan/run", json={})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["dag_id"] == "adhoc_ingest"
    assert seen["dag_id"] == "adhoc_ingest"
    assert seen["conf"]["source"] == "orphan"


def test_run_source_defaults_to_smoke_mode(monkeypatch):
    """Mặc định phải là chế độ thử — bấm nhầm không được ghi vào schema raw thật."""
    _apply()
    seen = _capture_trigger(monkeypatch)
    client.post("/api/sources/orders/run", json={})
    assert seen["conf"]["test"] is True
    assert seen["conf"]["with_dbt"] is False


def test_run_source_can_opt_into_real_load_with_dbt(monkeypatch):
    _apply()
    seen = _capture_trigger(monkeypatch)
    client.post("/api/sources/orders/run", json={"test": False, "with_dbt": True})
    assert seen["conf"] == {"source": "orders", "test": False, "with_dbt": True}


def test_run_source_unknown_returns_404(monkeypatch):
    _apply()
    _capture_trigger(monkeypatch)
    assert client.post("/api/sources/khong_ton_tai/run", json={}).status_code == 404


def test_run_model_defaults_to_preview(monkeypatch):
    """preview = dbt show: chạy SELECT thật nhưng KHÔNG materialize, nên an toàn mặc định."""
    _apply()
    seen = _capture_trigger(monkeypatch)

    r = client.post("/api/models/stg_orders/run", json={})
    assert r.status_code == 200, r.text
    assert r.json()["dag_id"] == "adhoc_dbt"
    assert seen["conf"] == {"select": "stg_orders", "action": "preview"}


def test_run_model_rejects_action_outside_enum(monkeypatch):
    _apply()
    _capture_trigger(monkeypatch)
    for bad in ["build --empty", "run-operation", "snapshot"]:
        r = client.post("/api/models/stg_orders/run", json={"action": bad})
        assert r.status_code == 422, (bad, r.status_code)


def test_run_model_unknown_returns_404(monkeypatch):
    _apply()
    _capture_trigger(monkeypatch)
    assert client.post("/api/models/khong_ton_tai/run", json={}).status_code == 404
