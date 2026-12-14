from unittest.mock import patch
import json
from fastapi.testclient import TestClient
from app.main import app

client = TestClient(app)

MOCK_LINEAGE = {
    "nodes": [
        {"id": "stg_mysql_sales", "layer": "staging"},
        {"id": "stg_mssql_sales", "layer": "staging"},
        {"id": "fact_unified_sales", "layer": "dwh"},
        {"id": "mart_regional_sales", "layer": "mart"},
    ],
    "edges": []
}


def test_nodes_status_ingestion_running():
    mock_tis = [
        {"task_id": "dlt_mysql_sales_orders", "state": "running", "duration": None},
        {"task_id": "dlt_mssql_sales_orders", "state": "queued", "duration": None},
        {"task_id": "dbt_build", "state": "queued", "duration": None},
        {"task_id": "refresh_notify", "state": "queued", "duration": None},
    ]

    with patch("app.airflow_client.list_task_instances", return_value=mock_tis), \
         patch("app.airflow_client.get_dag_run_state", return_value="running"), \
         patch("app.store.get_current_dbt_lineage", return_value=MOCK_LINEAGE):
        res = client.get("/api/dags/hourly_sales_sync/runs/manual__1/nodes-status")
        assert res.status_code == 200
        data = res.json()
        assert data["dag_id"] == "hourly_sales_sync"
        assert data["dag_state"] == "running"
        assert data["nodes"]["source.mysql_sales_orders"] == "running"
        assert data["nodes"]["raw.mysql_sales_orders"] == "running"
        assert data["nodes"]["source.mssql_sales_orders"] == "queued"
        assert data["nodes"]["raw.mssql_sales_orders"] == "queued"
        # dbt models should be queued
        assert data["nodes"]["stg_mysql_sales"] == "queued"
        assert data["nodes"]["fact_unified_sales"] == "queued"
        assert data["nodes"]["mart_regional_sales"] == "queued"


def test_nodes_status_dbt_running_with_logs():
    mock_tis = [
        {"task_id": "dlt_mysql_sales_orders", "state": "success", "duration": 3.2},
        {"task_id": "dlt_mssql_sales_orders", "state": "success", "duration": 4.1},
        {"task_id": "dbt_build", "state": "running", "duration": None},
        {"task_id": "refresh_notify", "state": "queued", "duration": None},
    ]

    mock_logs = [
        "1 of 4 START sql view model staging.stg_mysql_sales ............................ [RUN]",
        "1 of 4 OK created sql view model staging.stg_mysql_sales ....................... [CREATE VIEW in 0.20s]",
        "2 of 4 START sql incremental model dwh.fact_unified_sales ...................... [RUN]",
    ]

    with patch("app.airflow_client.list_task_instances", return_value=mock_tis), \
         patch("app.airflow_client.get_dag_run_state", return_value="running"), \
         patch("app.airflow_client.get_task_log", return_value=mock_logs), \
         patch("app.store.get_current_dbt_lineage", return_value=MOCK_LINEAGE):
        res = client.get("/api/dags/hourly_sales_sync/runs/manual__1/nodes-status")
        assert res.status_code == 200
        data = res.json()
        assert data["nodes"]["source.mysql_sales_orders"] == "success"
        assert data["nodes"]["raw.mysql_sales_orders"] == "success"
        assert data["nodes"]["stg_mysql_sales"] == "success"
        assert data["nodes"]["fact_unified_sales"] == "running"
        assert data["nodes"]["mart_regional_sales"] == "queued"


def test_nodes_status_completed_with_run_results(tmp_path):
    mock_tis = [
        {"task_id": "dlt_mysql_sales_orders", "state": "success", "duration": 3.2},
        {"task_id": "dlt_mssql_sales_orders", "state": "success", "duration": 4.1},
        {"task_id": "dbt_build", "state": "success", "duration": 12.0},
        {"task_id": "refresh_notify", "state": "success", "duration": 0.5},
    ]

    mock_results = {
        "results": [
            {"unique_id": "model.platform_dwh.stg_mysql_sales", "status": "success", "execution_time": 0.2},
            {"unique_id": "model.platform_dwh.stg_mssql_sales", "status": "success", "execution_time": 0.2},
            {"unique_id": "model.platform_dwh.fact_unified_sales", "status": "success", "execution_time": 0.4},
            {"unique_id": "model.platform_dwh.mart_regional_sales", "status": "success", "execution_time": 0.1},
        ]
    }

    run_dir = tmp_path / "hourly_sales_sync" / "manual__1"
    run_dir.mkdir(parents=True, exist_ok=True)
    (run_dir / "run_results.json").write_text(json.dumps(mock_results))

    with patch("app.airflow_client.list_task_instances", return_value=mock_tis), \
         patch("app.airflow_client.get_dag_run_state", return_value="success"), \
         patch("app.store.dbt_run_dir", return_value=run_dir):
        res = client.get("/api/dags/hourly_sales_sync/runs/manual__1/nodes-status")
        assert res.status_code == 200
        data = res.json()
        assert data["dag_state"] == "success"
        assert data["nodes"]["source.mysql_sales_orders"] == "success"
        assert data["nodes"]["stg_mysql_sales"] == "success"
        assert data["nodes"]["fact_unified_sales"] == "success"
        assert data["nodes"]["mart_regional_sales"] == "success"


def test_workspace_model_execution_meta(tmp_path):
    from types import SimpleNamespace

    mock_doc = SimpleNamespace(
        kind="dbt_model",
        metadata=SimpleNamespace(name="stg_mysql_sales", pipeline="sales"),
        spec={"layer": "staging"},
    )
    mock_dag = SimpleNamespace(
        kind="dag",
        metadata=SimpleNamespace(name="hourly_sales_sync", pipeline="sales"),
        spec={"dag_id": "hourly_sales_sync"},
    )

    mock_results = {
        "metadata": {"generated_at": "2026-08-27T08:00:00Z"},
        "results": [
            {
                "unique_id": "model.platform_dwh.stg_mysql_sales",
                "status": "success",
                "execution_time": 0.45,
                "message": "CREATE VIEW",
            }
        ],
    }

    run_dir = tmp_path / "runs" / "hourly_sales_sync" / "manual__1"
    run_dir.mkdir(parents=True, exist_ok=True)
    (run_dir / "run_results.json").write_text(json.dumps(mock_results))

    with patch("app.store.get_workspace_docs", return_value=[mock_doc, mock_dag]), \
         patch("app.store.workspace_dir", return_value=tmp_path):
        res = client.get("/api/workspace/models/stg_mysql_sales/execution-meta")
        assert res.status_code == 200
        data = res.json()
        assert data["model_name"] == "stg_mysql_sales"
        assert data["status"] == "success"
        assert data["execution_time"] == 0.45
        assert data["generated_at"] == "2026-08-27T08:00:00Z"
        assert data["message"] == "CREATE VIEW"
        assert data["dag_id"] == "hourly_sales_sync"
        assert data["run_id"] == "manual__1"


def test_stop_dag_run_route():
    with patch("app.api._require_valid_active_dag_id", return_value="hourly_sales_sync"), \
         patch("app.airflow_client.stop_dag_run", return_value={"dag_id": "hourly_sales_sync", "dag_run_id": "manual__1", "state": "failed"}):
        res = client.post("/api/dags/hourly_sales_sync/runs/manual__1/stop")
        assert res.status_code == 200
        data = res.json()
        assert data["dag_id"] == "hourly_sales_sync"
        assert data["dag_run_id"] == "manual__1"
        assert data["state"] == "failed"


