"""Pipelines, Airflow DAG execution/monitoring, logs, live node status & dlt ingestion runtime endpoints."""

from __future__ import annotations

import json
import logging
import re

import requests
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from app.bundle.validator import NAME_RE
from app.compiler.dbt_manifest_lineage import find_downstream_models_from_lineage
from app.services import airflow_client, store
from app.services.catalog import get_connection
from app.services.connections import list_connection_names
from app.services.ingestion_activity import build_ingestion_activity, get_execution_policy
from app.services.ingestion_status import get_ingestion_runtime_status, get_source_detail

logger = logging.getLogger(__name__)
router = APIRouter(tags=["pipelines"])

# DAG tĩnh nằm trong git (backend/airflow/dags/), KHÔNG do compiler sinh ra.
STATIC_DAG_IDS: frozenset[str] = frozenset({"preflight_check", "adhoc_ingest", "adhoc_dbt"})

IDENTIFIER_RE = re.compile(r"^[A-Za-z_][A-Za-z0-9_$]*$")

_DBT_LOG_START_RE = re.compile(r"\d+ of \d+ START \w+ \w+ model (?:[a-zA-Z0-9_]+\.)?([a-zA-Z0-9_]+)")
_DBT_LOG_OK_RE = re.compile(r"\d+ of \d+ OK created \w+ \w+ model (?:[a-zA-Z0-9_]+\.)?([a-zA-Z0-9_]+)")
_DBT_LOG_ERR_RE = re.compile(r"\d+ of \d+ ERROR creating \w+ \w+ model (?:[a-zA-Z0-9_]+\.)?([a-zA-Z0-9_]+)")
_DBT_LOG_SKIP_RE = re.compile(r"\d+ of \d+ SKIP \w+ \w+ model (?:[a-zA-Z0-9_]+\.)?([a-zA-Z0-9_]+)")


class TriggerRunRequest(BaseModel):
    """Hợp nhất 2 chế độ gọi POST /api/trigger/run:
    - Truyền `source`: chạy ad-hoc production ingest cho source + downstream dbt.
    - Truyền `dag_id` (+ `test`): chạy batch DAG hoặc smoke test DAG.
    """

    dag_id: str | None = None
    test: bool = False
    source: str | None = None


class PreflightBody(BaseModel):
    connection: str
    table: str
    source_schema: str | None = None
    incremental_key: str | None = None
    primary_key: str | list[str] | None = None


class SourceRunBody(BaseModel):
    # Mặc định THỬ: add_limit(100) + dataset raw_smoke -> không bao giờ chạm schema raw.
    test: bool = True
    with_dbt: bool = False


def map_airflow_error(e: requests.exceptions.RequestException) -> HTTPException:
    """Lỗi transport/HTTP khi gọi Airflow REST phải trả 502 (không lộ URL nội bộ)."""
    logger.warning("Airflow REST API unreachable: %s", e)
    return HTTPException(status_code=502, detail="Airflow REST API unreachable — check control plane logs")


def _require_valid_active_dag_id(dag_id: str) -> str:
    if not NAME_RE.match(dag_id):
        raise HTTPException(status_code=400, detail=f"dag_id '{dag_id}' không hợp lệ")
    if dag_id in STATIC_DAG_IDS:
        return dag_id
    active_dags = store.get_active_dag_ids()
    if dag_id not in active_dags:
        raise HTTPException(status_code=404, detail=f"DAG '{dag_id}' không tồn tại hoặc chưa active trong workspace")
    return dag_id


def _bundle_doc_or_404(kind: str, name: str):
    doc = next((d for d in store.get_workspace_docs() if d.kind == kind and d.metadata.name == name), None)
    if doc is None:
        raise HTTPException(status_code=404, detail=f"{kind} '{name}' không có trong workspace đang active")
    return doc


def parse_dbt_log_for_live_models(log_lines: list[str]) -> dict[str, str]:
    """Parse dbt stdout log lines to determine real-time execution status of models."""
    model_status: dict[str, str] = {}
    for line in log_lines:
        if m := _DBT_LOG_START_RE.search(line):
            model_status[m.group(1)] = "running"
        elif m := _DBT_LOG_OK_RE.search(line):
            model_status[m.group(1)] = "success"
        elif m := _DBT_LOG_ERR_RE.search(line):
            model_status[m.group(1)] = "failed"
        elif m := _DBT_LOG_SKIP_RE.search(line):
            model_status[m.group(1)] = "skipped"
    return model_status


