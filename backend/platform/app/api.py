"""HTTP surface (Task 6) — mọi route dưới prefix /api (KHÔNG lặp /api trong
decorator: v1 bị /api/api/trigger/test-run -> UI 404).

Workflow Terraform-shaped: POST /api/plan upload zip -> validate -> diff -> lưu
plan artifact, trả plan_id. POST /api/apply chỉ nhận plan_id (không nhận zip)
-> apply đúng những gì con người đã review. Apply từ chối plan có base version
không còn khớp (stale)."""

from __future__ import annotations

import datetime
import hmac
import json
import logging
import re
from pathlib import Path
from typing import Any, Literal

import requests
from fastapi import APIRouter, Depends, File, Form, Header, HTTPException, Query, Response, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel
from starlette.concurrency import run_in_threadpool

from app import store
from app.apply_engine import _run_dbt_parse, apply_plan, rollback
from app.bundle.dag_edit import delete_dag_from_bundle, upsert_dag_in_bundle
from app.bundle.diff import plan_diff, runtime_file_diff
from app.bundle.model_edit import delete_model_from_bundle, upsert_model_in_bundle
from app.bundle.schema import WorkspaceDoc
from app.bundle.seed_edit import delete_seed_from_bundle, upsert_seed_in_bundle
from app.bundle.validator import collect_workspace_warnings, validate_workspace
from app.bundle.workspace_edit import (
    delete_source_from_bundle,
    get_current_bundle_entries,
    upsert_source_to_bundle,
)
from app.bundle.zipper import unzip_entries, zip_entries
from app.compiler import compile_workspace
from app.compiler.dbt_manifest_lineage import find_downstream_models_from_lineage
from app.config import get_settings
from app.connections import list_connection_names
from app.ingestion_activity import build_ingestion_activity, get_execution_policy
from app.ingestion_status import get_ingestion_runtime_status, get_source_detail
from app.landing import (
    delete_landing_file,
    get_safe_landing_file,
    inspect_file_content,
    list_file_import_logs,
    list_landing_files,
    record_file_import_log,
    save_landing_file,
)
from app.plan_store import save_plan

logger = logging.getLogger(__name__)


def check_token(x_api_token: str | None = Header(default=None)) -> None:
    """Đọc get_settings() MỖI request (không cache lúc import) — test monkeypatch
    PLATFORM_API_TOKEN giữa session phải ăn ngay. token=None -> dev mode (mở, log
    warning lúc startup); token set -> header phải khớp bằng hmac.compare_digest (không '==',
    tránh timing attack) mới cho qua."""
    token = get_settings().api_token
    if token is None:
        return
    if not (x_api_token and hmac.compare_digest(x_api_token, token)):
        raise HTTPException(status_code=401, detail="X-API-Token không hợp lệ")


router = APIRouter(prefix="/api", dependencies=[Depends(check_token)])


class ApplyBody(BaseModel):
    plan_id: str
    force: bool = False


class TestRunBody(BaseModel):
    dag_id: str | None = None
    test: bool = False


class PreflightBody(BaseModel):
    connection: str
    table: str
    source_schema: str | None = None
    incremental_key: str | None = None
    primary_key: str | list[str] | None = None


def _error_detail(res: dict) -> list[str] | str:
    """apply_plan trả {"errors": [...]}, rollback trả {"error": str} (singular) —
    bất nhất đã biết, deliberately deferred (không sửa apply_engine ở task này).
    Chuẩn hoá tại tầng HTTP: ưu tiên 'errors' (list), fallback 'error' (str)."""
    if "errors" in res:
        return res["errors"]
    return res.get("error", "unknown error")


@router.get("/health")
def health():
    return {
        "status": "ok",
        "active_apply_id": store.get_active_apply_id(),
        "instance_marker": get_settings().instance_marker,
    }


@router.get("/ready")
def ready():
    """Readiness probe: kiểm tra khả năng phục vụ traffic của service (DB connection + store)."""
    import psycopg2

    from app.config import require_pg_creds

    pg_status = "connected"
    try:
        host, port, dbname, username, password = require_pg_creds(get_settings())
        with psycopg2.connect(
            host=host, port=port, dbname=dbname, user=username, password=password, connect_timeout=3
        ) as conn:
            with conn.cursor() as cur:
                cur.execute("SELECT 1")
    except Exception as e:
        logger.warning("Readiness probe: Database unreachable — %s", e)
        raise HTTPException(status_code=503, detail=f"Database not ready: {e}") from None

    return {
        "status": "ready",
        "database": pg_status,
        "active_apply_id": store.get_active_apply_id(),
        "workspace_dir": str(store.workspace_dir()),
    }


@router.get("/demo/status")
def demo_status():
    marker = Path(get_settings().workspace_dir) / ".system" / "demo_seed_state.json"
    if not marker.is_file():
        return {"is_demo": False, "status": "none"}
    try:
        data = json.loads(marker.read_text(encoding="utf-8"))
        return {"is_demo": data.get("workspace_mode") == "demo", **data}
    except (OSError, json.JSONDecodeError):
        return {"is_demo": True, "status": "failed", "error": "invalid demo marker"}


@router.get("/history")
def history():
    records = store.list_history()
    valid_targets = store.rollbackable_apply_ids()
    annotated = []
    for r in records:
        target = r.get("apply_id") if r.get("action") == "apply" else r.get("to_apply_id")
        item = dict(r)
        item["can_rollback"] = bool(target and target in valid_targets)
        annotated.append(item)
    return {"items": annotated}


@router.get("/connections")
def connections():
    # CHỈ tên — giá trị connection không bao giờ đi qua control plane (Task 3)
    return {"connections": list_connection_names()}


@router.get("/schema/source")
def source_json_schema():
    """JSON Schema của SourceSpec — nguồn thật cho các enum mà form UI hiển thị.

    Lý do có endpoint này: spec source đang được định nghĩa ở 3 nơi (pydantic SourceSpec,
    template compiler, form TSX). Khi backend bỏ `excel` khỏi file_format, form vẫn cho
    chọn EXCEL thêm một thời gian dài — user chỉ nhận lỗi ở bước Plan. Expose schema ra
    đây để form (và test hợp đồng) đọc đúng một nguồn.
    """
    from app.bundle.schema import SourceSpec

    return SourceSpec.model_json_schema()


MAX_PLAN_ZIP_BYTES = 50 * 1024 * 1024  # 50MB


def _diff_and_save_plan_locked(ws: WorkspaceDoc, zip_data: bytes, entries: dict[str, bytes]) -> dict:
    """Tính diff và lưu plan an toàn dưới workspace_lock để tránh race condition TOCTOU."""
    with store.workspace_lock():
        diff = plan_diff(ws.resources, store.get_workspace_docs())
        file_changes = runtime_file_diff(entries, get_current_bundle_entries())
        diff["file_changes"] = file_changes
        diff["file_summary"] = {
            "add": sum(1 for change in file_changes if change["action"] == "ADD"),
            "modify": sum(1 for change in file_changes if change["action"] == "MODIFY"),
            "delete": sum(1 for change in file_changes if change["action"] == "DELETE"),
        }
        plan_id = save_plan(zip_data, diff, base_apply_id=store.get_active_apply_id())
        return {"plan_id": plan_id, **diff}


@router.post("/plan")
async def plan(file: UploadFile):
    chunks = []
    total = 0
    while chunk := await file.read(1024 * 1024):  # 1MB chunks
        total += len(chunk)
        if total > MAX_PLAN_ZIP_BYTES:
            raise HTTPException(
                status_code=413,
                detail=f"Dung lượng file zip ({total} bytes) vượt quá giới hạn {MAX_PLAN_ZIP_BYTES} bytes (50MB)",
            )
        chunks.append(chunk)
    data = b"".join(chunks)
    try:
        entries = unzip_entries(data)
    except ValueError as e:
        # zip-slip / path traversal (unzip_entries backstop) -> 400 rõ ràng, không phải 500
        raise HTTPException(status_code=400, detail=str(e)) from None
    except Exception:
        raise HTTPException(status_code=400, detail="file không phải zip hợp lệ") from None
    ws = WorkspaceDoc.load_from_entries(entries)
    errors = validate_workspace(ws, get_settings().known_connections())
    warnings = collect_workspace_warnings(ws)
    if errors:
        return {"plan_id": None, "errors": errors, "warnings": warnings, "summary": {}, "details": []}

    # Compile workspace để check collisions và chạy dbt parse
    try:
        compiled = await run_in_threadpool(compile_workspace, ws, entries=entries)
    except ValueError as e:
        return {"plan_id": None, "errors": [str(e)], "warnings": warnings, "summary": {}, "details": []}

    _, parse_errors, parse_warnings = await run_in_threadpool(
        _run_dbt_parse, compiled, parse_mode=get_settings().dbt_parse
    )
    warnings.extend(parse_warnings)
    if parse_errors:
        return {"plan_id": None, "errors": parse_errors, "warnings": warnings, "summary": {}, "details": []}

    res = await run_in_threadpool(_diff_and_save_plan_locked, ws, data, entries)
    return {"errors": [], "warnings": warnings, **res}


@router.post("/apply")
def apply(body: ApplyBody):
    res = apply_plan(body.plan_id, force=body.force)
    status = res["status"]
    if status == "applied":
        return res
    if status == "failed" and res.get("reason") == "not_found":
        # discriminator có cấu trúc ("reason"), KHÔNG match substring tiếng Việt trong
        # "errors" — validate_workspace cũng emit lỗi chứa "không tồn tại" (vd dag tham
        # chiếu dlt_source không tồn tại), match text sẽ nhầm 400 (lỗi bundle) thành 404
        # (plan không tồn tại) nếu câu chữ lỗi đổi (Important finding, review Task 6).
        raise HTTPException(status_code=404, detail=_error_detail(res))
    if status == "stale":
        # base version đã đổi từ lúc Plan -> phải Plan lại (hoặc force) -> 409 Conflict
        raise HTTPException(status_code=409, detail=_error_detail(res))
    if status == "blocked":
        # DAG đang có run active — apply bị tạm khoá cho tới khi run xong (không phải
        # do dữ liệu client stale như "stale", mà do tài nguyên server đang bận) -> 423 Locked
        raise HTTPException(status_code=423, detail=_error_detail(res))
    if status == "failed":
        # reason="invalid_bundle" (validate_workspace/compile_workspace/create_version
        # lỗi) -> 400, client sửa bundle rồi Plan lại
        raise HTTPException(status_code=400, detail=_error_detail(res))
    raise HTTPException(status_code=500, detail=f"apply_plan trả status không rõ: {status!r}")


@router.post("/rollback/{apply_id}")
def rollback_route(apply_id: str):
    res = rollback(apply_id)
    if res["status"] == "blocked":
        raise HTTPException(status_code=423, detail=_error_detail(res))
    if res["status"] == "failed":
        raise HTTPException(status_code=404, detail=_error_detail(res))
    return res


