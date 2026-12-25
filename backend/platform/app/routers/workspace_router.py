"""Declarative workspace, bundle Plan/Apply/Rollback, file browser & lineage endpoints."""

from __future__ import annotations

import logging
from pathlib import Path
from typing import Any

from fastapi import APIRouter, HTTPException, Query, Response, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel
from starlette.concurrency import run_in_threadpool

from app.bundle.dag_edit import delete_dag_from_bundle, upsert_dag_in_bundle
from app.bundle.diff import plan_diff, runtime_file_diff
from app.bundle.schema import WorkspaceDoc
from app.bundle.validator import collect_workspace_warnings, validate_workspace
from app.bundle.workspace_edit import (
    delete_source_from_bundle,
    get_current_bundle_entries,
    upsert_source_to_bundle,
)
from app.bundle.zipper import unzip_entries, zip_entries
from app.compiler import compile_workspace
from app.core.config import get_settings
from app.services import store
from app.services.apply_engine import _run_dbt_parse, apply_plan, rollback
from app.services.connections import list_connection_names
from app.services.landing import list_file_import_logs
from app.services.plan_store import save_plan

logger = logging.getLogger(__name__)
router = APIRouter(tags=["workspace"])

MAX_PLAN_ZIP_BYTES = 50 * 1024 * 1024  # 50MB


class ApplyBody(BaseModel):
    plan_id: str
    force: bool = False


class WorkspaceFileSaveBody(BaseModel):
    path: str
    content: str


class SourceUpsertBody(BaseModel):
    name: str
    spec: dict[str, Any]


class DagUpsertBody(BaseModel):
    name: str
    spec: dict[str, Any]


def _error_detail(res: dict[str, Any]) -> list[str] | str:
    """Chuẩn hoá trường lỗi tại tầng HTTP: ưu tiên 'errors' (list), fallback 'error' (str)."""
    if "errors" in res:
        return res["errors"]
    return res.get("error", "unknown error")


def _diff_and_save_plan_locked(ws: WorkspaceDoc, zip_data: bytes, entries: dict[str, bytes]) -> dict[str, Any]:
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


def plan_from_edited_entries(updated_entries: dict[str, bytes]) -> dict[str, Any]:
    """Flow chung cho mọi API sửa bundle: validate -> diff -> save plan (chưa apply)."""
    ws = WorkspaceDoc.load_from_entries(updated_entries)
    errors = validate_workspace(ws, set(list_connection_names()))
    warnings = collect_workspace_warnings(ws)
    if errors:
        return {"plan_id": None, "errors": errors, "warnings": warnings, "summary": {}, "details": []}
    zip_data = zip_entries(updated_entries)
    res = _diff_and_save_plan_locked(ws, zip_data, updated_entries)
    return {"errors": [], "warnings": warnings, **res}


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
        raise HTTPException(status_code=400, detail=str(e)) from None
    except Exception:
        raise HTTPException(status_code=400, detail="file không phải zip hợp lệ") from None

    ws = WorkspaceDoc.load_from_entries(entries)
    errors = validate_workspace(ws, set(list_connection_names()))
    warnings = collect_workspace_warnings(ws)
    if errors:
        return {"plan_id": None, "errors": errors, "warnings": warnings, "summary": {}, "details": []}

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
        raise HTTPException(status_code=404, detail=_error_detail(res))
    if status == "stale":
        raise HTTPException(status_code=409, detail=_error_detail(res))
    if status == "blocked":
        raise HTTPException(status_code=423, detail=_error_detail(res))
    if status == "failed":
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
    """Export current/bundle (source of truth, không compiled code, không secrets)."""
    bundle_dir = store.current_link() / "bundle"
    if not bundle_dir.exists():
        raise HTTPException(status_code=404, detail="no active workspace")
    files = {str(p.relative_to(bundle_dir)): p.read_bytes() for p in bundle_dir.rglob("*") if p.is_file()}
    return Response(
        content=zip_entries(files),
        media_type="application/zip",
        headers={"Content-Disposition": 'attachment; filename="workspace.zip"'},
    )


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
    empty_stats = {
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
    if not bundle_dir.exists():
        return {
            "active_apply_id": store.get_active_apply_id(),
            "files": [],
            "stats": empty_stats,
        }

    docs = store.get_workspace_docs()
    doc_by_path = {d.path: d for d in docs if d.path}

    files = []
    total_bytes = 0
    stats = dict(empty_stats)

    for p in sorted(bundle_dir.rglob("*")):
        if not p.is_file():
            continue
        rel_path = str(p.relative_to(bundle_dir))
        size = p.stat().st_size
        total_bytes += size
        stats["total_files"] += 1

        ext = p.suffix.lstrip(".").lower()
        kind = "other"
        name = p.stem

        if rel_path.startswith("data/"):
            kind = "data_file"
        elif rel_path in doc_by_path:
            d = doc_by_path[rel_path]
            kind = d.kind
            name = d.metadata.name
        elif rel_path.startswith(("dags/", "pipelines/")):
            kind = "dag"
        elif rel_path.startswith(("sources/", "ingestion/")):
            kind = "dlt_source"
        elif rel_path.startswith(("models/", "transformation/")):
            kind = "dbt_model"
        elif rel_path.startswith("seeds/"):
            kind = "dbt_seed"
        elif rel_path.startswith("vectors/"):
            kind = "vector_profile"
        elif rel_path.startswith("dashboards/"):
            kind = "bi_dashboard"
        elif rel_path.startswith(("metabase/", "bi/")):
            if "/models/" in rel_path or rel_path.startswith(("metabase/models/", "bi/models/")):
                kind = "metabase_model"
            elif "/questions/" in rel_path or rel_path.startswith(("metabase/questions/", "bi/questions/")):
                kind = "metabase_question"
            elif "/dashboards/" in rel_path or rel_path.startswith(("metabase/dashboards/", "bi/dashboards/")):
                kind = "metabase_dashboard"
            elif (
                "/collections/" in rel_path
                or rel_path.startswith(("metabase/collections/", "bi/collections/"))
                or rel_path.endswith(("collection.yaml", "collection.yml"))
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


def _resolve_bundle_file(path: str) -> tuple[str, Path]:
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

    return normalized_path, target_file


@router.get("/workspace/file")
def workspace_file(path: str = Query(..., description="Relative path of the file in workspace bundle")):
    """Returns the text content of a specific file in the active workspace bundle."""
    normalized_path, target_file = _resolve_bundle_file(path)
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
    _, target_file = _resolve_bundle_file(path)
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
    return plan_from_edited_entries(entries)


@router.post("/workspace/sources")
def workspace_upsert_source(body: SourceUpsertBody):
    """Programmatically upsert a source and return a plan diff."""
    entries = get_current_bundle_entries()
    try:
        updated_entries = upsert_source_to_bundle(entries, body.name, body.spec)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from None
    return plan_from_edited_entries(updated_entries)


@router.delete("/workspace/sources/{name}")
def workspace_delete_source(name: str):
    """Programmatically delete a source and return a plan diff."""
    entries = get_current_bundle_entries()
    try:
        updated_entries = delete_source_from_bundle(entries, name)
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e)) from None
    return plan_from_edited_entries(updated_entries)