@router.get("/ingestion/status")
def ingestion_status():
    """Retrieve combined 3-layer runtime status for all sources."""
    return get_ingestion_runtime_status()


@router.get("/ingestion/activity")
def ingestion_activity(selected_source: str | None = None, recent_limit: int = 50):
    recent_limit = min(max(1, recent_limit), 100)
    return build_ingestion_activity(selected_source, recent_limit).model_dump()


@router.get("/ingestion/sources/{name}/detail")
def source_detail_endpoint(name: str):
    """Retrieve in-depth 5-layer dlt & Airflow runtime detail for a specific source."""
    res = get_source_detail(name)
    if res is None:
        raise HTTPException(status_code=404, detail=f"Source '{name}' không tồn tại trong Workspace")
    return res


@router.post("/sources/{name}/run")
def run_source(name: str, body: SourceRunBody):
    """Chạy một dlt source đơn lẻ (adhoc_ingest). KHÔNG yêu cầu thuộc DAG nào."""
    policy = get_execution_policy(name)
    if not policy.can_run:
        raise HTTPException(
            status_code=429,
            detail={
                "message": policy.reason,
                "retry_after_seconds": policy.retry_after_seconds,
            },
        )

    _bundle_doc_or_404("dlt_source", name)
    conf = {"source": name, "test": body.test, "with_dbt": body.with_dbt}
    try:
        dag_run_id = airflow_client.trigger_dag_run("adhoc_ingest", conf=conf)
    except requests.exceptions.RequestException as e:
        raise map_airflow_error(e) from e

    return {
        "dag_id": "adhoc_ingest",
        "dag_run_id": dag_run_id,
        "task_id": "dlt_ingest",
        "test": body.test,
        "with_dbt": body.with_dbt,
    }


def _trigger_source_production_run(source_name: str) -> dict:
    docs = store.get_workspace_docs()
    source_doc = next((d for d in docs if d.kind == "dlt_source" and d.metadata.name == source_name), None)
    if not source_doc:
        raise HTTPException(status_code=404, detail=f"Source '{source_name}' không tồn tại trong workspace")

    spec = (
        source_doc.spec
        if isinstance(source_doc.spec, dict)
        else (source_doc.spec.model_dump() if hasattr(source_doc.spec, "model_dump") else {})
    )
    dest_table = spec.get("dest_table") or spec.get("table") or source_name
    downstream_list = find_downstream_models_from_lineage(dest_table, store.get_current_dbt_lineage())

    try:
        dag_run_id = airflow_client.trigger_dag_run(
            "adhoc_ingest",
            conf={"source": source_name, "test": False, "with_dbt": True},
        )
    except requests.exceptions.RequestException as e:
        raise map_airflow_error(e) from e

    return {
        "dag_id": "adhoc_ingest",
        "dag_run_id": dag_run_id,
        "state": "queued",
        "triggered_by": "upload",
        "downstream_models": downstream_list,
        "skip_dbt": False,
    }


@router.post("/trigger/run")
def trigger_run(body: TriggerRunRequest):
    """Trigger chạy DAG batch/test hoặc chạy nạp thật 1 source qua `adhoc_ingest`."""
    if body.source:
        return _trigger_source_production_run(body.source)

    dag_ids = store.get_active_dag_ids()
    dag_id = body.dag_id or (dag_ids[0] if dag_ids else None)
    if not dag_id:
        raise HTTPException(status_code=404, detail="chưa có DAG compiled nào — Apply bundle trước")
    if dag_id in STATIC_DAG_IDS:
        raise HTTPException(
            status_code=400,
            detail=f"DAG '{dag_id}' là static/internal check — không thể trigger qua test-run (dùng /api/trigger/preflight)",
        )
    _require_valid_active_dag_id(dag_id)

    try:
        if airflow_client.count_active_runs(dag_id) > 0:
            raise HTTPException(
                status_code=409,
                detail=f"DAG '{dag_id}' already has a run in progress",
            )
    except requests.exceptions.RequestException as e:
        raise map_airflow_error(e) from e

    try:
        conf = {"test": True} if body.test else {}
        dag_run_id = airflow_client.trigger_dag_run(dag_id, conf=conf)
    except requests.exceptions.RequestException as e:
        raise map_airflow_error(e) from e
    return {"dag_id": dag_id, "dag_run_id": dag_run_id}