@router.get("/export")
def export_workspace():
    """Export = current/bundle (source of truth). Không compiled code, không secrets
    (bundle chỉ chứa connection NAME — Task 3) => import lại là NO-CHANGE 100%."""
    bundle_dir = store.current_link() / "bundle"
    if not bundle_dir.exists():
        raise HTTPException(status_code=404, detail="no active workspace")
    files = {str(p.relative_to(bundle_dir)): p.read_bytes() for p in bundle_dir.rglob("*") if p.is_file()}
    return Response(
        content=zip_entries(files),
        media_type="application/zip",
        headers={"Content-Disposition": 'attachment; filename="workspace.zip"'},
    )


class SourceUpsertBody(BaseModel):
    name: str
    spec: dict[str, Any]


@router.get("/workspace/sources")
def workspace_sources():
    docs = store.get_workspace_docs()
    return {
        "sources": [{"name": d.metadata.name, "spec": d.spec, "path": d.path} for d in docs if d.kind == "dlt_source"]
    }


@router.get("/workspace/tree")
def workspace_tree():
    """Returns the full hierarchical file tree of the active workspace bundle."""
    bundle_dir = store.current_link() / "bundle"
    if not bundle_dir.exists():
        return {
            "active_apply_id": store.get_active_apply_id(),
            "files": [],
            "stats": {
                "dags": 0,
                "sources": 0,
                "models": 0,
                "seeds": 0,
                "data_files": 0,
                "vectors": 0,
                "dashboards": 0,
                "other": 0,
                "total_files": 0,
                "total_bytes": 0,
            },
        }

    docs = store.get_workspace_docs()
    doc_by_path = {d.path: d for d in docs if d.path}

    files = []
    total_bytes = 0
    stats = {
        "dags": 0,
        "sources": 0,
        "models": 0,
        "seeds": 0,
        "data_files": 0,
        "vectors": 0,
        "dashboards": 0,
        "other": 0,
        "total_files": 0,
        "total_bytes": 0,
    }

    for p in sorted(bundle_dir.rglob("*")):
        if p.is_file():
            rel_path = str(p.relative_to(bundle_dir))
            size = p.stat().st_size
            total_bytes += size
            stats["total_files"] += 1

            ext = p.suffix.lstrip(".").lower()

            # Determine kind
            kind = "other"
            name = p.stem
            if rel_path.startswith("data/"):
                kind = "data_file"
            elif rel_path in doc_by_path:
                d = doc_by_path[rel_path]
                kind = d.kind
                name = d.metadata.name
            elif rel_path.startswith("dags/") or rel_path.startswith("pipelines/"):
                kind = "dag"
            elif rel_path.startswith("sources/") or rel_path.startswith("ingestion/"):
                kind = "dlt_source"
            elif rel_path.startswith("models/") or rel_path.startswith("transformation/"):
                kind = "dbt_model"
            elif rel_path.startswith("seeds/"):
                kind = "dbt_seed"
            elif rel_path.startswith("vectors/"):
                kind = "vector_profile"
            elif rel_path.startswith("dashboards/"):
                kind = "bi_dashboard"
            elif rel_path.startswith("metabase/") or rel_path.startswith("bi/"):
                if (
                    "/models/" in rel_path
                    or rel_path.startswith("metabase/models/")
                    or rel_path.startswith("bi/models/")
                ):
                    kind = "metabase_model"
                elif (
                    "/questions/" in rel_path
                    or rel_path.startswith("metabase/questions/")
                    or rel_path.startswith("bi/questions/")
                ):
                    kind = "metabase_question"
                elif (
                    "/dashboards/" in rel_path
                    or rel_path.startswith("metabase/dashboards/")
                    or rel_path.startswith("bi/dashboards/")
                ):
                    kind = "metabase_dashboard"
                elif (
                    "/collections/" in rel_path
                    or rel_path.startswith("metabase/collections/")
                    or rel_path.startswith("bi/collections/")
                    or rel_path.endswith("collection.yaml")
                    or rel_path.endswith("collection.yml")
                ):
                    kind = "metabase_collection"
                else:
                    kind = "metabase_dashboard"

            if kind == "dag":
                stats["dags"] += 1
            elif kind == "dlt_source":
                stats["sources"] += 1
            elif kind == "dbt_model":
                stats["models"] += 1
            elif kind == "dbt_seed":
                stats["seeds"] += 1
            elif kind == "data_file":
                stats["data_files"] += 1
            elif kind == "vector_profile":
                stats["vectors"] += 1
            elif kind in (
                "bi_dashboard",
                "metabase_dashboard",
                "metabase_question",
                "metabase_model",
                "metabase_collection",
            ):
                stats["dashboards"] += 1
            else:
                stats["other"] += 1

            files.append(
                {
                    "path": rel_path,
                    "name": name,
                    "size": size,
                    "extension": ext,
                    "kind": kind,
                }
            )

    stats["total_bytes"] = total_bytes
    return {
        "active_apply_id": store.get_active_apply_id(),
        "files": files,
        "stats": stats,
    }


@router.get("/workspace/file")
def workspace_file(path: str = Query(..., description="Relative path of the file in workspace bundle")):
    """Returns the text content of a specific file in the active workspace bundle."""
    normalized_path = Path(path).as_posix().lstrip("/")
    if ".." in normalized_path.split("/"):
        raise HTTPException(status_code=400, detail="Invalid path: directory traversal not allowed")

    bundle_dir = store.current_link() / "bundle"
    if not bundle_dir.exists():
        raise HTTPException(status_code=404, detail="No active workspace found")

    target_file = (bundle_dir / normalized_path).resolve()
    if not str(target_file).startswith(str(bundle_dir.resolve())):
        raise HTTPException(status_code=400, detail="Invalid path: outside of workspace bundle")

    if not target_file.exists() or not target_file.is_file():
        raise HTTPException(status_code=404, detail=f"File '{path}' not found in active workspace")

    try:
        content = target_file.read_text(encoding="utf-8")
    except UnicodeDecodeError:
        raise HTTPException(status_code=400, detail=f"File '{path}' is binary and cannot be viewed as text") from None

    return {
        "path": normalized_path,
        "content": content,
        "size": target_file.stat().st_size,
        "extension": target_file.suffix.lstrip(".").lower(),
    }


@router.get("/workspace/asset")
def workspace_asset(path: str = Query(..., description="Relative path of asset in workspace bundle")):
    """Returns a binary asset (image, etc.) from the active workspace bundle."""
    normalized_path = Path(path).as_posix().lstrip("/")
    if ".." in normalized_path.split("/"):
        raise HTTPException(status_code=400, detail="Invalid path: directory traversal not allowed")

    bundle_dir = store.current_link() / "bundle"
    if not bundle_dir.exists():
        raise HTTPException(status_code=404, detail="No active workspace found")

    target_file = (bundle_dir / normalized_path).resolve()
    if not str(target_file).startswith(str(bundle_dir.resolve())):
        raise HTTPException(status_code=400, detail="Invalid path: outside of workspace bundle")

    if not target_file.exists() or not target_file.is_file():
        raise HTTPException(status_code=404, detail=f"Asset '{path}' not found in active workspace")

    media_types = {
        ".png": "image/png",
        ".jpg": "image/jpeg",
        ".jpeg": "image/jpeg",
        ".svg": "image/svg+xml",
        ".webp": "image/webp",
        ".gif": "image/gif",
    }
    media_type = media_types.get(target_file.suffix.lower(), "application/octet-stream")
    return FileResponse(target_file, media_type=media_type)


class WorkspaceFileSaveBody(BaseModel):
    path: str
    content: str


@router.post("/workspace/file/save-plan")
def workspace_file_save_plan(body: WorkspaceFileSaveBody):
    """Saves a file edit into memory and creates a Plan diff for review before Apply."""
    normalized_path = Path(body.path).as_posix().lstrip("/")
    if ".." in normalized_path.split("/"):
        raise HTTPException(status_code=400, detail="Invalid path: directory traversal not allowed")

    bundle_dir = store.current_link() / "bundle"
    if not bundle_dir.exists():
        raise HTTPException(status_code=404, detail="No active workspace found")

    entries = {str(p.relative_to(bundle_dir)): p.read_bytes() for p in bundle_dir.rglob("*") if p.is_file()}

    entries[normalized_path] = body.content.encode("utf-8")
    return _plan_from_edited_entries(entries)


def _plan_from_edited_entries(updated_entries: dict[str, bytes]) -> dict:
    """Flow chung cho mọi API sửa bundle: validate -> diff -> save plan (KHÔNG apply —
    client xem diff rồi gọi POST /api/apply, giữ nguyên mọi guard sẵn có).
    Chủ đích KHÔNG chạy dbt parse (tương tác nhanh, apply vẫn parse strict)."""
    ws = WorkspaceDoc.load_from_entries(updated_entries)
    errors = validate_workspace(ws, get_settings().known_connections())
    warnings = collect_workspace_warnings(ws)
    if errors:
        return {"plan_id": None, "errors": errors, "warnings": warnings, "summary": {}, "details": []}
    zip_data = zip_entries(updated_entries)
    res = _diff_and_save_plan_locked(ws, zip_data, updated_entries)
    return {"errors": [], "warnings": warnings, **res}


@router.post("/workspace/sources")
def workspace_upsert_source(body: SourceUpsertBody):
    """Programmatically upsert a source and return a plan diff."""
    entries = get_current_bundle_entries()
    try:
        updated_entries = upsert_source_to_bundle(entries, body.name, body.spec)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from None
    return _plan_from_edited_entries(updated_entries)


@router.delete("/workspace/sources/{name}")
def workspace_delete_source(name: str):
    """Programmatically delete a source and return a plan diff."""
    entries = get_current_bundle_entries()
    try:
        updated_entries = delete_source_from_bundle(entries, name)
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e)) from None
    return _plan_from_edited_entries(updated_entries)


class DagUpsertBody(BaseModel):
    name: str
    spec: dict[str, Any]


@router.post("/workspace/dags")
def workspace_upsert_dag(body: DagUpsertBody):
    """Upsert một pipeline DAG (Pipeline Builder) và trả plan diff."""
    entries = get_current_bundle_entries()
    try:
        updated_entries = upsert_dag_in_bundle(entries, body.name, body.spec)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from None
    return _plan_from_edited_entries(updated_entries)


@router.delete("/workspace/dags/{name}")
def workspace_delete_dag(name: str):
    """Xóa một pipeline DAG khỏi bundle (sources/models giữ nguyên) và trả plan diff."""
    entries = get_current_bundle_entries()
    try:
        updated_entries = delete_dag_from_bundle(entries, name)
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e)) from None
    return _plan_from_edited_entries(updated_entries)


class ModelUpsertBody(BaseModel):
    name: str
    spec: dict[str, Any]


@router.post("/workspace/models")
def workspace_upsert_model(body: ModelUpsertBody):
    """Upsert một dbt model (Model CRUD) và trả plan diff."""
    entries = get_current_bundle_entries()
    try:
        updated_entries = upsert_model_in_bundle(entries, body.name, body.spec)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from None
    return _plan_from_edited_entries(updated_entries)


@router.delete("/workspace/models/{name}")
def workspace_delete_model(name: str):
    """Xóa một dbt model khỏi bundle và trả plan diff."""
    entries = get_current_bundle_entries()
    try:
        updated_entries = delete_model_from_bundle(entries, name)
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e)) from None
    return _plan_from_edited_entries(updated_entries)