@router.post("/workspace/dags")
def workspace_upsert_dag(body: DagUpsertBody):
    """Upsert một pipeline DAG (Pipeline Builder) và trả plan diff."""
    entries = get_current_bundle_entries()
    try:
        updated_entries = upsert_dag_in_bundle(entries, body.name, body.spec)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from None
    return plan_from_edited_entries(updated_entries)


@router.delete("/workspace/dags/{name}")
def workspace_delete_dag(name: str):
    """Xóa một pipeline DAG khỏi bundle (sources/models giữ nguyên) và trả plan diff."""
    entries = get_current_bundle_entries()
    try:
        updated_entries = delete_dag_from_bundle(entries, name)
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e)) from None
    return plan_from_edited_entries(updated_entries)


@router.get("/workspace/dags")
def workspace_dags():
    return {"dag_ids": store.get_active_dag_ids()}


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

    compiled_file = store.current_link() / "build" / "sources" / f"{name}.py"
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


@router.get("/workspace/lineage")
def workspace_lineage():
    """Lineage kết hợp dbt manifest + Ingestion sources (Database & File Landing)."""
    lineage = store.get_current_dbt_lineage()
    nodes = []
    edges = []
    seen_nodes: set[str] = set()
    seen_edges: set[tuple[str | None, str | None]] = set()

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
        for doc in store.get_workspace_docs():
            if doc.kind != "dlt_source":
                continue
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
                nodes.append({"id": raw_target_id, "layer": "raw", "resource_type": "source"})

            edge_key = (ingest_node_id, raw_target_id)
            if edge_key not in seen_edges:
                seen_edges.add(edge_key)
                edges.append({"source": ingest_node_id, "target": raw_target_id})
    except Exception as e:
        logger.warning("Error augmenting ingestion lineage nodes: %s", e)

    # 2. Bổ sung Ingestion Nodes từ File Landing Zone (File Imports)
    try:
        for flog in list_file_import_logs():
            dest_table = flog.get("dest_table")
            fname = flog.get("filename") or flog.get("file_path")
            fmt = flog.get("format") or "file"
            if not (dest_table and fname):
                continue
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
                nodes.append({"id": raw_target_id, "layer": "raw", "resource_type": "source"})

            edge_key = (file_node_id, raw_target_id)
            if edge_key not in seen_edges:
                seen_edges.add(edge_key)
                edges.append({"source": file_node_id, "target": raw_target_id})
    except Exception as exc:
        logger.debug("Best-effort operation failed", exc_info=exc)

    return {"origin": "manifest+ingestion", "nodes": nodes, "edges": edges}