@router.post("/trigger/preflight")
def trigger_preflight(body: PreflightBody):
    known_conns = set(list_connection_names())
    if body.connection not in known_conns:
        raise HTTPException(
            status_code=404,
            detail=f"Connection '{body.connection}' not found in connection registry. Known: {sorted(known_conns)}",
        )

    for field_name, val in [
        ("table", body.table),
        ("source_schema", body.source_schema),
        ("incremental_key", body.incremental_key),
    ]:
        if val and not IDENTIFIER_RE.match(val):
            raise HTTPException(
                status_code=400,
                detail=f"Trường '{field_name}' có giá trị '{val}' không hợp lệ (phải khớp identifier regex)",
            )

    if body.primary_key:
        pks = [body.primary_key] if isinstance(body.primary_key, str) else body.primary_key
        for pk in pks:
            if not IDENTIFIER_RE.match(pk):
                raise HTTPException(
                    status_code=400,
                    detail=f"Primary key '{pk}' không hợp lệ (phải khớp identifier regex)",
                )

    try:
        try:
            airflow_client.pause_dag("preflight_check", False)
        except Exception as exc:
            logger.debug("Best-effort operation failed", exc_info=exc)
        dag_run_id = airflow_client.trigger_dag_run("preflight_check", conf=body.model_dump())
    except requests.exceptions.RequestException as e:
        raise map_airflow_error(e) from e
    return {"dag_id": "preflight_check", "dag_run_id": dag_run_id}


@router.get("/dags")
def dags():
    try:
        all_dags = airflow_client.list_dags()
        return {"dags": [d for d in all_dags if d.get("dag_id") not in STATIC_DAG_IDS]}
    except requests.exceptions.RequestException as e:
        raise map_airflow_error(e) from e


@router.get("/dags/{dag_id}/runs")
def dag_runs(dag_id: str, limit: int = 5):
    _require_valid_active_dag_id(dag_id)
    limit = min(max(1, limit), 100)
    try:
        return {"dag_runs": airflow_client.list_dag_runs(dag_id, limit=limit)}
    except requests.exceptions.RequestException as e:
        raise map_airflow_error(e) from e


@router.get("/runs/recent")
def recent_dag_runs(limit: int = 50):
    """List up to 50 most recent DAG runs across all active DAGs."""
    limit = min(max(1, limit), 50)
    try:
        runs = airflow_client.list_recent_dag_runs(limit=limit)
        filtered = [r for r in runs if r.get("dag_id") not in STATIC_DAG_IDS]
        return {"dag_runs": filtered}
    except requests.exceptions.RequestException as e:
        raise map_airflow_error(e) from e


@router.post("/dags/{dag_id}/pause")
def pause_dag_route(dag_id: str, is_paused: bool = True):
    _require_valid_active_dag_id(dag_id)
    try:
        return airflow_client.pause_dag(dag_id, is_paused)
    except requests.exceptions.RequestException as e:
        raise map_airflow_error(e) from e


@router.post("/dags/{dag_id}/runs/{dag_run_id}/stop")
def stop_dag_run_route(dag_id: str, dag_run_id: str):
    """Stop/cancel a running or queued DAG run in Airflow 3."""
    _require_valid_active_dag_id(dag_id)
    try:
        res = airflow_client.stop_dag_run(dag_id, dag_run_id)
        return {
            "dag_id": dag_id,
            "dag_run_id": dag_run_id,
            "state": res.get("state", "failed"),
            "message": "DAG run stopped successfully",
        }
    except requests.exceptions.RequestException as e:
        raise map_airflow_error(e) from e


@router.delete("/dags/{dag_id}")
def delete_airflow_dag_route(dag_id: str):
    """Xóa DAG khỏi Airflow metadata database."""
    if not NAME_RE.match(dag_id):
        raise HTTPException(status_code=400, detail=f"dag_id '{dag_id}' không hợp lệ")
    if dag_id in STATIC_DAG_IDS:
        raise HTTPException(status_code=400, detail=f"Không thể xóa static DAG '{dag_id}'")

    try:
        return airflow_client.delete_dag(dag_id)
    except requests.exceptions.RequestException as e:
        if hasattr(e, "response") and e.response is not None and e.response.status_code == 404:
            return {"status": "deleted", "dag_id": dag_id}
        raise map_airflow_error(e) from e