class SeedUpsertBody(BaseModel):
    name: str
    spec: dict[str, Any]


@router.post("/workspace/seeds")
def workspace_upsert_seed(body: SeedUpsertBody):
    """Upsert một dbt seed (Seed CRUD) và trả plan diff."""
    entries = get_current_bundle_entries()
    try:
        updated_entries = upsert_seed_in_bundle(entries, body.name, body.spec)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from None
    return _plan_from_edited_entries(updated_entries)


@router.delete("/workspace/seeds/{name}")
def workspace_delete_seed(name: str):
    """Xóa một dbt seed khỏi bundle và trả plan diff."""
    entries = get_current_bundle_entries()
    try:
        updated_entries = delete_seed_from_bundle(entries, name)
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e)) from None
    return _plan_from_edited_entries(updated_entries)


@router.get("/workspace/seeds")
def workspace_seeds():
    """Danh sách các seed (bảng tra cứu CSV tĩnh)."""
    docs = store.get_workspace_docs()
    seeds = []
    for d in docs:
        if d.kind == "dbt_seed":
            spec = d.spec or {}
            csv_text = spec.get("csv_content", "")
            lines = [ln for ln in csv_text.splitlines() if ln.strip()]
            header_cols = lines[0].split(",") if lines else []
            seeds.append(
                {
                    "name": d.metadata.name,
                    "schema": spec.get("schema_name", "dwh"),
                    "path": d.path,
                    "row_count": max(0, len(lines) - 1),
                    "columns": [c.strip() for c in header_cols if c.strip()],
                    "has_csv": bool(csv_text),
                }
            )
    return {"seeds": seeds}


@router.get("/workspace/seeds/{name}")
def workspace_seed_detail(name: str):
    """Chi tiết một seed."""
    docs = store.get_workspace_docs()
    doc = next((d for d in docs if d.kind == "dbt_seed" and d.metadata.name == name), None)
    if doc is None:
        raise HTTPException(status_code=404, detail=f"Seed '{name}' không tồn tại trong Workspace")
    spec = doc.spec or {}
    return {
        "name": doc.metadata.name,
        "schema": spec.get("schema_name", "dwh"),
        "path": doc.path,
        "spec": spec,
    }


@router.get("/workspace/seeds/{name}/preview-data")
def workspace_seed_preview_data(name: str, limit: int = 50):
    """Truy vấn dữ liệu thực tế từ PostgreSQL DWH cho seed."""
    limit = min(max(1, limit), 500)
    docs = store.get_workspace_docs()
    doc = next((d for d in docs if d.kind == "dbt_seed" and d.metadata.name == name), None)
    if doc is None:
        raise HTTPException(status_code=404, detail=f"Seed '{name}' không tồn tại trong Workspace")
    schema_name = (doc.spec or {}).get("schema_name", "dwh")

    import psycopg2
    from psycopg2 import sql
    from psycopg2.extras import RealDictCursor

    from app.config import get_settings, require_pg_creds

    try:
        host, port, dbname, username, password = require_pg_creds(get_settings())
        with psycopg2.connect(
            host=host,
            port=port,
            dbname=dbname,
            user=username,
            password=password,
            connect_timeout=5,
        ) as conn:
            with conn.cursor(cursor_factory=RealDictCursor) as cur:
                cur.execute(
                    sql.SQL("SELECT * FROM {}.{} LIMIT %s").format(sql.Identifier(schema_name), sql.Identifier(name)),
                    (limit,),
                )
                rows = [dict(r) for r in cur.fetchall()]
                columns = [desc[0] for desc in cur.description] if cur.description else []
                cur.execute(
                    sql.SQL("SELECT count(*) FROM {}.{}").format(sql.Identifier(schema_name), sql.Identifier(name))
                )
                total = cur.fetchone()["count"]
                return {
                    "columns": columns,
                    "rows": rows,
                    "total_rows": total,
                    "schema": schema_name,
                    "table": name,
                    "has_data": True,
                }
    except Exception as e:
        # Fallback đọc từ raw csv_content nếu chưa build
        spec = doc.spec or {}
        csv_text = spec.get("csv_content", "")
        if csv_text:
            import csv
            import io

            reader = csv.DictReader(io.StringIO(csv_text))
            rows = list(reader)
            cols = reader.fieldnames or []
            return {
                "columns": list(cols),
                "rows": rows[:limit],
                "total_rows": len(rows),
                "schema": schema_name,
                "table": name,
                "is_raw_csv_preview": True,
            }
        raise HTTPException(status_code=400, detail=f"Lỗi truy vấn dữ liệu Seed: {e}") from None


@router.get("/workspace/dags/detail")
def workspace_dag_docs():
    """Danh sách DAG doc đầy đủ (spec) từ bundle active — data cho Pipeline Builder."""
    docs = store.get_workspace_docs()
    return {"dags": [{"name": d.metadata.name, "spec": d.spec, "path": d.path} for d in docs if d.kind == "dag"]}


@router.get("/workspace/sources/{name}/compiled")
def workspace_source_compiled(name: str):
    """Return the physical compiled Python code for a dlt source."""
    docs = store.get_workspace_docs()
    src_doc = next((d for d in docs if d.kind == "dlt_source" and d.metadata.name == name), None)
    if not src_doc:
        raise HTTPException(status_code=404, detail=f"Source '{name}' không tồn tại trong workspace")

    current_link = store.current_link()
    compiled_file = current_link / "build" / "sources" / f"{name}.py"

    if not compiled_file.exists():
        raise HTTPException(status_code=404, detail=f"Source '{name}' chưa được compile hoặc file không tồn tại")

    try:
        code_content = compiled_file.read_text(encoding="utf-8")
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Lỗi đọc file compiled: {e}") from None

    return {
        "name": name,
        "path": f"build/sources/{name}.py",
        "code": code_content,
    }


def _normalize_model_layer(layer: str | None) -> str:
    if layer in ("dimensions", "facts", "intermediate"):
        return "dwh"
    if layer == "marts":
        return "mart"
    return layer or "dwh"


@router.get("/workspace/models")
def workspace_models():
    docs = store.get_workspace_docs()
    models = []
    for d in docs:
        if d.kind == "dbt_model":
            spec = d.spec or {}
            layer = _normalize_model_layer(spec.get("layer"))
            mat = spec.get("materialized")
            if not mat:
                mat = "table" if layer in ("dwh", "mart") else "view"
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
    return {
        "name": doc.metadata.name,
        "layer": _normalize_model_layer(spec.get("layer")),
        "path": doc.path,
        "spec": {**spec, "layer": _normalize_model_layer(spec.get("layer"))},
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
            status_code=404, detail=f"Compiled SQL cho model '{name}' chưa tồn tại hoặc chưa được apply"
        )
    return {
        "name": name,
        "layer": norm_layer,
        "compiled_sql": compiled_file.read_text(encoding="utf-8"),
    }


