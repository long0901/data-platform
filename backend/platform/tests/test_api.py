"""Test HTTP surface (Task 6): plan/apply/rollback/export/history + auth token."""
import io
import zipfile
from types import SimpleNamespace

import requests
import yaml
from fastapi.testclient import TestClient

import app.airflow_client as airflow_client
from app.bundle.zipper import zip_entries
from app.main import app
from app.plan_store import save_plan

client = TestClient(app)


def _zip(table="orders"):
    return zip_entries({
        "system.yaml": yaml.safe_dump({"kind": "system", "version": 1,
                                       "metadata": {"name": "ws"}, "spec": {}}),
        "pipelines/sales/sources/orders.yaml": yaml.safe_dump({
            "kind": "dlt_source", "version": 1,
            "metadata": {"name": "orders", "pipeline": "sales"},
            "spec": {"source_type": "mysql", "connection": "mysql_orders",
                     "table": table, "primary_key": "id"}}),
        "pipelines/sales/dag.yaml": yaml.safe_dump({
            "kind": "dag", "version": 1,
            "metadata": {"name": "daily_elt_sales"},
            "spec": {"dag_id": "daily_elt_sales", "dlt_sources": ["orders"]}}),
    })


def _plan_then_apply(table="orders"):
    p = client.post("/api/plan", files={"file": ("b.zip", _zip(table), "application/zip")}).json()
    r = client.post("/api/apply", json={"plan_id": p["plan_id"]}).json()
    return p, r


def _plan_then_apply_bundle(entries):
    bundle = zip_entries(entries)
    plan = client.post("/api/plan", files={"file": ("bundle.zip", bundle, "application/zip")})
    assert plan.status_code == 200
    applied = client.post("/api/apply", json={"plan_id": plan.json()["plan_id"]})
    assert applied.status_code == 200
    return plan.json(), applied.json()


def test_health_exposes_runtime_instance_marker(monkeypatch):
    monkeypatch.setenv("PLATFORM_INSTANCE_MARKER", "workspace-e2e")

    response = client.get("/api/health")

    assert response.status_code == 200
    assert response.json()["instance_marker"] == "workspace-e2e"


def test_plan_returns_plan_id_and_diff():
    r = client.post("/api/plan", files={"file": ("b.zip", _zip(), "application/zip")})
    assert r.status_code == 200
    body = r.json()
    assert body["plan_id"].startswith("plan_")
    assert body["summary"]["insert"] >= 1 and body["errors"] == []


def test_plan_reports_singular_test_file_change():
    bundle = zip_entries({
        "system.yaml": yaml.safe_dump({
            "kind": "system", "version": 1,
            "metadata": {"name": "ws"}, "spec": {},
        }),
        "tests/assert_orders.sql": "select 1 where false",
    })

    response = client.post(
        "/api/plan",
        files={"file": ("bundle.zip", bundle, "application/zip")},
    )

    assert response.status_code == 200
    assert response.json()["file_changes"] == [{
        "path": "tests/assert_orders.sql",
        "action": "ADD",
        "kind": "dbt_test",
    }]


def test_plan_upload_rejects_file_exceeding_50mb():
    large_bytes = b"0" * (51 * 1024 * 1024)
    r = client.post("/api/plan", files={"file": ("large.zip", io.BytesIO(large_bytes), "application/zip")})
    assert r.status_code == 413



def test_apply_uses_plan_id_then_history():
    _, applied = _plan_then_apply()
    assert applied["status"] == "applied"
    h = client.get("/api/history").json()
    assert h["items"][0]["apply_id"] == applied["apply_id"]
    assert h["items"][0]["can_rollback"] is True


def test_history_annotates_can_rollback(tmp_path, monkeypatch):
    import json
    from app import store
    monkeypatch.setattr(store, "workspace_dir", lambda: tmp_path)

    v1 = tmp_path / "versions" / "apply_1"
    v1.mkdir(parents=True, exist_ok=True)
    (v1 / "manifest.json").write_text("{}")

    history_data = [
        {"action": "apply", "apply_id": "apply_1", "created_at": "2026-08-17T00:00:00Z"},
        {"action": "apply", "apply_id": "apply_old_gc", "created_at": "2026-08-16T00:00:00Z"},
        {"action": "rollback", "to_apply_id": "apply_1", "created_at": "2026-08-17T01:00:00Z"},
    ]
    (tmp_path / "history.json").write_text(json.dumps(history_data))

    res = client.get("/api/history")
    assert res.status_code == 200
    items = res.json()["items"]
    assert items[0]["can_rollback"] is True
    assert items[1]["can_rollback"] is False
    assert items[2]["can_rollback"] is True