@router.get("/dag-run/{dag_id}/{dag_run_id}/logs")
def dag_run_logs(dag_id: str, dag_run_id: str, task_id: str = "dbt_build", offset: int = 0):
    """Polling log có offset cho một task trong DAG Run."""
    if not NAME_RE.match(dag_id):
        raise HTTPException(status_code=400, detail=f"dag_id '{dag_id}' không hợp lệ")

    try:
        state = airflow_client.get_dag_run_state(dag_id, dag_run_id)
    except requests.exceptions.RequestException as e:
        raise map_airflow_error(e) from e

    available_tasks: list[str] = []
    try:
        tis = airflow_client.list_task_instances(dag_id, dag_run_id)
        available_tasks = [str(t["task_id"]) for t in tis if t.get("task_id")]
    except Exception as exc:
        logger.debug("Best-effort operation failed", exc_info=exc)

    target_task = task_id or ""
    if not target_task or (target_task == "dbt_build" and available_tasks and "dbt_build" not in available_tasks):
        candidates = [t for t in available_tasks if t != "refresh_notify"]
        target_task = candidates[0] if candidates else (available_tasks[0] if available_tasks else "dbt_build")

    try:
        lines = airflow_client.get_task_log(dag_id, dag_run_id, target_task)
    except requests.exceptions.HTTPError as e:
        if e.response is not None and e.response.status_code == 404:
            lines = []
        else:
            raise map_airflow_error(e) from e
    except requests.exceptions.RequestException as e:
        raise map_airflow_error(e) from e

    error_summary = None
    success_summary = None

    if state == "failed":
        for line in reversed(lines):
            clean = line.strip()
            if clean.startswith("::") or "Log message source" in clean or "TaskInstance Finished" in clean:
                continue
            if any(kw in clean.lower() for kw in ("error", "fail", "exception", "traceback", "denied", "fatal")):
                error_summary = clean
                if " [error" in error_summary:
                    error_summary = "[error" + error_summary.split(" [error", 1)[-1]
                elif " [info" in error_summary and "error" in error_summary.lower():
                    error_summary = error_summary.split(" [info", 1)[-1].strip()
                break
        if not error_summary:
            error_summary = f"Task '{target_task}' failed with execution error"
    elif state == "success":
        for line in reversed(lines):
            clean = line.strip()
            if "Done. PASS=" in clean or "Completed successfully" in clean or "Finished running" in clean:
                success_summary = clean.split("]")[-1].strip() if "]" in clean else clean
                break
            if "Done. Returned value was:" in clean:
                success_summary = "Execution completed successfully"
                break
        if not success_summary:
            success_summary = "Execution completed successfully"

    return {
        "lines": lines[offset:],
        "next_offset": len(lines),
        "state": state,
        "task_id": target_task,
        "tasks": available_tasks,
        "error_summary": error_summary,
        "success_summary": success_summary,
    }


@router.get("/dags/{dag_id}/runs/{dag_run_id}/tasks")
def dag_run_tasks(dag_id: str, dag_run_id: str):
    """Trả về danh sách task instances thực tế của một DAG Run."""
    if not NAME_RE.match(dag_id):
        raise HTTPException(status_code=400, detail=f"dag_id '{dag_id}' không hợp lệ")
    try:
        tis = airflow_client.list_task_instances(dag_id, dag_run_id)
        return {"tasks": [t.get("task_id") for t in tis if t.get("task_id")]}
    except Exception:
        return {"tasks": []}


@router.get("/dag-run/{dag_id}/{dag_run_id}/dbt-results")
def dag_run_dbt_results(dag_id: str, dag_run_id: str, task_id: str = "dbt_build"):
    """Per-model dbt status, đọc trực tiếp `run_results.json` của dbt."""
    if not NAME_RE.match(dag_id):
        raise HTTPException(status_code=400, detail=f"dag_id '{dag_id}' không hợp lệ")

    path = store.dbt_run_dir(dag_id, dag_run_id) / "run_results.json"
    if not path.is_file():
        return {"results": None, "error": "dbt chưa ghi run_results.json cho run này"}
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as e:
        logger.warning("Failed to read %s: %s", path, e)
        return {"results": None, "error": "Unable to read run_results.json"}

    results = [
        {
            "node": (r.get("unique_id") or "").split(".")[-1],
            "resource_type": (r.get("unique_id") or "").split(".")[0],
            "status": r.get("status"),
            "execution_time": round(r.get("execution_time") or 0, 2),
            "message": (r.get("message") or "")[:300],
        }
        for r in data.get("results", [])
    ]
    return {"results": results, "error": None}