@router.get("/workspace/models/{name}/execution-meta")
def workspace_model_execution_meta(name: str):
    """Retrieve last build metadata (status, duration, timestamp) for a model from dbt run_results.json without table scan."""
    import json as _json

    docs = store.get_workspace_docs()
    doc = next((d for d in docs if d.kind in ("dbt_model", "dbt_seed") and d.metadata.name == name), None)
    if doc is None:
        raise HTTPException(status_code=404, detail=f"Model hoặc Seed '{name}' không tồn tại trong Workspace")

    # Find candidate DAG
    pipeline_dag_id = None
    for d in docs:
        if d.kind == "dag":
            dspec = (
                d.spec if isinstance(d.spec, dict) else (d.spec.model_dump() if hasattr(d.spec, "model_dump") else {})
            )
            pipeline_dag_id = dspec.get("dag_id") or d.metadata.name
            break

    # Scan recent run_results.json in workspace/runs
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
                data = _json.loads(rr_file.read_text(encoding="utf-8"))
                for r in data.get("results", []):
                    unique_id = r.get("unique_id") or ""
                    node_name = unique_id.split(".")[-1]
                    if node_name == name:
                        dag_part = rr_file.parent.parent.name
                        run_part = rr_file.parent.name
                        latest_meta = {
                            "model_name": name,
                            "status": r.get("status"),
                            "execution_time": round(r.get("execution_time") or 0, 2),
                            "generated_at": data.get("metadata", {}).get("generated_at"),
                            "message": r.get("message"),
                            "dag_id": dag_part,
                            "run_id": run_part,
                        }
                        return latest_meta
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

    import psycopg2
    from psycopg2 import sql
    from psycopg2.extras import RealDictCursor

    from app.config import get_settings, require_pg_creds

    try:
        host, port, dbname, username, password = require_pg_creds(get_settings())
        conn = psycopg2.connect(
            host=host,
            port=port,
            dbname=dbname,
            user=username,
            password=password,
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
            rows = []
            for r in cur.fetchall():
                row_dict = {}
                for k, v in r.items():
                    if isinstance(v, (datetime.date, datetime.datetime)):
                        row_dict[k] = v.isoformat()
                    else:
                        row_dict[k] = v
                rows.append(row_dict)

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
        if isinstance(t_list, list):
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


@router.get("/workspace/dags")
def workspace_dags():
    return {"dag_ids": store.get_active_dag_ids()}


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


@router.get("/workspace/lineage")
def workspace_lineage():
    """Lineage kết hợp dbt manifest + Ingestion sources (Database & File Landing)."""
    lineage = store.get_current_dbt_lineage()
    nodes = []
    edges = []
    seen_nodes = set()
    seen_edges = set()

    if isinstance(lineage, dict) and "nodes" in lineage and "edges" in lineage:
        for n in lineage.get("nodes", []):
            raw_layer = n.get("layer")
            if raw_layer in ("dimensions", "facts", "intermediate"):
                layer = "dwh"
            elif raw_layer == "marts":
                layer = "mart"
            else:
                layer = raw_layer
            n_id = n.get("id")
            if n_id and n_id not in seen_nodes:
                seen_nodes.add(n_id)
                nodes.append({**n, "layer": layer})
        for e in lineage.get("edges", []):
            edge_key = (e.get("source"), e.get("target"))
            if edge_key not in seen_edges:
                seen_edges.add(edge_key)
                edges.append(e)

    # 1. Bổ sung Ingestion Nodes từ dlt Database Sources trong Workspace
    try:
        ws_docs = store.get_workspace_docs()
        for doc in ws_docs:
            if doc.kind == "dlt_source":
                s_name = doc.metadata.name
                spec_obj = doc.spec
                if isinstance(spec_obj, dict):
                    spec_dict = spec_obj
                elif hasattr(spec_obj, "model_dump"):
                    spec_dict = spec_obj.model_dump()
                elif hasattr(spec_obj, "__dict__"):
                    spec_dict = spec_obj.__dict__
                else:
                    spec_dict = {}

                dest_table = spec_dict.get("dest_table") or getattr(doc.spec, "dest_table", None) or s_name
                source_table = spec_dict.get("table") or getattr(doc.spec, "table", None) or s_name
                conn_val = spec_dict.get("connection") or getattr(doc.spec, "connection", None)
                source_conn = (
                    conn_val
                    if isinstance(conn_val, str)
                    else (conn_val.get("name") if isinstance(conn_val, dict) else "db")
                )
                source_type = (
                    spec_dict.get("source_type") or getattr(doc.spec, "source_type", None) or source_conn or "database"
                )
                ingest_node_id = f"source.{s_name}"
                raw_target_id = f"raw.{dest_table}"

                if ingest_node_id not in seen_nodes:
                    seen_nodes.add(ingest_node_id)
                    nodes.append(
                        {
                            "id": ingest_node_id,
                            "layer": "ingestion",
                            "resource_type": "database_source",
                            "source_type": source_type,
                            "label": f"{source_conn}.{source_table}",
                        }
                    )

                if raw_target_id not in seen_nodes:
                    seen_nodes.add(raw_target_id)
                    nodes.append(
                        {
                            "id": raw_target_id,
                            "layer": "raw",
                            "resource_type": "source",
                        }
                    )

                edge_key = (ingest_node_id, raw_target_id)
                if edge_key not in seen_edges:
                    seen_edges.add(edge_key)
                    edges.append({"source": ingest_node_id, "target": raw_target_id})
    except Exception as e:
        logger.warning("Error augmenting ingestion lineage nodes: %s", e)

    # 2. Bổ sung Ingestion Nodes từ File Landing Zone (File Imports)
    try:
        from app.landing import list_file_import_logs

        file_logs = list_file_import_logs()
        for flog in file_logs:
            dest_table = flog.get("dest_table")
            fname = flog.get("filename") or flog.get("file_path")
            fmt = flog.get("format") or "file"
            if dest_table and fname:
                file_node_id = f"file.{fname}"
                raw_target_id = f"raw.{dest_table}"

                if file_node_id not in seen_nodes:
                    seen_nodes.add(file_node_id)
                nodes.append(
                    {
                        "id": file_node_id,
                        "layer": "ingestion",
                        "resource_type": "file_source",
                        "source_type": fmt,
                        "label": f"file.{fname}",
                    }
                )

                if raw_target_id not in seen_nodes:
                    seen_nodes.add(raw_target_id)
                    nodes.append(
                        {
                            "id": raw_target_id,
                            "layer": "raw",
                            "resource_type": "source",
                        }
                    )

                edge_key = (file_node_id, raw_target_id)
                if edge_key not in seen_edges:
                    seen_edges.add(edge_key)
                    edges.append({"source": file_node_id, "target": raw_target_id})
    except Exception as exc:
        logger.debug("Best-effort operation failed", exc_info=exc)

    return {"origin": "manifest+ingestion", "nodes": nodes, "edges": edges}


def _map_airflow_error(e: requests.exceptions.RequestException) -> HTTPException:
    """Lỗi transport/HTTP khi gọi Airflow REST (mất kết nối, Airflow 5xx, JSON không
    parse được, ...) PHẢI lộ ra là lỗi upstream (502), KHÔNG được rơi xuống thành 500
    generic mặc định của FastAPI — 500 sẽ lẫn lộn "Airflow đang down" với "bug thật
    trong control plane", khiến debug sai hướng.

    detail trả về client CỐ Ý generic (Task 14 addendum §A): repr của
    RequestException có thể chứa host/URL nội bộ (vd
    "ConnectionError(...http://airflow-api-server:8080/api/v2/...)"), lộ topology
    mạng cho bất kỳ ai gọi được API này. Lý do đầy đủ vẫn log server-side (logger.warning)
    để debug — client chỉ cần biết "upstream lỗi", không cần biết lỗi gì/ở đâu."""
    logger.warning("Airflow REST không phản hồi được: %s", e)
    return HTTPException(status_code=502, detail="Airflow REST không phản hồi được — xem log control plane")


# DAG tĩnh nằm trong git (backend/airflow/dags/), KHÔNG do compiler sinh ra nên không có
# mặt trong build/dags/ — _require_valid_active_dag_id phải bỏ qua chúng.
STATIC_DAG_IDS = {"preflight_check", "adhoc_ingest", "adhoc_dbt"}


def _require_valid_active_dag_id(dag_id: str) -> str:
    from app.bundle.validator import NAME_RE

    if not NAME_RE.match(dag_id):
        raise HTTPException(status_code=400, detail=f"dag_id '{dag_id}' không hợp lệ")
    if dag_id in STATIC_DAG_IDS:
        return dag_id
    active_dags = store.get_active_dag_ids()
    if dag_id not in active_dags:
        raise HTTPException(status_code=404, detail=f"DAG '{dag_id}' không tồn tại hoặc chưa active trong workspace")
    return dag_id


@router.post("/trigger/run")
@router.post("/trigger/dag-run")
@router.post("/trigger/test-run")  # prefix router đã là /api — KHÔNG lặp /api ở đây
def trigger_test_run(body: TestRunBody):
    from app.airflow_client import count_active_runs, trigger_dag_run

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
        if count_active_runs(dag_id) > 0:
            raise HTTPException(
                status_code=409,
                detail=f"DAG '{dag_id}' already has a run in progress",
            )
    except requests.exceptions.RequestException as e:
        raise _map_airflow_error(e) from e

    try:
        conf = {"test": True} if body.test else {}
        dag_run_id = trigger_dag_run(dag_id, conf=conf)
    except requests.exceptions.RequestException as e:
        raise _map_airflow_error(e) from e
    return {"dag_id": dag_id, "dag_run_id": dag_run_id}


IDENTIFIER_RE = re.compile(r"^[A-Za-z_][A-Za-z0-9_$]*$")


@router.post("/trigger/preflight")
def trigger_preflight(body: PreflightBody):
    from app.airflow_client import trigger_dag_run
    from app.config import get_settings

    known_conns = get_settings().known_connections()
    if body.connection not in known_conns:
        raise HTTPException(
            status_code=404,
            detail=f"Connection '{body.connection}' không tồn tại trong connection registry. Known: {list(known_conns)}",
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
            from app.airflow_client import pause_dag

            pause_dag("preflight_check", False)
        except Exception as exc:
            logger.debug("Best-effort operation failed", exc_info=exc)
        dag_run_id = trigger_dag_run("preflight_check", conf=body.model_dump())
    except requests.exceptions.RequestException as e:
        raise _map_airflow_error(e) from e
    return {"dag_id": "preflight_check", "dag_run_id": dag_run_id}


# ==============================================================================
# Chạy độc lập: một dlt source / một dbt model, KHÔNG cần nó thuộc pipeline nào.
#
# Trước đây đơn vị thực thi bị buộc vào DAG: /trigger/run trả 409 "chưa được gán vào
# Pipeline nào", /trigger/test-run chạy cả DAG, còn /trigger/preflight thì không nạp dòng
# dữ liệu nào và chỉ dùng được cho SQL source. Kết quả là muốn thử một source vừa tạo thì
# phải gắn nó vào pipeline trước — ngược với thứ tự làm việc tự nhiên (thử trước, gắn sau).
#
# Hai endpoint dưới đây trigger DAG tĩnh adhoc_ingest / adhoc_dbt. Allowlist nằm ở phía
# DAG (đọc từ bundle active), nên ở đây chỉ cần check tồn tại để trả 404 sạch sẽ.
# ==============================================================================


class SourceRunBody(BaseModel):
    # Mặc định THỬ: add_limit(100) + dataset raw_smoke -> không bao giờ chạm schema raw.
    test: bool = True
    with_dbt: bool = False


class ModelRunBody(BaseModel):
    # "preview" = dbt show --limit 5: chạy SELECT thật, KHÔNG materialize gì.
    # "build" ghi vào schema thật -> UI phải hỏi xác nhận trước khi gọi.
    # "test" chạy riêng dbt test -> kiểm tra chất lượng dữ liệu.
    action: Literal["preview", "compile", "build", "test", "run"] = "preview"
    mode: Literal["only", "all", "custom"] | None = "only"
    select_expr: str | None = None
    models: list[str] | None = None


def _bundle_doc_or_404(kind: str, name: str):
    doc = next((d for d in store.get_workspace_docs() if d.kind == kind and d.metadata.name == name), None)
    if doc is None:
        raise HTTPException(status_code=404, detail=f"{kind} '{name}' không có trong workspace đang active")
    return doc


@router.post("/sources/{name}/run")
def run_source(name: str, body: SourceRunBody):
    """Chạy một dlt source đơn lẻ. KHÔNG yêu cầu nó thuộc DAG nào."""
    policy = get_execution_policy(name)
    if not policy.can_run:
        raise HTTPException(
            status_code=429,
            detail={
                "message": policy.reason,
                "retry_after_seconds": policy.retry_after_seconds,
            },
        )
    from app.airflow_client import trigger_dag_run

    _bundle_doc_or_404("dlt_source", name)
    conf = {"source": name, "test": body.test, "with_dbt": body.with_dbt}
    try:
        dag_run_id = trigger_dag_run("adhoc_ingest", conf=conf)
    except requests.exceptions.RequestException as e:
        raise _map_airflow_error(e) from e
    return {
        "dag_id": "adhoc_ingest",
        "dag_run_id": dag_run_id,
        "task_id": "dlt_ingest",
        "test": body.test,
        "with_dbt": body.with_dbt,
    }


@router.post("/models/{name}/run")
def run_model(name: str, body: ModelRunBody):
    """Chạy dbt model theo 3 chế độ (only, all, custom)."""
    from app.airflow_client import trigger_dag_run

    docs = store.get_workspace_docs()
    target = next((d for d in docs if d.kind in ("dbt_model", "dbt_seed") and d.metadata.name == name), None)
    if not target:
        raise HTTPException(status_code=404, detail=f"Model hoặc Seed '{name}' không tồn tại trong Workspace")

    if body.mode == "all":
        select_val = "ALL"
    elif body.mode == "custom":
        if body.models and len(body.models) > 0:
            select_val = " ".join(body.models)
        elif body.select_expr and body.select_expr.strip():
            select_val = body.select_expr.strip()
        else:
            select_val = name
    else:  # only
        select_val = name

    try:
        dag_run_id = trigger_dag_run("adhoc_dbt", conf={"select": select_val, "action": body.action})
    except requests.exceptions.RequestException as e:
        raise _map_airflow_error(e) from e
    return {
        "dag_id": "adhoc_dbt",
        "dag_run_id": dag_run_id,
        "task_id": "dbt_run",
        "action": body.action,
        "mode": body.mode or "only",
        "select": select_val,
    }


@router.post("/seeds/{name}/run")
def run_seed(name: str):
    """Chạy dbt seed cho một seed cụ thể."""
    from app.airflow_client import trigger_dag_run

    docs = store.get_workspace_docs()
    target = next((d for d in docs if d.kind == "dbt_seed" and d.metadata.name == name), None)
    if not target:
        raise HTTPException(status_code=404, detail=f"Seed '{name}' không tồn tại trong Workspace")
    try:
        dag_run_id = trigger_dag_run("adhoc_dbt", conf={"select": name, "action": "seed"})
    except requests.exceptions.RequestException as e:
        raise _map_airflow_error(e) from e
    return {
        "dag_id": "adhoc_dbt",
        "dag_run_id": dag_run_id,
        "task_id": "dbt_run",
        "action": "seed",
        "select": name,
    }


@router.get("/dags")
def dags():
    from app.airflow_client import list_dags

    try:
        all_dags = list_dags()
        return {"dags": [d for d in all_dags if d.get("dag_id") not in STATIC_DAG_IDS]}
    except requests.exceptions.RequestException as e:
        raise _map_airflow_error(e) from e


@router.get("/dags/{dag_id}/runs")
def dag_runs(dag_id: str, limit: int = 5):
    from app.airflow_client import list_dag_runs

    _require_valid_active_dag_id(dag_id)
    limit = min(max(1, limit), 100)
    try:
        return {"dag_runs": list_dag_runs(dag_id, limit=limit)}
    except requests.exceptions.RequestException as e:
        raise _map_airflow_error(e) from e


@router.get("/runs/recent")
def recent_dag_runs(limit: int = 50):
    """List up to 50 most recent DAG runs across all active DAGs."""
    from app.airflow_client import list_recent_dag_runs

    limit = min(max(1, limit), 50)
    try:
        runs = list_recent_dag_runs(limit=limit)
        filtered = [r for r in runs if r.get("dag_id") not in STATIC_DAG_IDS]
        return {"dag_runs": filtered}
    except requests.exceptions.RequestException as e:
        raise _map_airflow_error(e) from e


@router.post("/dags/{dag_id}/pause")
def pause_dag_route(dag_id: str, is_paused: bool = True):
    """Pause/unpause DAG — action có hậu quả thật (pause = ngừng ingestion), UI (Task 11)
    bắt ConfirmDangerDialog trước khi gọi. `is_paused` là query param (mặc định True =
    pause) vì đây thao tác đơn giản không cần body JSON riêng."""
    from app.airflow_client import pause_dag

    _require_valid_active_dag_id(dag_id)
    try:
        return pause_dag(dag_id, is_paused)
    except requests.exceptions.RequestException as e:
        raise _map_airflow_error(e) from e


@router.post("/dags/{dag_id}/runs/{dag_run_id}/stop")
def stop_dag_run_route(dag_id: str, dag_run_id: str):
    """Stop/cancel a running or queued DAG run in Airflow 3."""
    from app.airflow_client import stop_dag_run

    _require_valid_active_dag_id(dag_id)
    try:
        res = stop_dag_run(dag_id, dag_run_id)
        return {
            "dag_id": dag_id,
            "dag_run_id": dag_run_id,
            "state": res.get("state", "failed"),
            "message": "DAG run stopped successfully",
        }
    except requests.exceptions.RequestException as e:
        raise _map_airflow_error(e) from e


@router.delete("/dags/{dag_id}")
def delete_airflow_dag_route(dag_id: str):
    """Xóa DAG khỏi Airflow metadata database."""
    from app.bundle.validator import NAME_RE

    if not NAME_RE.match(dag_id):
        raise HTTPException(status_code=400, detail=f"dag_id '{dag_id}' không hợp lệ")
    if dag_id in STATIC_DAG_IDS:
        raise HTTPException(status_code=400, detail=f"Không thể xóa static DAG '{dag_id}'")
    from app.airflow_client import delete_dag

    try:
        return delete_dag(dag_id)
    except requests.exceptions.RequestException as e:
        if hasattr(e, "response") and e.response is not None and e.response.status_code == 404:
            return {"status": "deleted", "dag_id": dag_id}
        raise _map_airflow_error(e) from e


@router.get("/dag-run/{dag_id}/{dag_run_id}/logs")
def dag_run_logs(dag_id: str, dag_run_id: str, task_id: str = "dbt_build", offset: int = 0):
    """Polling có offset — client giữ next_offset, không nhận lại log cũ (v1 WS gửi
    lại toàn bộ mỗi giây). task_id mặc định dbt_build; UI có thể poll từng task.

    Lưu ý: `offset` chỉ cắt ở PHÍA SERVER, Airflow vẫn phải gom toàn bộ log mỗi lần gọi.
    Phân trang thật bằng `continuation_token` của Airflow đã thử và phải bỏ vì cơ chế đó
    hỏng trong Airflow 3.3.0 — xem docstring airflow_client.get_task_log để biết chi tiết
    đã verify. Cách giảm tải hiện tại: nới nhịp poll + backoff ở RunTerminal.tsx.
    """
    from app.airflow_client import get_dag_run_state, get_task_log, list_task_instances
    from app.bundle.validator import NAME_RE

    if not NAME_RE.match(dag_id):
        raise HTTPException(status_code=400, detail=f"dag_id '{dag_id}' không hợp lệ")

    try:
        state = get_dag_run_state(dag_id, dag_run_id)
    except requests.exceptions.RequestException as e:
        raise _map_airflow_error(e) from e

    # Lấy danh sách tasks thực tế của dag_run để tự resolve task_id hợp lệ
    available_tasks: list[str] = []
    try:
        tis = list_task_instances(dag_id, dag_run_id)
        available_tasks = [str(t["task_id"]) for t in tis if t.get("task_id")]
    except Exception as exc:
        logger.debug("Best-effort operation failed", exc_info=exc)

    target_task = task_id or ""
    # Nếu không truyền task_id, hoặc task_id='dbt_build' mà DAG này không hề có dbt_build:
    if not target_task or (target_task == "dbt_build" and available_tasks and "dbt_build" not in available_tasks):
        candidates = [t for t in available_tasks if t != "refresh_notify"]
        target_task = candidates[0] if candidates else (available_tasks[0] if available_tasks else "dbt_build")
    elif not target_task:
        target_task = "dbt_build"

    try:
        lines = get_task_log(dag_id, dag_run_id, target_task)
    except requests.exceptions.HTTPError as e:
        # 404: task instance/log chưa tồn tại vì task chưa chạy tới -> KHÔNG phải lỗi,
        # coi như chưa có log (hành vi gốc theo brief). Lỗi HTTP khác (5xx...) -> lỗi
        # thật, vẫn phải 502 chứ không được nuốt im lặng.
        if e.response is not None and e.response.status_code == 404:
            lines = []
        else:
            raise _map_airflow_error(e) from e
    except requests.exceptions.RequestException as e:
        # lỗi transport (mất kết nối, timeout, JSON không parse được) -> lỗi thật,
        # KHÔNG được coi là "task chưa chạy tới".
        raise _map_airflow_error(e) from e
    # Phân tích nhanh dòng tóm tắt súc tích cho UI Inline Summary
    error_summary = None
    success_summary = None

    if state == "failed":
        for line in reversed(lines):
            clean = line.strip()
            if clean.startswith("::") or "Log message source" in clean or "TaskInstance Finished" in clean:
                continue
            if any(kw in clean.lower() for kw in ["error", "fail", "exception", "traceback", "denied", "fatal"]):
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
            if "Done. PASS=" in clean or "Completed successfully" in clean:
                success_summary = clean.split("]")[-1].strip() if "]" in clean else clean
                break
            if "Finished running" in clean:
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
    from app.airflow_client import list_task_instances
    from app.bundle.validator import NAME_RE

    if not NAME_RE.match(dag_id):
        raise HTTPException(status_code=400, detail=f"dag_id '{dag_id}' không hợp lệ")
    try:
        tis = list_task_instances(dag_id, dag_run_id)
        tasks = [t.get("task_id") for t in tis if t.get("task_id")]
        return {"tasks": tasks}
    except Exception:
        return {"tasks": []}


@router.get("/dag-run/{dag_id}/{dag_run_id}/dbt-results")
def dag_run_dbt_results(dag_id: str, dag_run_id: str, task_id: str = "dbt_build"):
    # task_id giữ lại cho tương thích URL của frontend; không còn dùng vì run_results.json
    # là per-run (chỉ còn duy nhất task dbt_build ghi vào target-path của run đó).
    """Per-model dbt status, đọc TRỰC TIẾP run_results.json của dbt.

    Bản cũ bắt task in một dòng 'DBT_RESULTS: [...]' ra stdout rồi kéo TOÀN BỘ log của
    task về để quét ngược tìm marker — vòng vèo và tốn băng thông. dbt đã ghi
    run_results.json vào --target-path, và target-path nay nằm trong volume workspace
    (mount ở cả worker lẫn platform-api), nên đọc thẳng file là đủ.
    """
    import json as _json

    from app.bundle.validator import NAME_RE

    if not NAME_RE.match(dag_id):
        raise HTTPException(status_code=400, detail=f"dag_id '{dag_id}' không hợp lệ")

    path = store.dbt_run_dir(dag_id, dag_run_id) / "run_results.json"
    if not path.is_file():
        return {"results": None, "error": "dbt chưa ghi run_results.json cho run này"}
    try:
        data = _json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as e:
        logger.warning("Không đọc được %s: %s", path, e)
        return {"results": None, "error": "run_results.json không đọc được"}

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


_DBT_LOG_START_RE = re.compile(r"\d+ of \d+ START \w+ \w+ model (?:[a-zA-Z0-9_]+\.)?([a-zA-Z0-9_]+)")
_DBT_LOG_OK_RE = re.compile(r"\d+ of \d+ OK created \w+ \w+ model (?:[a-zA-Z0-9_]+\.)?([a-zA-Z0-9_]+)")
_DBT_LOG_ERR_RE = re.compile(r"\d+ of \d+ ERROR creating \w+ \w+ model (?:[a-zA-Z0-9_]+\.)?([a-zA-Z0-9_]+)")
_DBT_LOG_SKIP_RE = re.compile(r"\d+ of \d+ SKIP \w+ \w+ model (?:[a-zA-Z0-9_]+\.)?([a-zA-Z0-9_]+)")


def parse_dbt_log_for_live_models(log_lines: list[str]) -> dict[str, str]:
    """Parse dbt stdout log lines to determine real-time execution status of models."""
    model_status: dict[str, str] = {}
    for line in log_lines:
        m_start = _DBT_LOG_START_RE.search(line)
        if m_start:
            model_status[m_start.group(1)] = "running"
            continue
        m_ok = _DBT_LOG_OK_RE.search(line)
        if m_ok:
            model_status[m_ok.group(1)] = "success"
            continue
        m_err = _DBT_LOG_ERR_RE.search(line)
        if m_err:
            model_status[m_err.group(1)] = "failed"
            continue
        m_skip = _DBT_LOG_SKIP_RE.search(line)
        if m_skip:
            model_status[m_skip.group(1)] = "skipped"
            continue
    return model_status


@router.get("/dags/{dag_id}/runs/{dag_run_id}/nodes-status")
def dag_run_nodes_status(dag_id: str, dag_run_id: str):
    """Aggregate per-node live status for Lineage Graph across dlt tasks and dbt models."""
    import json as _json

    from app.airflow_client import get_dag_run_state, get_task_log, list_task_instances
    from app.bundle.validator import NAME_RE

    if not NAME_RE.match(dag_id):
        raise HTTPException(status_code=400, detail=f"dag_id '{dag_id}' không hợp lệ")

    try:
        dag_state = get_dag_run_state(dag_id, dag_run_id)
    except requests.exceptions.RequestException as e:
        raise _map_airflow_error(e) from e

    try:
        tis = list_task_instances(dag_id, dag_run_id)
    except requests.exceptions.RequestException:
        tis = []

    nodes_status: dict[str, str] = {}
    dbt_task = None

    # 1. Map dlt tasks to source and raw nodes
    for ti in tis:
        t_id = ti.get("task_id", "")
        t_state = ti.get("state", "queued")

        if t_state in ("success", "failed", "running", "queued", "skipped"):
            mapped_state = t_state
        elif t_state in ("scheduled", "restarting", "up_for_retry", "up_for_reschedule"):
            mapped_state = "queued"
        elif t_state in ("upstream_failed",):
            mapped_state = "failed"
        else:
            mapped_state = "queued"

        if t_id.startswith("dlt_"):
            source_name = t_id[4:]
            nodes_status[f"source.{source_name}"] = mapped_state
            nodes_status[f"raw.{source_name}"] = mapped_state
        elif t_id == "dbt_build":
            dbt_task = ti

    # 2. Map dbt model nodes
    run_results_file = store.dbt_run_dir(dag_id, dag_run_id) / "run_results.json"
    dbt_results_parsed = False
    if run_results_file.is_file():
        try:
            data = _json.loads(run_results_file.read_text(encoding="utf-8"))
            for r in data.get("results", []):
                uid = r.get("unique_id") or ""
                if uid.startswith("model."):
                    model_name = uid.split(".")[-1]
                    raw_status = r.get("status")
                    if raw_status in ("success", "pass"):
                        nodes_status[model_name] = "success"
                    elif raw_status in ("error", "failed"):
                        nodes_status[model_name] = "failed"
                    elif raw_status in ("skipped",):
                        nodes_status[model_name] = "skipped"
            dbt_results_parsed = True
        except Exception as e:
            logger.warning("Error reading run_results.json in nodes-status: %s", e)

    if not dbt_results_parsed:
        dbt_state = dbt_task.get("state") if dbt_task else "queued"
        if dbt_state == "running":
            try:
                log_lines = get_task_log(dag_id, dag_run_id, "dbt_build")
                live_models = parse_dbt_log_for_live_models(log_lines)
                nodes_status.update(live_models)
            except Exception as exc:
                logger.debug("Best-effort operation failed", exc_info=exc)
        elif dbt_state == "failed" and dag_state == "failed":
            try:
                log_lines = get_task_log(dag_id, dag_run_id, "dbt_build")
                live_models = parse_dbt_log_for_live_models(log_lines)
                nodes_status.update(live_models)
            except Exception as exc:
                logger.debug("Best-effort operation failed", exc_info=exc)

    # Ensure all lineage models have at least 'queued' if pipeline is running/queued, or 'success' if DAG succeeded
    lineage = store.get_current_dbt_lineage()
    if dag_state in ("running", "queued"):
        if isinstance(lineage, dict):
            for n in lineage.get("nodes", []):
                n_id = n.get("id")
                if n_id and n_id not in nodes_status:
                    nodes_status[n_id] = "queued"
        try:
            ws_docs = store.get_workspace_docs()
            for doc in ws_docs:
                if getattr(doc, "kind", None) == "model":
                    m_name = doc.metadata.name
                    if m_name not in nodes_status:
                        nodes_status[m_name] = "queued"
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

    # For decoupled DAGs or refresh DAGs, raw tables already loaded in PostgreSQL are marked 'success'
    try:
        from app.catalog import get_connection

        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute("""
                    SELECT table_name FROM information_schema.tables
                    WHERE table_schema = 'raw' AND table_type = 'BASE TABLE';
                """)
                raw_tables = {row[0] for row in cur.fetchall()}
                for t_name in raw_tables:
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


# ==============================================================================
# Postgres Catalog API Endpoints (/api/pg/*)
# ==============================================================================


class CreateSchemaBody(BaseModel):
    name: str


class ColumnDef(BaseModel):
    name: str
    data_type: str
    nullable: bool = True
    primary_key: bool = False
    description: str | None = None


class CreateTableBody(BaseModel):
    name: str
    columns: list[ColumnDef]
    description: str | None = None


class CreateViewBody(BaseModel):
    name: str
    sql: str


class InsertRowBody(BaseModel):
    values: dict[str, Any]


class AddColumnBody(BaseModel):
    name: str
    data_type: str
    nullable: bool = True
    default: str | None = None
    description: str | None = None


class CreateIndexBody(BaseModel):
    index_name: str
    columns: list[str]
    method: str = "btree"
    is_unique: bool = False
    opclass: str | None = None


class AlterColumnBody(BaseModel):
    new_name: str | None = None
    data_type: str | None = None
    nullable: bool | None = None
    default: str | None = None
    description: str | None = None


class UpdateTableDescriptionBody(BaseModel):
    description: str | None = None


def _map_pg_error(e: Exception) -> HTTPException:
    import psycopg2
    import psycopg2.errors

    if isinstance(e, ValueError):
        msg = str(e)
        if "Không được phép xóa" in msg:
            return HTTPException(status_code=403, detail=msg)
        return HTTPException(status_code=400, detail=msg)

    if isinstance(e, psycopg2.OperationalError):
        logger.error("Lỗi kết nối Postgres: %s", e)
        return HTTPException(
            status_code=502, detail="PostgreSQL không phản hồi — kiểm tra container postgres đang chạy"
        )

    if isinstance(e, psycopg2.errors.InsufficientPrivilege):
        return HTTPException(status_code=403, detail="Không đủ quyền thực thi thao tác trên database")

    if isinstance(e, (psycopg2.errors.DuplicateSchema, psycopg2.errors.DuplicateTable)):
        first_line = str(e).split("\n")[0]
        return HTTPException(status_code=409, detail=first_line)

    if isinstance(e, (psycopg2.errors.UndefinedTable, psycopg2.errors.InvalidSchemaName)):
        first_line = str(e).split("\n")[0]
        return HTTPException(status_code=404, detail=first_line)

    if isinstance(e, psycopg2.Error):
        first_line = (getattr(e, "pgerror", None) or str(e)).split("\n")[0]
        return HTTPException(status_code=400, detail=first_line)

    logger.exception("Lỗi không xác định khi truy vấn catalog: %s", e)
    return HTTPException(status_code=500, detail="Lỗi nội bộ khi xử lý catalog Postgres")


@router.get("/pg/schemas")
def get_schemas(include_hidden: bool = False):
    import app.catalog as catalog

    try:
        return {"schemas": catalog.list_schemas(include_hidden=include_hidden)}
    except Exception as e:
        raise _map_pg_error(e) from e


@router.post("/pg/schemas", status_code=201)
def post_schema(body: CreateSchemaBody):
    import app.catalog as catalog

    try:
        catalog.create_schema(body.name)
        return {"name": body.name}
    except Exception as e:
        raise _map_pg_error(e) from e


@router.delete("/pg/schemas/{schema}")
def delete_schema(schema: str, cascade: bool = False):
    import app.catalog as catalog

    try:
        catalog.drop_schema(schema, cascade=cascade)
        return {"status": "dropped", "schema": schema}
    except Exception as e:
        raise _map_pg_error(e) from e


@router.get("/pg/schemas/{schema}/tables")
def get_tables(schema: str):
    import app.catalog as catalog

    try:
        return {"tables": catalog.list_relations(schema)}
    except Exception as e:
        raise _map_pg_error(e) from e


@router.get("/pg/vector-relations")
def get_vector_relations():
    """Catalog-discover vector columns available for the Vector Search UI."""
    import app.catalog as catalog

    try:
        return {"items": catalog.list_vector_relations()}
    except Exception as e:
        raise _map_pg_error(e) from e


@router.post("/pg/schemas/{schema}/tables", status_code=201)
def post_table(schema: str, body: CreateTableBody):
    import app.catalog as catalog

    try:
        columns = [c.model_dump() for c in body.columns]
        if columns:
            columns[0]["_table_description"] = body.description
        catalog.create_table(schema, body.name, columns)
        return {"schema": schema, "name": body.name}
    except Exception as e:
        raise _map_pg_error(e) from e


@router.delete("/pg/schemas/{schema}/tables/{table}")
def delete_table(schema: str, table: str):
    import app.catalog as catalog

    try:
        catalog.drop_table(schema, table)
        return {"status": "dropped", "schema": schema, "table": table}
    except Exception as e:
        raise _map_pg_error(e) from e


@router.patch("/pg/schemas/{schema}/tables/{table}/description")
def patch_table_description(schema: str, table: str, body: UpdateTableDescriptionBody):
    import app.catalog as catalog

    try:
        catalog.update_table_description(schema, table, body.description)
        return {"status": "updated", "schema": schema, "table": table, "description": body.description}
    except Exception as e:
        raise _map_pg_error(e) from e


@router.get("/pg/schemas/{schema}/tables/{table}/columns")
def get_columns(schema: str, table: str):
    import app.catalog as catalog

    try:
        return {"columns": catalog.list_columns(schema, table)}
    except Exception as e:
        raise _map_pg_error(e) from e


@router.post("/pg/schemas/{schema}/tables/{table}/columns", status_code=201)
def post_column(schema: str, table: str, body: AddColumnBody):
    import app.catalog as catalog

    try:
        catalog.add_column(schema, table, body.model_dump())
        return {"status": "created", "schema": schema, "table": table, "column": body.name}
    except Exception as e:
        raise _map_pg_error(e) from e


@router.patch("/pg/schemas/{schema}/tables/{table}/columns/{column}")
def patch_column(schema: str, table: str, column: str, body: AlterColumnBody):
    import app.catalog as catalog

    try:
        catalog.alter_column(schema, table, column, body.model_dump(exclude_unset=True))
        return {"status": "altered", "schema": schema, "table": table, "column": column}
    except Exception as e:
        raise _map_pg_error(e) from e


@router.delete("/pg/schemas/{schema}/tables/{table}/columns/{column}")
def delete_column(schema: str, table: str, column: str, cascade: bool = False):
    import app.catalog as catalog

    try:
        catalog.drop_column(schema, table, column, cascade=cascade)
        return {"status": "dropped", "schema": schema, "table": table, "column": column}
    except Exception as e:
        raise _map_pg_error(e) from e


@router.get("/pg/schemas/{schema}/tables/{table}/preview")
def get_preview(schema: str, table: str, limit: int = 100):
    import app.catalog as catalog

    limit = min(max(1, limit), 500)
    try:
        return catalog.preview(schema, table, limit=limit)
    except Exception as e:
        raise _map_pg_error(e) from e


@router.get("/pg/schemas/{schema}/tables/{table}/overview")
def get_overview(schema: str, table: str, exact: bool = False):
    import app.catalog as catalog

    try:
        return catalog.overview(schema, table, exact=exact)
    except Exception as e:
        raise _map_pg_error(e) from e


@router.get("/pg/schemas/{schema}/tables/{table}/ddl")
def get_ddl(schema: str, table: str):
    import app.catalog as catalog

    try:
        return {"ddl": catalog.build_ddl(schema, table)}
    except Exception as e:
        raise _map_pg_error(e) from e


@router.get("/pg/schemas/{schema}/tables/{table}/indexes")
def get_indexes(schema: str, table: str):
    import app.catalog as catalog

    try:
        return {"indexes": catalog.list_indexes(schema, table)}
    except Exception as e:
        raise _map_pg_error(e) from e


@router.post("/pg/schemas/{schema}/tables/{table}/indexes", status_code=201)
def post_index(schema: str, table: str, body: CreateIndexBody):
    import app.catalog as catalog

    try:
        return catalog.create_index(
            schema=schema,
            table=table,
            index_name=body.index_name,
            columns=body.columns,
            method=body.method,
            is_unique=body.is_unique,
            opclass=body.opclass,
        )
    except Exception as e:
        raise _map_pg_error(e) from e


@router.delete("/pg/schemas/{schema}/indexes/{index_name}")
def delete_index(schema: str, index_name: str):
    import app.catalog as catalog

    try:
        return catalog.drop_index(schema, index_name)
    except Exception as e:
        raise _map_pg_error(e) from e


@router.get("/pg/schemas/{schema}/tables/{table}/columns/{column}/vector-summary")
def get_column_vector_summary(schema: str, table: str, column: str):
    import app.catalog as catalog

    try:
        return catalog.get_vector_summary(schema, table, column)
    except Exception as e:
        raise _map_pg_error(e) from e


@router.post("/pg/schemas/{schema}/views", status_code=201)
def post_view(schema: str, body: CreateViewBody):
    import app.catalog as catalog

    try:
        catalog.create_view(schema, body.name, body.sql)
        return {"schema": schema, "name": body.name}
    except Exception as e:
        raise _map_pg_error(e) from e


@router.delete("/pg/schemas/{schema}/views/{view}")
def delete_view(schema: str, view: str):
    import app.catalog as catalog

    try:
        catalog.drop_view(schema, view)
        return {"status": "dropped", "schema": schema, "view": view}
    except Exception as e:
        raise _map_pg_error(e) from e


@router.post("/pg/schemas/{schema}/materialized-views/{table}/refresh")
def post_refresh_materialized_view(schema: str, table: str, concurrently: bool = False):
    import app.catalog as catalog

    try:
        return catalog.refresh_materialized_view(schema, table, concurrently=concurrently)
    except Exception as e:
        raise _map_pg_error(e) from e


@router.post("/pg/schemas/{schema}/tables/{table}/rows", status_code=201)
def post_row(schema: str, table: str, body: InsertRowBody):
    import app.catalog as catalog

    try:
        catalog.insert_row(schema, table, body.values)
        return {"status": "inserted"}
    except Exception as e:
        raise _map_pg_error(e) from e


@router.delete("/pg/schemas/{schema}/tables/{table}/rows")
def delete_all_rows(schema: str, table: str, cascade: bool = False):
    import app.catalog as catalog

    try:
        catalog.truncate_table(schema, table, cascade=cascade)
        return {"status": "truncated", "schema": schema, "table": table}
    except Exception as e:
        raise _map_pg_error(e) from e


class TriggerRunBody(BaseModel):
    source: str


class TriggerRunResponse(BaseModel):
    dag_id: str
    dag_run_id: str
    state: str
    triggered_by: str = "upload"
    downstream_models: list[str] = []
    skip_dbt: bool = False


@router.post("/trigger/run", response_model=TriggerRunResponse)
def trigger_production_run(body: TriggerRunBody):
    """Nạp THẬT một source (luồng sau khi upload file) + transform downstream của nó.

    Đi qua DAG `adhoc_ingest`, không còn trigger DAG batch chứa source. Ba thứ biến mất:

    1. `409 "chưa được gán vào Pipeline nào"` — source không cần thuộc DAG nào nữa.
    2. `409 "Pipeline đang có run đang chạy"` — DAG batch để max_active_runs=1 (đúng cho
       batch), nên upload một CSV 50 dòng lúc batch Navision chạy 20-30 phút thì bị TỪ CHỐI,
       không phải xếp hàng. adhoc_ingest có khoá riêng (max_active_runs=5).
    3. Tính trước `skip_dbt` rồi truyền vào conf — adhoc_ingest tự dựng
       `source:raw.<dest_table>+` và để dbt quyết định có gì để build.

    `downstream_models` vẫn trả về (từ manifest thật) vì UI dùng nó để hiển thị "nạp xong
    sẽ ảnh hưởng N model", nhưng nó KHÔNG còn điều khiển việc chạy hay không.
    """
    from app.airflow_client import trigger_dag_run

    docs = store.get_workspace_docs()

    source_doc = next((d for d in docs if d.kind == "dlt_source" and d.metadata.name == body.source), None)
    if not source_doc:
        raise HTTPException(status_code=404, detail=f"Source '{body.source}' không tồn tại trong workspace")

    spec = (
        source_doc.spec
        if isinstance(source_doc.spec, dict)
        else (source_doc.spec.model_dump() if hasattr(source_doc.spec, "model_dump") else {})
    )
    dest_table = spec.get("dest_table") or spec.get("table") or body.source

    # Lineage từ MANIFEST của dbt — cùng hàm mà /api/ingestion/status dùng. Trước đây
    # endpoint này tự dựng lineage bằng regex rồi BFS riêng, nên hai endpoint trả lời khác
    # nhau cho cùng câu hỏi, và regex sót quan hệ qua Jinja/macro.
    downstream_list = find_downstream_models_from_lineage(dest_table, store.get_current_dbt_lineage())

    try:
        dag_run_id = trigger_dag_run(
            "adhoc_ingest",
            conf={
                "source": body.source,
                "test": False,
                "with_dbt": True,
            },
        )
    except requests.exceptions.RequestException as e:
        raise _map_airflow_error(e) from e

    return TriggerRunResponse(
        dag_id="adhoc_ingest",
        dag_run_id=dag_run_id,
        state="queued",
        triggered_by="upload",
        downstream_models=downstream_list,
        skip_dbt=False,
    )


@router.post("/landing/upload")
async def landing_upload(
    file: UploadFile = File(...),
    source: str | None = Form(None),
):
    try:
        filename = file.filename or "upload.dat"
        info = save_landing_file(filename=filename, content_or_stream=file.file, source_name=source)
        # Không ghi audit log ở đây — record chỉ tạo khi user nhấn Import Directly to RAW
        return {"success": True, "file": info}
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from None


@router.post("/landing/inspect-upload")
async def landing_inspect_upload(
    file: UploadFile = File(...),
    source: str | None = Form(None),
):
    """Lưu file vào landing zone và inspect schema + 50 sample rows tức thì."""
    try:
        filename = file.filename or "upload.dat"
        info = save_landing_file(filename=filename, content_or_stream=file.file, source_name=source)
        target_path = get_safe_landing_file(info["path"])
        inspect_res = inspect_file_content(target_path, limit=50)
        # Không ghi audit log ở đây — record chỉ tạo khi user nhấn Import Directly to RAW
        return {
            "success": True,
            "file": info,
            "format": inspect_res["format"],
            "columns": inspect_res["columns"],
            "sample_rows": inspect_res["sample_rows"],
            "total_preview_rows": inspect_res["total_preview_rows"],
        }
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from None


@router.get("/landing/preview/{file_path:path}")
def landing_preview(file_path: str):
    """Xem trước 50 dòng của file trong landing zone."""
    try:
        target_path = get_safe_landing_file(file_path)
        inspect_res = inspect_file_content(target_path, limit=50)
        return {
            "success": True,
            "file_path": file_path,
            "format": inspect_res["format"],
            "columns": inspect_res["columns"],
            "sample_rows": inspect_res["sample_rows"],
            "total_preview_rows": inspect_res["total_preview_rows"],
        }
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e)) from None


