"""dbt model CRUD, compiled SQL, execution metadata, data preview, tests & ad-hoc runs."""

from __future__ import annotations

import datetime
import json
import logging
from typing import Any, Literal

import psycopg2
import requests
from fastapi import APIRouter, HTTPException
from psycopg2 import sql
from psycopg2.extras import RealDictCursor
from pydantic import BaseModel

from app.bundle.model_edit import delete_model_from_bundle, upsert_model_in_bundle
from app.bundle.workspace_edit import get_current_bundle_entries
from app.core.config import get_settings, require_pg_creds
from app.routers.pipelines_router import map_airflow_error
from app.routers.workspace_router import plan_from_edited_entries
from app.services import store
from app.services.airflow_client import trigger_dag_run

logger = logging.getLogger(__name__)
router = APIRouter(tags=["dbt"])


class ModelUpsertBody(BaseModel):
    name: str
    spec: dict[str, Any]


class ModelRunBody(BaseModel):
    # "preview" = dbt show --limit 5: chạy SELECT thật, KHÔNG materialize.
    # "build" ghi vào schema thật -> UI phải hỏi xác nhận trước khi gọi.
    action: Literal["preview", "compile", "build", "test", "run"] = "preview"
    mode: Literal["only", "all", "custom"] | None = "only"
    select_expr: str | None = None
    models: list[str] | None = None


def _normalize_model_layer(layer: str | None) -> str:
    if layer in ("dimensions", "facts", "intermediate"):
        return "dwh"
    if layer == "marts":
        return "mart"
    return layer or "dwh"


@router.post("/workspace/models")
def workspace_upsert_model(body: ModelUpsertBody):
    """Upsert một dbt model (Model CRUD) và trả plan diff."""
    entries = get_current_bundle_entries()
    try:
        updated_entries = upsert_model_in_bundle(entries, body.name, body.spec)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from None
    return plan_from_edited_entries(updated_entries)


@router.delete("/workspace/models/{name}")
def workspace_delete_model(name: str):
    """Xóa một dbt model khỏi bundle và trả plan diff."""
    entries = get_current_bundle_entries()
    try:
        updated_entries = delete_model_from_bundle(entries, name)
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e)) from None
    return plan_from_edited_entries(updated_entries)


@router.get("/workspace/models")
def workspace_models():
    docs = store.get_workspace_docs()
    models = []
    for d in docs:
        if d.kind == "dbt_model":
            spec = d.spec or {}
            layer = _normalize_model_layer(spec.get("layer"))
            mat = spec.get("materialized") or ("table" if layer in ("dwh", "mart") else "view")
            models.append(
                {
                    "name": d.metadata.name,
                    "layer": layer,
                    "path": d.path,
                    "tags": spec.get("tags") or [],
                    "materialized": mat,
                    "has_sql": bool(spec.get("sql")),
                }
            )
    return {"models": models}


@router.get("/workspace/models/{name}")
def workspace_model_detail(name: str):
    docs = store.get_workspace_docs()
    doc = next((d for d in docs if d.kind == "dbt_model" and d.metadata.name == name), None)
    if doc is None:
        raise HTTPException(status_code=404, detail=f"Model '{name}' không tồn tại trong Workspace")
    spec = doc.spec or {}
    norm_layer = _normalize_model_layer(spec.get("layer"))
    return {
        "name": doc.metadata.name,
        "layer": norm_layer,
        "path": doc.path,
        "spec": {**spec, "layer": norm_layer},
    }


@router.get("/workspace/models/{name}/compiled")
def workspace_model_compiled(name: str):
    docs = store.get_workspace_docs()
    doc = next((d for d in docs if d.kind == "dbt_model" and d.metadata.name == name), None)
    if doc is None:
        raise HTTPException(status_code=404, detail=f"Model '{name}' không tồn tại trong Workspace")
    raw_layer = (doc.spec or {}).get("layer") or "staging"
    norm_layer = _normalize_model_layer(raw_layer)
    compiled_file = store.current_link() / "build" / "dbt" / "models" / norm_layer / f"{name}.sql"
    if not compiled_file.exists():
        compiled_file = store.current_link() / "build" / "dbt" / "models" / raw_layer / f"{name}.sql"
    if not compiled_file.exists():
        raise HTTPException(
            status_code=404,
            detail=f"Compiled SQL cho model '{name}' chưa tồn tại hoặc chưa được apply",
        )
    return {
        "name": name,
        "layer": norm_layer,
        "compiled_sql": compiled_file.read_text(encoding="utf-8"),
    }