def test_apply_rejects_unknown_plan():
    r = client.post("/api/apply", json={"plan_id": "plan_xxx"})
    assert r.status_code == 404


def test_export_roundtrip_is_bundle_only():
    _plan_then_apply()
    r = client.get("/api/export")
    assert r.status_code == 200
    names = zipfile.ZipFile(io.BytesIO(r.content)).namelist()
    assert "system.yaml" in names
    assert not any(n.endswith(".py") for n in names)   # KHÔNG lẫn compiled code
    # roundtrip: export ra rồi Plan lại phải NO-CHANGE toàn bộ
    r2 = client.post("/api/plan", files={"file": ("b.zip", r.content, "application/zip")}).json()
    assert r2["summary"]["insert"] == 0 and r2["summary"]["update"] == 0


def test_workspace_sources_and_dags():
    _plan_then_apply()
    assert any(s["name"] == "orders"
               for s in client.get("/api/workspace/sources").json()["sources"])
    assert client.get("/api/workspace/dags").json()["dag_ids"] == ["daily_elt_sales"]


def test_workspace_tree_classifies_data_assets_separately():
    _plan_then_apply_bundle({
        "system.yaml": yaml.safe_dump({
            "kind": "system", "version": 1,
            "metadata": {"name": "ws"}, "spec": {},
        }),
        "data/example.csv": b"id,name\n1,one\n",
        "seeds/regions.csv": b"code,name\nVN,Vietnam\n",
    })

    body = client.get("/api/workspace/tree").json()
    kinds = {item["path"]: item["kind"] for item in body["files"]}
    assert kinds["data/example.csv"] == "data_file"
    assert kinds["seeds/regions.csv"] == "dbt_seed"
    assert body["stats"]["data_files"] == 1


def test_auth_required_when_token_set(monkeypatch):
    from app.api import check_token
    app.dependency_overrides.pop(check_token, None)
    monkeypatch.setenv("PLATFORM_API_TOKEN", "s3cret")
    assert client.get("/api/history").status_code == 401
    assert client.get("/api/history", headers={"X-API-Token": "s3cret"}).status_code == 200


def test_apply_invalid_bundle_returns_400_not_404():
    """Review finding: /api/apply trước đây phân biệt 404 (plan không tồn tại) vs 400
    (bundle lỗi) bằng cách grep chuỗi 'không tồn tại' trong errors — nhưng
    validate_workspace() (chạy TRONG apply_plan, không chỉ ở Plan) cũng emit lỗi chứa
    đúng cụm đó khi dag tham chiếu dlt_source không tồn tại (validator.py dòng ~95).
    Test này ghi thẳng 1 plan artifact có bundle KHÔNG hợp lệ (bỏ qua bước validate của
    /api/plan bằng cách gọi save_plan trực tiếp — cách duy nhất để tạo được plan_id hợp
    lệ nhưng bundle apply-time fail, vì /api/plan thật sẽ chặn bundle này từ đầu) rồi
    apply — phải là 400 (reason=invalid_bundle), KHÔNG phải 404."""
    bad_bundle = zip_entries({
        "system.yaml": yaml.safe_dump({"kind": "system", "version": 1,
                                       "metadata": {"name": "ws"}, "spec": {}}),
        "pipelines/sales/dag.yaml": yaml.safe_dump({
            "kind": "dag", "version": 1,
            "metadata": {"name": "daily", "pipeline": "sales"},
            "spec": {"dlt_sources": ["missing_source"]}}),
    })
    plan_id = save_plan(bad_bundle, {"summary": {}, "details": []}, base_apply_id=None)
    r = client.post("/api/apply", json={"plan_id": plan_id})
    assert r.status_code == 400
    # xác nhận đây đúng là ca dễ nhầm: lỗi thật sự chứa cụm 'không tồn tại'
    assert "không tồn tại" in str(r.json()["detail"])


def test_export_with_no_active_workspace_returns_404():
    r = client.get("/api/export")
    assert r.status_code == 404