@router.get("/landing/download/{file_path:path}")
def landing_download(file_path: str):
    """Download file nguyên bản từ landing zone."""
    try:
        target_path = get_safe_landing_file(file_path)
        return FileResponse(
            path=str(target_path),
            filename=target_path.name,
            media_type="application/octet-stream",
        )
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e)) from None


@router.get("/landing/logs")
def landing_get_logs():
    """Lấy danh sách lịch sử nạp file (File Ingestion Logs)."""
    return {"logs": list_file_import_logs()}


class FileImportLogPayload(BaseModel):
    id: str | None = None
    filename: str
    file_path: str | None = None
    format: str | None = None
    size_bytes: int | None = None
    uploaded_at: str | None = None
    source_name: str | None = None
    dest_table: str | None = None
    write_disposition: str | None = "merge"
    primary_key: str | list[str] | None = None
    columns_map: dict[str, str] | None = None
    entity_code: str | None = None
    entity_column: str | None = None
    status: str | None = "pending"
    rows_loaded: int | None = None
    last_run_at: str | None = None


@router.post("/landing/logs")
def landing_record_log(payload: FileImportLogPayload):
    """Ghi nhận hoặc cập nhật lịch sử nạp file."""
    res = record_file_import_log(payload.model_dump())
    return {"success": True, "log": res}