@router.get("/workspace/models/{name}/execution-meta")
def workspace_model_execution_meta(name: str):
    """Retrieve last build metadata (status, duration, timestamp) for a model from dbt run_results.json."""
    docs = store.get_workspace_docs()
    doc = next((d for d in docs if d.kind in ("dbt_model", "dbt_seed") and d.metadata.name == name), None)
    if doc is None:
        raise HTTPException(status_code=404, detail=f"Model hoặc Seed '{name}' không tồn tại trong Workspace")

    pipeline_dag_id = None
    for d in docs:
        if d.kind == "dag":
            dspec = (
                d.spec if isinstance(d.spec, dict) else (d.spec.model_dump() if hasattr(d.spec, "model_dump") else {})
            )
            pipeline_dag_id = dspec.get("dag_id") or d.metadata.name
            break

    runs_base = store.workspace_dir() / "runs"
    latest_meta = {
        "model_name": name,
        "status": None,
        "execution_time": None,
        "generated_at": None,
        "message": None,
        "dag_id": pipeline_dag_id,
        "run_id": None,
    }

    if runs_base.is_dir():
        candidate_files = list(runs_base.glob("*/*/run_results.json"))
        try:
            candidate_files.sort(key=lambda p: p.stat().st_mtime, reverse=True)
        except OSError:
            pass

        for rr_file in candidate_files[:30]:
            try:
                data = json.loads(rr_file.read_text(encoding="utf-8"))
                for r in data.get("results", []):
                    unique_id = r.get("unique_id") or ""
                    if unique_id.split(".")[-1] == name:
                        return {
                            "model_name": name,
                            "status": r.get("status"),
                            "execution_time": round(r.get("execution_time") or 0, 2),
                            "generated_at": data.get("metadata", {}).get("generated_at"),
                            "message": r.get("message"),
                            "dag_id": rr_file.parent.parent.name,
                            "run_id": rr_file.parent.name,
                        }
            except (OSError, ValueError):
                continue

    return latest_meta


@router.get("/workspace/models/{name}/preview-data")
def workspace_model_preview_data(name: str, limit: int = 50):
    """Truy vấn dữ liệu thực tế từ PostgreSQL DWH cho model."""
    limit = min(max(1, limit), 500)
    docs = store.get_workspace_docs()
    doc = next((d for d in docs if d.kind == "dbt_model" and d.metadata.name == name), None)
    if doc is None:
        raise HTTPException(status_code=404, detail=f"Model '{name}' không tồn tại trong Workspace")
    raw_layer = (doc.spec or {}).get("layer") or "staging"
    norm_layer = _normalize_model_layer(raw_layer)

    try:
        creds = require_pg_creds(get_settings())
        conn = psycopg2.connect(
            host=creds.host,
            port=creds.port,
            dbname=creds.database,
            user=creds.username,
            password=creds.password,
            connect_timeout=5,
        )
    except Exception as err:
        return {
            "model_name": name,
            "layer": norm_layer,
            "has_data": False,
            "columns": [],
            "rows": [],
            "total_rows": 0,
            "message": f"Không thể kết nối DWH: {err}",
        }

    try:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(
                """
                SELECT table_type
                FROM information_schema.tables
                WHERE table_schema = %s AND table_name = %s
                """,
                (norm_layer, name),
            )
            tbl_info = cur.fetchone()
            if not tbl_info:
                return {
                    "model_name": name,
                    "layer": norm_layer,
                    "has_data": False,
                    "columns": [],
                    "rows": [],
                    "total_rows": 0,
                    "message": f"Model chưa được materialize trong schema '{norm_layer}'. Vui lòng bấm Build để tạo bảng/view.",
                }
            table_type = tbl_info["table_type"]

            cur.execute(
                """
                SELECT column_name, data_type
                FROM information_schema.columns
                WHERE table_schema = %s AND table_name = %s
                ORDER BY ordinal_position
                """,
                (norm_layer, name),
            )
            columns = [{"name": r["column_name"], "type": r["data_type"]} for r in cur.fetchall()]

            cur.execute(
                sql.SQL("SELECT count(*) as cnt FROM {}.{}").format(sql.Identifier(norm_layer), sql.Identifier(name))
            )
            cnt_row = cur.fetchone()
            total_rows = cnt_row["cnt"] if cnt_row else 0

            cur.execute(
                sql.SQL("SELECT * FROM {}.{} LIMIT %s").format(sql.Identifier(norm_layer), sql.Identifier(name)),
                (limit,),
            )
            rows = [
                {k: v.isoformat() if isinstance(v, (datetime.date, datetime.datetime)) else v for k, v in r.items()}
                for r in cur.fetchall()
            ]

            return {
                "model_name": name,
                "layer": norm_layer,
                "table_type": table_type,
                "has_data": True,
                "columns": columns,
                "rows": rows,
                "total_rows": total_rows,
                "message": None,
            }
    finally:
        conn.close()