def test_plan_rejects_path_traversal_upload_as_4xx_not_500():
    """unzip_entries raise ValueError khi bundle chứa entry '../' (zip-slip) — /api/plan
    phải bắt riêng ValueError này và trả 4xx sạch, không phải lỗi generic 'zip không hợp lệ'
    lẫn với 500 (carry-forward finding: v1 chỉ catch lỗi parse zip chung chung)."""
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("../../../etc/evil.yaml", "kind: dlt_source")
    r = client.post("/api/plan", files={"file": ("evil.zip", buffer.getvalue(), "application/zip")})
    assert r.status_code < 500
    assert r.status_code >= 400
    assert "detail" in r.json()


def test_apply_blocked_returns_423_when_dag_run_active(monkeypatch):
    """Carry-forward Task 6: đường status='blocked' -> 423 không test được lúc đó vì
    app/airflow_client.py chưa tồn tại (Task 7). Giờ patch count_active_runs (Task 7)
    để giả lập DAG đang có run active, và assert /api/apply trả 423 Locked."""
    _plan_then_apply()  # tạo active version đầu (có dag daily_elt_sales) — cần cho guard
    p2 = client.post("/api/plan", files={"file": ("b.zip", _zip(), "application/zip")}).json()

    import app.airflow_client as airflow_client
    monkeypatch.setattr(airflow_client, "count_active_runs", lambda dag_id: 1)

    r = client.post("/api/apply", json={"plan_id": p2["plan_id"]})
    assert r.status_code == 423


# ---- Task 7 review fix (Important 1): route-level tests cho 3 endpoint mới —
# unit test trên airflow_client không bắt được lỗi double-/api-prefix; TestClient thì có.

def test_trigger_test_run_route_returns_dag_run_id(monkeypatch):
    _plan_then_apply()  # tạo active dag "daily_elt_sales"
    monkeypatch.setattr(airflow_client, "count_active_runs", lambda dag_id: 0)
    monkeypatch.setattr(airflow_client, "trigger_dag_run", lambda dag_id, conf=None: "run_abc")
    r = client.post("/api/trigger/test-run", json={})
    assert r.status_code == 200
    body = r.json()
    assert body == {"dag_id": "daily_elt_sales", "dag_run_id": "run_abc"}


def test_trigger_test_run_returns_409_when_run_active(monkeypatch):
    _plan_then_apply()
    monkeypatch.setattr(airflow_client, "count_active_runs", lambda dag_id: 1)
    r = client.post("/api/trigger/test-run", json={"dag_id": "daily_elt_sales"})
    assert r.status_code == 409
    assert "already has a run in progress" in r.json()["detail"]


def test_trigger_test_run_route_404_when_no_dag_compiled_yet():
    r = client.post("/api/trigger/test-run", json={})
    assert r.status_code == 404



def test_dags_route_returns_list(monkeypatch):
    monkeypatch.setattr(airflow_client, "list_dags", lambda: [{"dag_id": "a"}])
    r = client.get("/api/dags")
    assert r.status_code == 200
    assert r.json() == {"dags": [{"dag_id": "a"}]}


def test_dags_route_filters_out_static_dag_ids(monkeypatch):
    monkeypatch.setattr(airflow_client, "list_dags", lambda: [{"dag_id": "a"}, {"dag_id": "preflight_check"}])
    r = client.get("/api/dags")
    assert r.status_code == 200
    assert r.json() == {"dags": [{"dag_id": "a"}]}


def test_trigger_test_run_rejects_static_dag_id():
    r = client.post("/api/trigger/test-run", json={"dag_id": "preflight_check"})
    assert r.status_code == 400
    assert "static/internal" in r.json()["detail"]


def test_dag_run_logs_route_returns_lines_and_state(monkeypatch):
    monkeypatch.setattr(airflow_client, "get_dag_run_state", lambda dag_id, run_id: "running")
    monkeypatch.setattr(airflow_client, "get_task_log",
                        lambda dag_id, run_id, task_id: ["l1", "l2"])
    r = client.get("/api/dag-run/d/r/logs")
    assert r.status_code == 200
    body = r.json()
    assert body["lines"] == ["l1", "l2"]
    assert body["next_offset"] == 2
    assert body["state"] == "running"
    assert body["task_id"] == "dbt_build"
    assert body["tasks"] == []
    assert body["error_summary"] is None
    assert body["success_summary"] is None