@router.get("/landing/files")
def landing_files():
    return {"files": list_landing_files()}


@router.delete("/landing/files/{file_path:path}")
def landing_delete_file(file_path: str):
    try:
        deleted = delete_landing_file(rel_path=file_path)
        if not deleted:
            raise HTTPException(status_code=404, detail="File không tồn tại")
        return {"success": True, "path": file_path}
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from None


class DirectFileImportPayload(BaseModel):
    file_path: str
    dest_table: str
    write_disposition: str = "merge"
    primary_key: str | list[str] | None = None
    columns_map: dict[str, str] | None = None
    entity_code: str | None = None
    entity_column: str | None = "_entity_code"
    with_dbt: bool = False
    test: bool = False


@router.post("/landing/import-direct", response_model=TriggerRunResponse)
def landing_import_direct(payload: DirectFileImportPayload):
    """Nạp trực tiếp một file từ landing zone vào PostgreSQL RAW layer mà KHÔNG tạo YAML trong Workspace."""
    from app.airflow_client import trigger_dag_run
    from app.landing import get_safe_landing_file, record_file_import_log

    try:
        target_path = get_safe_landing_file(payload.file_path)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from None

    if payload.write_disposition == "merge" and not (payload.primary_key and str(payload.primary_key).strip()):
        raise HTTPException(
            status_code=400,
            detail="Primary Key is required when Write Disposition is 'merge'. Please specify a Primary Key column.",
        )

    dest_table = payload.dest_table.strip()
    if not dest_table:
        raise HTTPException(status_code=400, detail="Destination Table name is required.")

    import re

    if not re.match(r"^[a-z_][a-z0-9_]{0,62}$", dest_table):
        raise HTTPException(
            status_code=400,
            detail=f"Invalid Destination Table '{dest_table}': must start with a lowercase letter or underscore and only contain a-z, 0-9, _ (max 63 chars).",
        )

    if not payload.test:
        # Ghi nhận log running vào audit trail — import_triggered=True → luôn INSERT record mới
        record_file_import_log(
            {
                "import_triggered": True,
                "filename": target_path.name,
                "file_path": payload.file_path,
                "dest_table": dest_table,
                "write_disposition": payload.write_disposition,
                "primary_key": payload.primary_key,
                "columns_map": payload.columns_map,
                "entity_code": payload.entity_code,
                "entity_column": payload.entity_column,
                "status": "running",
                "last_run_at": datetime.datetime.now(datetime.UTC).isoformat(),
            }
        )

    # Tìm downstream models nếu có
    downstream_list = (
        [] if payload.test else find_downstream_models_from_lineage(dest_table, store.get_current_dbt_lineage())
    )

    conf = {
        "file_import": True,
        "test": bool(payload.test),
        "file_path": payload.file_path,
        "dest_table": dest_table,
        "write_disposition": payload.write_disposition,
        "primary_key": payload.primary_key,
        "columns_map": payload.columns_map,
        "entity_code": payload.entity_code,
        "entity_column": payload.entity_column,
        "with_dbt": False if payload.test else bool(payload.with_dbt),
    }

    try:
        dag_run_id = trigger_dag_run("adhoc_ingest", conf=conf)
    except requests.exceptions.RequestException as e:
        raise _map_airflow_error(e) from e

    return TriggerRunResponse(
        dag_id="adhoc_ingest",
        dag_run_id=dag_run_id,
        state="queued",
        triggered_by="file_import",
        downstream_models=downstream_list,
        skip_dbt=not payload.with_dbt,
    )