@router.get("/dags/{dag_id}/runs/{dag_run_id}/nodes-status")
def dag_run_nodes_status(dag_id: str, dag_run_id: str):
    """Aggregate per-node live status for Lineage Graph across dlt tasks and dbt models."""
    if not NAME_RE.match(dag_id):
        raise HTTPException(status_code=400, detail=f"dag_id '{dag_id}' không hợp lệ")

    try:
        dag_state = airflow_client.get_dag_run_state(dag_id, dag_run_id)
    except requests.exceptions.RequestException as e:
        raise map_airflow_error(e) from e

    try:
        tis = airflow_client.list_task_instances(dag_id, dag_run_id)
    except requests.exceptions.RequestException:
        tis = []

    nodes_status: dict[str, str] = {}
    dbt_task = None

    for ti in tis:
        t_id = ti.get("task_id", "")
        t_state = ti.get("state", "queued")
        if t_state in ("success", "failed", "running", "queued", "skipped"):
            mapped_state = t_state
        elif t_state == "upstream_failed":
            mapped_state = "failed"
        else:
            mapped_state = "queued"

        if t_id.startswith("dlt_"):
            source_name = t_id[4:]
            nodes_status[f"source.{source_name}"] = mapped_state
            nodes_status[f"raw.{source_name}"] = mapped_state
        elif t_id == "dbt_build":
            dbt_task = ti

    run_results_file = store.dbt_run_dir(dag_id, dag_run_id) / "run_results.json"
    dbt_results_parsed = False
    if run_results_file.is_file():
        try:
            data = json.loads(run_results_file.read_text(encoding="utf-8"))
            for r in data.get("results", []):
                uid = r.get("unique_id") or ""
                if uid.startswith("model."):
                    model_name = uid.split(".")[-1]
                    raw_status = r.get("status")
                    if raw_status in ("success", "pass"):
                        nodes_status[model_name] = "success"
                    elif raw_status in ("error", "failed"):
                        nodes_status[model_name] = "failed"
                    elif raw_status == "skipped":
                        nodes_status[model_name] = "skipped"
            dbt_results_parsed = True
        except Exception as e:
            logger.warning("Error reading run_results.json in nodes-status: %s", e)

    if not dbt_results_parsed:
        dbt_state = dbt_task.get("state") if dbt_task else "queued"
        if dbt_state == "running" or (dbt_state == "failed" and dag_state == "failed"):
            try:
                log_lines = airflow_client.get_task_log(dag_id, dag_run_id, "dbt_build")
                nodes_status.update(parse_dbt_log_for_live_models(log_lines))
            except Exception as exc:
                logger.debug("Best-effort operation failed", exc_info=exc)

    lineage = store.get_current_dbt_lineage()
    if dag_state in ("running", "queued"):
        if isinstance(lineage, dict):
            for n in lineage.get("nodes", []):
                n_id = n.get("id")
                if n_id and n_id not in nodes_status:
                    nodes_status[n_id] = "queued"
        try:
            for doc in store.get_workspace_docs():
                if getattr(doc, "kind", None) == "model" and doc.metadata.name not in nodes_status:
                    nodes_status[doc.metadata.name] = "queued"
        except Exception as exc:
            logger.debug("Best-effort operation failed", exc_info=exc)
    elif dag_state == "success":
        if isinstance(lineage, dict):
            for n in lineage.get("nodes", []):
                n_id = n.get("id")
                if n_id and nodes_status.get(n_id) != "failed":
                    nodes_status[n_id] = "success"
        for k, v in list(nodes_status.items()):
            if v in ("running", "queued"):
                nodes_status[k] = "success"
    elif dag_state == "failed":
        for k, v in list(nodes_status.items()):
            if v == "running":
                nodes_status[k] = "failed"

    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT table_name FROM information_schema.tables
                    WHERE table_schema = 'raw' AND table_type = 'BASE TABLE';
                    """
                )
                for (t_name,) in cur.fetchall():
                    raw_key = f"raw.{t_name}"
                    if nodes_status.get(raw_key) in (None, "queued"):
                        nodes_status[raw_key] = "success"
                    if nodes_status.get(f"source.{t_name}") in (None, "queued"):
                        nodes_status[f"source.{t_name}"] = "success"
    except Exception as e:
        logger.debug("Error checking raw tables for decoupled node status: %s", e)

    return {
        "dag_id": dag_id,
        "dag_run_id": dag_run_id,
        "dag_state": dag_state,
        "nodes": nodes_status,
        "tasks": tis,
    }