def test_dag_run_logs_route_offset_slices_already_seen_lines(monkeypatch):
    monkeypatch.setattr(airflow_client, "get_dag_run_state", lambda dag_id, run_id: "running")
    monkeypatch.setattr(airflow_client, "get_task_log",
                        lambda dag_id, run_id, task_id: ["l1", "l2", "l3"])
    r = client.get("/api/dag-run/d/r/logs?offset=1")
    assert r.json()["lines"] == ["l2", "l3"]


# ---- Task 7 review fix (Important 2): lỗi HTTP/transport khi gọi Airflow phải map
# thành 502 (upstream lỗi thật), KHÔNG được rơi xuống 500 generic ----

def test_trigger_test_run_route_maps_airflow_connection_failure_to_502(monkeypatch):
    _plan_then_apply()
    monkeypatch.setattr(airflow_client, "count_active_runs", lambda dag_id: 0)

    def boom(dag_id, conf=None):
        raise requests.exceptions.ConnectionError("refused")

    monkeypatch.setattr(airflow_client, "trigger_dag_run", boom)
    r = client.post("/api/trigger/test-run", json={})
    assert r.status_code == 502



def test_dags_route_maps_airflow_connection_failure_to_502(monkeypatch):
    def boom():
        raise requests.exceptions.ConnectionError("refused")

    monkeypatch.setattr(airflow_client, "list_dags", boom)
    r = client.get("/api/dags")
    assert r.status_code == 502


def test_dag_run_logs_route_maps_state_call_failure_to_502(monkeypatch):
    def boom(dag_id, run_id):
        raise requests.exceptions.ConnectionError("refused")

    monkeypatch.setattr(airflow_client, "get_dag_run_state", boom)
    r = client.get("/api/dag-run/d/r/logs")
    assert r.status_code == 502


def test_dag_run_logs_route_maps_non_404_task_log_failure_to_502(monkeypatch):
    """5xx/timeout khi lấy log KHÔNG được nuốt im lặng thành lines=[] — chỉ 404
    (task chưa chạy tới) mới được coi là "chưa có log"."""
    monkeypatch.setattr(airflow_client, "get_dag_run_state", lambda dag_id, run_id: "running")

    def boom(dag_id, run_id, task_id):
        raise requests.exceptions.ConnectionError("refused")

    monkeypatch.setattr(airflow_client, "get_task_log", boom)
    r = client.get("/api/dag-run/d/r/logs")
    assert r.status_code == 502


def test_dag_run_logs_route_task_not_started_yet_returns_empty_lines_not_error(monkeypatch):
    """404 khi task chưa chạy tới -> hành vi gốc theo brief vẫn giữ: trả lines=[],
    KHÔNG phải lỗi 502 (phân biệt với các lỗi HTTP/transport thật ở trên)."""
    monkeypatch.setattr(airflow_client, "get_dag_run_state", lambda dag_id, run_id: "running")
    err = requests.exceptions.HTTPError()
    err.response = SimpleNamespace(status_code=404)

    def boom(dag_id, run_id, task_id):
        raise err

    monkeypatch.setattr(airflow_client, "get_task_log", boom)
    r = client.get("/api/dag-run/d/r/logs")
    assert r.status_code == 200
    body = r.json()
    assert body["lines"] == [] and body["state"] == "running"


def test_workspace_source_compiled_not_found():
    r = client.get("/api/workspace/sources/non_existent_source/compiled")
    assert r.status_code == 404


def test_workspace_source_compiled_success():
    _plan_then_apply()
    r = client.get("/api/workspace/sources/orders/compiled")
    assert r.status_code == 200
    body = r.json()
    assert body["name"] == "orders"
    assert body["path"] == "build/sources/orders.py"
    assert "dlt source: orders" in body["code"]
    assert "build_resource" in body["code"]


def test_source_detail_endpoint_not_found():
    r = client.get("/api/ingestion/sources/non_existent_source/detail")
    assert r.status_code == 404


def test_source_detail_endpoint_success(monkeypatch):
    mock_detail = {
        "source": {
            "name": "orders",
            "pipeline": "sales",
            "dag_id": "daily_elt_sales",
            "source_type": "navision",
            "dest_table": "orders",
        },
        "kpi": {
            "task_state": "success",
            "total_rows": 100,
        },
        "loads": [],
        "runs": [],
        "schema": {"columns": [], "versions": []},
        "files": [],
    }
    from app import api
    monkeypatch.setattr(api, "get_source_detail", lambda name: mock_detail if name == "orders" else None)

    r = client.get("/api/ingestion/sources/orders/detail")
    assert r.status_code == 200
    body = r.json()
    assert body["source"]["name"] == "orders"
    assert body["kpi"]["total_rows"] == 100