# ---------------------------------------------------------------------------
# Access Governance & Database User Management Endpoints
# ---------------------------------------------------------------------------

from app.access_governance import (
    AccessGovernanceService,
    AccessOverview,
    ActiveSession,
    CreateUserRequest,
    EntityItem,
    FullProvisionRequest,
    GrantRlsRequest,
    PermissionsMatrixResponse,
    ProtectedTableItem,
    ProvisionUserRequest,
    ProvisionUserResponse,
    QuerySimulateResponse,
    RlsMapping,
    RoleSummary,
    ToggleLayerPrivilegeRequest,
    UpdateUserRequest,
    UserProfileResponse,
)


@router.get("/postgres/roles", response_model=list[RoleSummary], tags=["Access Governance"])
def list_postgres_roles():
    """Liệt kê danh sách database roles/users trong PostgreSQL DWH."""
    try:
        service = AccessGovernanceService()
        return service.list_roles()
    except Exception:
        logger.exception("Lỗi khi lấy danh sách roles")
        raise HTTPException(status_code=500, detail="Access operation failed") from None


@router.post("/postgres/roles", response_model=RoleSummary, status_code=201, tags=["Access Governance"])
def create_postgres_user(payload: CreateUserRequest):
    """Tạo mới database user kèm password, hạn dùng và gán role an toàn."""
    try:
        service = AccessGovernanceService()
        return service.create_user(payload)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from None
    except Exception:
        logger.exception("Lỗi khi tạo database user")
        raise HTTPException(status_code=500, detail="Access operation failed") from None


