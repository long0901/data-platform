"""Landing Zone file upload, preview, audit logs & direct import endpoints (/api/landing/*)."""

from __future__ import annotations

import logging
from typing import Any

import requests
from fastapi import APIRouter, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel

from app.services import store
from app.compiler.dbt_manifest_lineage import find_downstream_models_from_lineage
from app.services.landing import (
    delete_landing_file,
    get_safe_landing_file,
    inspect_file_content,
    list_file_import_logs,
    list_landing_files,
    record_file_import_log,
    save_landing_file,
)

logger = logging.getLogger(__name__)
router = APIRouter()


class TriggerRunResponse(BaseModel):
    dag_id: str
    dag_run_id: str
    state: str
    triggered_by: str = "upload"
    downstream_models: list[str] = []
    skip_dbt: bool = False


def _map_airflow_error(e: requests.exceptions.RequestException) -> HTTPException:
    logger.warning("Airflow REST API unreachable: %s", e)
    return HTTPException(status_code=502, detail="Airflow REST API unreachable — check control plane logs")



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
    from app.services.airflow_client import trigger_dag_run
    from app.services.landing import get_safe_landing_file, record_file_import_log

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