def test_workspace_models_list_is_lightweight():
    p, a = _plan_then_apply()
    r = client.get("/api/workspace/models")
    assert r.status_code == 200
    models = r.json().get("models", [])
    for m in models:
        assert "spec" not in m
        assert "name" in m
        assert "layer" in m
        assert "has_sql" in m


def test_workspace_model_detail_and_compiled():
    e = {
        "system.yaml": yaml.safe_dump({"kind": "system", "version": 1,
                                       "metadata": {"name": "ws"}, "spec": {}}),
        "pipelines/sales/models/stg_test.yaml": yaml.safe_dump({
            "kind": "dbt_model", "version": 1,
            "metadata": {"name": "stg_test", "pipeline": "sales"},
            "spec": {"layer": "staging", "sql": "select 1 as test_col", "tags": ["sales"]}}),
    }
    z = zip_entries(e)
    p = client.post("/api/plan", files={"file": ("b.zip", z, "application/zip")}).json()
    client.post("/api/apply", json={"plan_id": p["plan_id"]})

    # Detail endpoint
    r_detail = client.get("/api/workspace/models/stg_test")
    assert r_detail.status_code == 200
    detail = r_detail.json()
    assert detail["name"] == "stg_test"
    assert detail["spec"]["sql"] == "select 1 as test_col"

    # Detail 404
    assert client.get("/api/workspace/models/non_existent").status_code == 404

    # Compiled endpoint
    r_comp = client.get("/api/workspace/models/stg_test/compiled")
    assert r_comp.status_code == 200
    assert "select 1 as test_col" in r_comp.json()["compiled_sql"]

    # Compiled 404
    assert client.get("/api/workspace/models/non_existent/compiled").status_code == 404


def test_create_dag_downstream_payload():
    _plan_then_apply()
    # Update existing DAG with exact Downstream payload structure from frontend modal
    payload = {
        "name": "daily_elt_sales",
        "spec": {
            "dag_id": "daily_elt_sales",
            "schedule": "@daily",
            "dlt_sources": ["orders"],
            "dbt_selector": "source:raw.orders+",
            "notify_command": "echo 'done'"
        }
    }
    r = client.post("/api/workspace/dags", json=payload)
    assert r.status_code == 200
    res = r.json()
    assert res.get("errors") == []
    assert res["plan_id"] is not None

def test_trigger_preflight_unknown_connection_returns_404(monkeypatch):
    from app.config import Settings
    monkeypatch.setattr("app.config.get_settings", lambda: Settings(connection_names="navision_prod"))
    r = client.post("/api/trigger/preflight", json={
        "connection": "unknown_conn_xyz",
        "table": "orders"
    })
    assert r.status_code == 404
    assert "không tồn tại" in r.json()["detail"]


def test_trigger_preflight_malicious_table_name_returns_400(monkeypatch):
    from app.config import Settings
    monkeypatch.setattr("app.config.get_settings", lambda: Settings(connection_names="mysql_orders"))
    r = client.post("/api/trigger/preflight", json={
        "connection": "mysql_orders",
        "table": "orders; drop table users"
    })
    assert r.status_code == 400
    assert "không hợp lệ" in r.json()["detail"]


def test_trigger_preflight_happy_path(monkeypatch):
    from app.config import Settings
    monkeypatch.setattr("app.config.get_settings", lambda: Settings(connection_names="mysql_orders"))
    captured = {}
    def mock_trigger(dag_id, conf=None):
        captured["dag_id"] = dag_id
        captured["conf"] = conf
        return "preflight_run_123"
    monkeypatch.setattr(airflow_client, "trigger_dag_run", mock_trigger)

    r = client.post("/api/trigger/preflight", json={
        "connection": "mysql_orders",
        "table": "orders",
        "incremental_key": "updated_at",
        "primary_key": "id"
    })
    assert r.status_code == 200
    data = r.json()
    assert data["dag_id"] == "preflight_check"
    assert data["dag_run_id"] == "preflight_run_123"
    assert captured["dag_id"] == "preflight_check"
    assert captured["conf"]["connection"] == "mysql_orders"
    assert captured["conf"]["table"] == "orders"
    assert captured["conf"]["incremental_key"] == "updated_at"