@router.post(
    "/postgres/roles/provision",
    response_model=ProvisionUserResponse,
    status_code=201,
    tags=["Access Governance"],
)
def provision_postgres_user(payload: ProvisionUserRequest, response: Response):
    """Provision a database user and return its generated password exactly once."""
    try:
        service = AccessGovernanceService()
        result = service.provision_user(payload)
        response.headers["Cache-Control"] = "no-store"
        return result
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from None
    except Exception:
        logger.exception("Lỗi khi provision database user")
        raise HTTPException(status_code=500, detail="Access operation failed") from None


@router.patch("/postgres/roles/{role_name}", response_model=RoleSummary, tags=["Access Governance"])
def update_postgres_user(role_name: str, payload: UpdateUserRequest):
    """Cập nhật trạng thái database user (khoá/mở khoá, đổi password, gia hạn)."""
    try:
        service = AccessGovernanceService()
        return service.update_user(role_name, payload)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from None
    except Exception:
        logger.exception("Lỗi khi cập nhật database user")
        raise HTTPException(status_code=500, detail="Access operation failed") from None


@router.delete("/postgres/roles/{role_name}", tags=["Access Governance"])
def delete_postgres_user(role_name: str):
    """Xoá database user an toàn sau khi đã ngắt kết nối."""
    try:
        service = AccessGovernanceService()
        service.delete_user(role_name)
        return {"success": True, "message": f"Role '{role_name}' deleted successfully"}
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from None
    except Exception:
        logger.exception("Lỗi khi xoá database user")
        raise HTTPException(status_code=500, detail="Access operation failed") from None


@router.get(
    "/postgres/permissions-matrix",
    response_model=PermissionsMatrixResponse,
    tags=["Access Governance"],
)
def get_permissions_matrix():
    """Lấy ma trận quyền của tất cả roles trên 4 layers (raw, staging, dwh, mart)."""
    try:
        service = AccessGovernanceService()
        return service.get_permissions_matrix()
    except Exception:
        logger.exception("Lỗi khi lấy permissions matrix")
        raise HTTPException(status_code=500, detail="Access operation failed") from None


@router.get("/postgres/access-overview", response_model=AccessOverview, tags=["Access Governance"])
def get_access_overview():
    """Return the server-derived access posture and policy findings."""
    try:
        service = AccessGovernanceService()
        return service.get_access_overview()
    except Exception:
        logger.exception("Lỗi khi lấy access overview")
        raise HTTPException(status_code=500, detail="Access operation failed") from None


@router.get("/postgres/activity", response_model=list[ActiveSession], tags=["Access Governance"])
def list_active_activity():
    """Lấy danh sách các session đang kết nối trong PostgreSQL DWH."""
    try:
        service = AccessGovernanceService()
        return service.list_active_sessions()
    except Exception:
        logger.exception("Lỗi khi lấy active sessions")
        raise HTTPException(status_code=500, detail="Access operation failed") from None


@router.post("/postgres/activity/{pid}/terminate", tags=["Access Governance"])
def terminate_postgres_session(pid: int):
    """Huỷ session / query đang chạy bởi PID."""
    try:
        service = AccessGovernanceService()
        terminated = service.terminate_session(pid)
        return {"success": terminated, "pid": pid}
    except Exception:
        logger.exception("Lỗi khi terminate session")
        raise HTTPException(status_code=500, detail="Access operation failed") from None


@router.get("/postgres/entities", response_model=list[EntityItem], tags=["Access Governance"])
def list_available_entities():
    """Lấy danh sách entities từ dwh.dim_entity phục vụ dropdown phân quyền RLS."""
    try:
        service = AccessGovernanceService()
        return service.list_entities()
    except Exception:
        logger.exception("Lỗi khi lấy entities")
        raise HTTPException(status_code=500, detail="Access operation failed") from None


@router.get("/postgres/rls-mappings", response_model=list[RlsMapping], tags=["Access Governance"])
def list_rls_mappings():
    """Lấy danh sách phân quyền RLS entity access."""
    try:
        service = AccessGovernanceService()
        return service.list_rls_mappings()
    except Exception:
        logger.exception("Lỗi khi lấy RLS mappings")
        raise HTTPException(status_code=500, detail="Access operation failed") from None


@router.post("/postgres/rls-mappings", response_model=RlsMapping, status_code=201, tags=["Access Governance"])
def grant_rls_mapping(payload: GrantRlsRequest):
    """Gán quyền truy cập entity cho database user."""
    try:
        service = AccessGovernanceService()
        return service.grant_rls_mapping(
            username=payload.username,
            entity_code=payload.entity_code,
            access_role=payload.access_role,
            notes=payload.notes,
        )
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from None
    except Exception as e:
        logger.exception("Lỗi khi gán RLS mapping")
        raise HTTPException(status_code=500, detail=str(e)) from None


@router.delete("/postgres/rls-mappings/{username}/{entity_code}", tags=["Access Governance"])
def revoke_rls_mapping(username: str, entity_code: str):
    """Thu hồi quyền truy cập entity của database user."""
    try:
        service = AccessGovernanceService()
        revoked = service.revoke_rls_mapping(username, entity_code)
        return {"success": revoked, "message": f"Revoked entity {entity_code} for user {username}"}
    except Exception:
        logger.exception("Lỗi khi thu hồi RLS mapping")
        raise HTTPException(status_code=500, detail="Access operation failed") from None


@router.get("/postgres/users/{username}/profile", response_model=UserProfileResponse, tags=["Access Governance"])
def get_user_profile(username: str):
    """Lấy hồ sơ 360° toàn diện của người dùng (tài khoản, quyền layer, RLS mappings, bảng bảo vệ, sessions)."""
    try:
        service = AccessGovernanceService()
        return service.get_user_profile(username)
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e)) from None
    except Exception:
        logger.exception("Lỗi khi lấy user profile cho %s", username)
        raise HTTPException(status_code=500, detail="Access operation failed") from None


@router.put("/postgres/users/{username}/layer-privilege", tags=["Access Governance"])
def toggle_user_layer_privilege(username: str, payload: ToggleLayerPrivilegeRequest):
    """Cấp hoặc thu hồi quyền layer (USAGE, SELECT, CREATE...) cho user."""
    try:
        service = AccessGovernanceService()
        res = service.toggle_user_layer_privilege(
            username=username,
            schema_name=payload.schema_name,
            privilege=payload.privilege,
            grant=payload.grant,
        )
        return res
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from None
    except Exception as e:
        logger.exception("Lỗi khi toggle layer privilege cho %s", username)
        raise HTTPException(status_code=500, detail=str(e)) from None


@router.post("/postgres/users/provision-full", status_code=201, tags=["Access Governance"])
def provision_user_full(payload: FullProvisionRequest):
    """Tạo user trọn gói: tạo tài khoản + cấp quyền layer + gán RLS entities trong 1 transaction."""
    try:
        service = AccessGovernanceService()
        return service.provision_user_full(payload)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from None
    except Exception as e:
        logger.exception("Lỗi khi provision user full")
        raise HTTPException(status_code=500, detail=str(e)) from None


@router.post("/postgres/entities/ensure", response_model=EntityItem, tags=["Access Governance"])
def ensure_entity_exists(payload: EntityItem):
    """Đảm bảo pháp nhân tồn tại trong danh mục dwh.dim_entity (Just-In-Time creation)."""
    try:
        service = AccessGovernanceService()
        return service.ensure_entity(payload.entity_code, payload.entity_name)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from None
    except Exception as e:
        logger.exception("Lỗi khi ensure entity")
        raise HTTPException(status_code=500, detail=str(e)) from None


@router.get("/postgres/protected-tables", response_model=list[ProtectedTableItem], tags=["Access Governance"])
def list_protected_tables():
    """Lấy danh sách các bảng đang được bảo vệ bởi Row-Level Security (RLS)."""
    try:
        service = AccessGovernanceService()
        return service.list_protected_tables()
    except Exception:
        logger.exception("Lỗi khi lấy danh sách protected tables")
        raise HTTPException(status_code=500, detail="Access operation failed") from None


@router.post("/postgres/users/{username}/simulate", response_model=QuerySimulateResponse, tags=["Access Governance"])
def simulate_user_query(username: str, table_name: str = "mart_regional_sales"):
    """Chạy thử truy vấn SQL mô phỏng dưới quyền user để kiểm tra bộ lọc RLS."""
    try:
        service = AccessGovernanceService()
        return service.simulate_user_query(username, table_name)
    except Exception as e:
        logger.exception("Lỗi khi mô phỏng truy vấn user")
        raise HTTPException(status_code=500, detail=str(e)) from None