@router.get("/workspace/models/{name}/tests")
def workspace_model_tests(name: str):
    """Trích xuất danh sách bài test gắn với model."""
    docs = store.get_workspace_docs()
    doc = next((d for d in docs if d.kind == "dbt_model" and d.metadata.name == name), None)
    if doc is None:
        raise HTTPException(status_code=404, detail=f"Model '{name}' không tồn tại trong Workspace")

    spec = doc.spec or {}
    tests_dict = spec.get("tests") or {}

    tests_list = []
    for col, t_list in tests_dict.items():
        if not isinstance(t_list, list):
            continue
        for t in t_list:
            if isinstance(t, str):
                tests_list.append(
                    {
                        "name": f"{t}_{name}_{col}",
                        "column": col,
                        "test_type": t,
                        "config": None,
                        "status": "configured",
                    }
                )
            elif isinstance(t, dict):
                for t_type, t_cfg in t.items():
                    tests_list.append(
                        {
                            "name": f"{t_type}_{name}_{col}",
                            "column": col,
                            "test_type": t_type,
                            "config": t_cfg,
                            "status": "configured",
                        }
                    )

    passed_count = sum(1 for t in tests_list if t.get("status") == "pass")
    failed_count = sum(1 for t in tests_list if t.get("status") in ("fail", "error"))

    return {
        "model_name": name,
        "tests": tests_list,
        "summary": {
            "total": len(tests_list),
            "passed": passed_count,
            "failed": failed_count,
        },
    }


@router.post("/models/{name}/run")
def run_model(name: str, body: ModelRunBody):
    """Chạy dbt model theo 3 chế độ (only, all, custom)."""
    docs = store.get_workspace_docs()
    target = next((d for d in docs if d.kind in ("dbt_model", "dbt_seed") and d.metadata.name == name), None)
    if not target:
        raise HTTPException(status_code=404, detail=f"Model hoặc Seed '{name}' không tồn tại trong Workspace")

    if body.mode == "all":
        select_val = "ALL"
    elif body.mode == "custom":
        if body.models:
            select_val = " ".join(body.models)
        elif body.select_expr and body.select_expr.strip():
            select_val = body.select_expr.strip()
        else:
            select_val = name
    else:
        select_val = name

    try:
        dag_run_id = trigger_dag_run("adhoc_dbt", conf={"select": select_val, "action": body.action})
    except requests.exceptions.RequestException as e:
        raise map_airflow_error(e) from e

    return {
        "dag_id": "adhoc_dbt",
        "dag_run_id": dag_run_id,
        "task_id": "dbt_run",
        "action": body.action,
        "mode": body.mode or "only",
        "select": select_val,
    }
