"""Landing Zone file management utilities.

Allows uploading, listing, and deleting raw files (CSV, Excel, Parquet)
stored in LANDING_DIR (<landing_dir>/<filename>).
"""

from __future__ import annotations

import datetime
import fnmatch
import logging
import os
from pathlib import Path
from typing import Any

from app.services import store
from app.core.config import get_settings

logger = logging.getLogger(__name__)

ALLOWED_EXTENSIONS = {".csv", ".xlsx", ".parquet", ".jsonl", ".json", ".ndjson"}
MAX_FILE_SIZE = 500 * 1024 * 1024  # 500MB


def get_landing_dir() -> Path:
    landing_path = (
        os.environ.get("PLATFORM_LANDING_DIR")
        or os.environ.get("LANDING_DIR")
        or str(Path(get_settings().workspace_dir).parent / "landing")
    )
    p = Path(landing_path)
    p.mkdir(parents=True, exist_ok=True)
    return p


def validate_file_name(filename: str) -> tuple[Path, str]:
    if not filename or "/" in filename or "\\" in filename or ".." in filename:
        raise ValueError("Tên filename không hợp lệ (chỉ chấp nhận tên tệp đơn lẻ)")

    ext = Path(filename).suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise ValueError(
            f"Định dạng file không được hỗ trợ ({ext}). Chỉ chấp nhận CSV (.csv), Parquet (.parquet), JSON/JSONL (.json, .jsonl)"
        )

    base_dir = get_landing_dir()
    target_file = base_dir / filename
    return target_file, ext


def _format_size(size_bytes: int) -> str:
    if size_bytes < 1024:
        return f"{size_bytes} B"
    elif size_bytes < 1024 * 1024:
        return f"{size_bytes / 1024:.1f} KB"
    else:
        return f"{size_bytes / (1024 * 1024):.1f} MB"


def _detect_format(filename: str) -> str:
    ext = Path(filename).suffix.lower()
    if ext == ".csv":
        return "CSV"
    elif ext == ".xlsx":
        return "Excel (.xlsx)"
    elif ext == ".parquet":
        return "Parquet"
    elif ext in [".jsonl", ".ndjson"]:
        return "JSONL"
    elif ext == ".json":
        return "JSON"
    return "Unknown"


def _get_filesystem_sources() -> list[dict]:
    docs = store.get_workspace_docs()
    if not docs:
        return []
    sources = []
    for d in docs:
        if d.kind == "dlt_source":
            spec = (
                d.spec if isinstance(d.spec, dict) else (d.spec.model_dump() if hasattr(d.spec, "model_dump") else {})
            )
            if spec.get("source_type") == "filesystem":
                sources.append(
                    {
                        "name": d.metadata.name,
                        "file_glob": spec.get("file_glob") or "",
                        "dest_table": spec.get("dest_table") or spec.get("table") or d.metadata.name,
                    }
                )
    return sources


def _match_file_to_source(rel_path: str, filename: str, sources: list[dict]) -> dict | None:
    if rel_path.startswith("processed/"):
        return None

    for s in sources:
        glob_pat = s.get("file_glob", "")
        if not glob_pat:
            continue
        # Ưu tiên match theo đường dẫn tương đối (subfolder/file)
        if fnmatch.fnmatch(rel_path, glob_pat):
            return s
        # Fallback match basename chỉ khi cả hai đều flat (không có thư mục con)
        if "/" not in rel_path and "/" not in glob_pat and fnmatch.fnmatch(filename, glob_pat):
            return s
    return None


def resolve_upload_target(filename: str, source_name: str | None = None) -> tuple[Path, str, str | None, str | None]:
    import posixpath

    validate_file_name(filename)
    base_dir = get_landing_dir()
    fs_sources = _get_filesystem_sources()

    if source_name:
        target_src = next((s for s in fs_sources if s["name"] == source_name), None)
        if not target_src:
            raise ValueError(f"Không tìm thấy source '{source_name}' loại filesystem trong workspace")

        file_glob = target_src.get("file_glob") or "*.csv"
        subdir = posixpath.dirname(file_glob).strip("/")
        if subdir.startswith("/") or ".." in subdir:
            raise ValueError(f"file_glob '{file_glob}' của source '{source_name}' chứa đường dẫn không an toàn")

        rel_path = f"{subdir}/{filename}" if subdir else filename
        # Kiểm tra file name/path có khớp glob không
        if not fnmatch.fnmatch(rel_path, file_glob) and not fnmatch.fnmatch(filename, posixpath.basename(file_glob)):
            raise ValueError(f"Tệp '{filename}' không khớp với mẫu file_glob '{file_glob}' của source '{source_name}'")

        target_file = base_dir / rel_path
        target_file.parent.mkdir(parents=True, exist_ok=True)
        return target_file, rel_path, target_src["name"], target_src["dest_table"]

    # Không chỉ định source cụ thể -> lưu flat vào root landing
    target_file = base_dir / filename
    matched = _match_file_to_source(filename, filename, fs_sources)
    return target_file, filename, (matched["name"] if matched else None), (matched["dest_table"] if matched else None)


def save_landing_file(filename: str, content_or_stream, source_name: str | None = None) -> dict:
    target_file, rel_path, matched_source, dest_table = resolve_upload_target(filename, source_name)

    if isinstance(content_or_stream, (bytes, bytearray)):
        if len(content_or_stream) > MAX_FILE_SIZE:
            raise ValueError(f"Dung lượng file vượt quá giới hạn 500MB ({len(content_or_stream)} bytes)")
        target_file.write_bytes(content_or_stream)
    else:
        # Stream copy (chunk 1MB)
        total_written = 0
        with target_file.open("wb") as out_f:
            while True:
                chunk = content_or_stream.read(1024 * 1024)
                if not chunk:
                    break
                total_written += len(chunk)
                if total_written > MAX_FILE_SIZE:
                    out_f.close()
                    if target_file.exists():
                        target_file.unlink()
                    raise ValueError("Dung lượng file vượt quá giới hạn 500MB")
                out_f.write(chunk)

    stat = target_file.stat()
    status = "matched" if matched_source else "pending"

    return {
        "filename": filename,
        "path": rel_path,
        "size_bytes": stat.st_size,
        "size_formatted": _format_size(stat.st_size),
        "format": _detect_format(filename),
        "mtime": datetime.datetime.fromtimestamp(stat.st_mtime, tz=datetime.UTC).isoformat(),
        "status": status,
        "matched_source": matched_source,
        "dest_table": dest_table,
    }


def list_landing_files() -> list[dict]:
    base_dir = get_landing_dir()
    files = []
    fs_sources = _get_filesystem_sources()

    for f in base_dir.rglob("*"):
        if f.is_file() and f.suffix.lower() in ALLOWED_EXTENSIONS:
            stat = f.stat()
            rel_path = str(f.relative_to(base_dir)).replace("\\", "/")

            if rel_path.startswith("processed/"):
                segments = rel_path.split("/")
                matched_source = segments[1] if len(segments) >= 3 else None
                status = "processed"
                dest_tbl = None
                if matched_source:
                    src_match = next((s for s in fs_sources if s["name"] == matched_source), None)
                    dest_tbl = src_match["dest_table"] if src_match else None

                files.append(
                    {
                        "filename": f.name,
                        "path": rel_path,
                        "size_bytes": stat.st_size,
                        "size_formatted": _format_size(stat.st_size),
                        "format": _detect_format(f.name),
                        "mtime": datetime.datetime.fromtimestamp(stat.st_mtime, tz=datetime.UTC).isoformat(),
                        "status": status,
                        "matched_source": matched_source,
                        "dest_table": dest_tbl,
                    }
                )
            else:
                matched = _match_file_to_source(rel_path, f.name, fs_sources)
                status = "matched" if matched else "pending"
                files.append(
                    {
                        "filename": f.name,
                        "path": rel_path,
                        "size_bytes": stat.st_size,
                        "size_formatted": _format_size(stat.st_size),
                        "format": _detect_format(f.name),
                        "mtime": datetime.datetime.fromtimestamp(stat.st_mtime, tz=datetime.UTC).isoformat(),
                        "status": status,
                        "matched_source": matched["name"] if matched else None,
                        "dest_table": matched["dest_table"] if matched else None,
                    }
                )

    files.sort(key=lambda x: str(x.get("mtime") or ""), reverse=True)
    return files


def get_safe_landing_file(rel_path: str) -> Path:
    if not rel_path or ".." in rel_path:
        raise ValueError("Đường dẫn file không hợp lệ")
    base_dir = get_landing_dir().resolve()
    target_file = (base_dir / rel_path).resolve()
    try:
        target_file.relative_to(base_dir)
    except ValueError:
        raise ValueError("Đường dẫn file không nằm trong landing zone") from None
    if not target_file.exists() or not target_file.is_file():
        raise ValueError(f"Tệp '{rel_path}' không tồn tại trong landing zone")
    return target_file


def delete_landing_file(rel_path: str) -> bool:
    if not rel_path or ".." in rel_path:
        raise ValueError("Đường dẫn file không hợp lệ")

    base_dir = get_landing_dir().resolve()
    target_file = (base_dir / rel_path).resolve()

    try:
        target_file.relative_to(base_dir)
    except ValueError:
        raise ValueError("Đường dẫn file không nằm trong landing zone") from None

    deleted = False
    if target_file.exists() and target_file.is_file():
        target_file.unlink()
        deleted = True

    # Option B: xóa TẤT CẢ audit records liên quan đến file này (kể cả nhiều lần import)
    logs_path = _get_logs_file()
    if logs_path.exists():
        try:
            import json

            logs = json.loads(logs_path.read_text(encoding="utf-8"))
            if isinstance(logs, list):
                filename = Path(rel_path).name
                new_logs = [l for l in logs if l.get("file_path") != rel_path and l.get("filename") != filename]
                if len(new_logs) != len(logs):
                    logs_path.write_text(json.dumps(new_logs, indent=2, ensure_ascii=False), encoding="utf-8")
                    deleted = True
        except Exception as exc:
            logger.debug("Best-effort operation failed", exc_info=exc)

    return deleted


def inspect_file_content(file_path: Path, limit: int = 50) -> dict:
    if not file_path.exists() or not file_path.is_file():
        raise ValueError(f"Tệp '{file_path.name}' không tồn tại trong landing zone")

    ext = file_path.suffix.lower()
    stat = file_path.stat()

    columns: list[dict[str, str]] = []
    sample_rows: list[dict] = []

    if ext == ".parquet":
        try:
            import pyarrow.parquet as pq

            table = pq.read_table(file_path)
            for col in table.column_names:
                field = table.schema.field(col)
                columns.append({"name": col, "type": str(field.type)})
            sliced = table.slice(0, limit)
            sample_rows = sliced.to_pylist()
        except Exception as e:
            raise ValueError(f"Không thể đọc file parquet '{file_path.name}': {e}") from None
    elif ext in [".jsonl", ".ndjson", ".json"]:
        import json

        with file_path.open("r", encoding="utf-8", errors="replace") as f:
            content = f.read().strip()
            if content.startswith("[") and content.endswith("]"):
                try:
                    parsed = json.loads(content)
                    if isinstance(parsed, list):
                        sample_rows = [r for r in parsed if isinstance(r, dict)][:limit]
                except Exception as exc:
                    logger.debug("Best-effort operation failed", exc_info=exc)
            elif content.startswith("{") and content.endswith("}") and "\n" not in content:
                try:
                    parsed = json.loads(content)
                    if isinstance(parsed, dict):
                        sample_rows = [parsed]
                except Exception as exc:
                    logger.debug("Best-effort operation failed", exc_info=exc)
            else:
                for line in content.splitlines():
                    line = line.strip()
                    if not line:
                        continue
                    try:
                        row = json.loads(line)
                        if isinstance(row, dict):
                            sample_rows.append(row)
                    except Exception as exc:
                        logger.debug("Best-effort operation failed", exc_info=exc)
                    if len(sample_rows) >= limit:
                        break
        if sample_rows:
            for k in sample_rows[0].keys():
                val = sample_rows[0][k]
                dtype = (
                    "number" if isinstance(val, (int, float)) else ("boolean" if isinstance(val, bool) else "string")
                )
                columns.append({"name": k, "type": dtype})
    else:  # CSV default
        try:
            import pyarrow.csv as pv

            table = pv.read_csv(file_path)
            for col in table.column_names:
                field = table.schema.field(col)
                columns.append({"name": col, "type": str(field.type)})
            sliced = table.slice(0, limit)
            sample_rows = sliced.to_pylist()
        except Exception:
            import csv

            with file_path.open("r", encoding="utf-8", errors="replace") as f:
                reader = csv.DictReader(f)
                if reader.fieldnames:
                    for col in reader.fieldnames:
                        columns.extend(({"name": col, "type": "string"},))
                for row in reader:
                    sample_rows.append(row)
                    if len(sample_rows) >= limit:
                        break

    def _sanitize_sample_rows(rows_in: list[dict]) -> list[dict]:
        import datetime
        import decimal

        cleaned = []
        for r in rows_in:
            item: dict[str, Any] = {}
            for k, v in r.items():
                if isinstance(v, (datetime.date, datetime.datetime)):
                    item[k] = v.isoformat()
                elif isinstance(v, decimal.Decimal):
                    item[k] = float(v)
                elif isinstance(v, (dict, list)):
                    item[k] = json.dumps(v, ensure_ascii=False)
                else:
                    item[k] = v
            cleaned.append(item)
        return cleaned

    sanitized_rows = _sanitize_sample_rows(sample_rows)

    return {
        "filename": file_path.name,
        "format": _detect_format(file_path.name),
        "size_bytes": stat.st_size,
        "size_formatted": _format_size(stat.st_size),
        "columns": columns,
        "sample_rows": sanitized_rows,
        "total_preview_rows": len(sanitized_rows),
    }


def _get_logs_file() -> Path:
    landing_dir = get_landing_dir()
    return landing_dir / ".import_logs.json"


def list_file_import_logs() -> list[dict]:
    """Trả về toàn bộ audit records theo thứ tự mới nhất trước.
    Append-only: mỗi lần import là một record riêng — không dedup.
    Record chỉ được tạo khi user nhấn Import Directly to RAW.
    """
    logs_path = _get_logs_file()
    if not logs_path.exists():
        return []

    try:
        import json

        data = json.loads(logs_path.read_text(encoding="utf-8"))
        if isinstance(data, list):
            now_ts = datetime.datetime.now(datetime.UTC)
            result = []
            changed = False
            for item in data:
                if not item.get("id"):
                    continue
                # Tự động giải trạng thái kẹt 'running' cũ nếu đã qua quá 3 phút
                if item.get("status") == "running":
                    t_str = item.get("last_run_at") or item.get("uploaded_at")
                    if t_str:
                        try:
                            t_dt = datetime.datetime.fromisoformat(t_str)
                            if (now_ts - t_dt).total_seconds() > 180:
                                item["status"] = "success"
                                changed = True
                        except Exception:
                            item["status"] = "success"
                            changed = True
                result.append(item)
            # Sắp xếp theo thời điểm mới nhất (imported_at ưu tiên, fallback uploaded_at)
            result.sort(
                key=lambda x: x.get("imported_at") or x.get("last_run_at") or x.get("uploaded_at") or "",
                reverse=True,
            )
            if changed:
                logs_path.write_text(json.dumps(result, indent=2, ensure_ascii=False), encoding="utf-8")
            return result
    except Exception as exc:
        logger.debug("Best-effort operation failed", exc_info=exc)
    return []


def record_file_import_log(log_data: dict) -> dict:
    """Ghi audit record vào logs.

    Có 2 chế độ:
    - ``import_triggered=True``: Luôn INSERT record mới (append-only).
      Dùng khi user nhấn "Import Directly to RAW" — mỗi lần import là 1 audit entry.
    - ``import_triggered`` không set / False: Upsert theo file_path.
      Dùng cho upload file (pending record) — tránh tạo rác pending entries.
    """
    import json

    logs = list_file_import_logs()
    now_iso = datetime.datetime.now(datetime.UTC).isoformat()
    import_triggered = bool(log_data.get("import_triggered", False))

    log_entry = {
        "id": f"import_{int(datetime.datetime.now(datetime.UTC).timestamp() * 1000)}"
        if import_triggered
        else (log_data.get("id") or f"upload_{int(datetime.datetime.now(datetime.UTC).timestamp() * 1000)}"),
        "filename": log_data.get("filename"),
        "file_path": log_data.get("file_path") or log_data.get("filename"),
        "format": log_data.get("format") or _detect_format(log_data.get("filename", "")),
        "size_bytes": log_data.get("size_bytes", 0),
        "size_formatted": _format_size(log_data.get("size_bytes", 0)) if log_data.get("size_bytes") else "0 B",
        "uploaded_at": log_data.get("uploaded_at") or now_iso,
        # imported_at chỉ có giá trị với import records
        "imported_at": now_iso if import_triggered else log_data.get("imported_at"),
        "source_name": log_data.get("source_name"),
        "dest_table": log_data.get("dest_table"),
        "write_disposition": log_data.get("write_disposition", "merge"),
        "primary_key": log_data.get("primary_key"),
        "columns_map": log_data.get("columns_map"),
        "entity_code": log_data.get("entity_code"),
        "entity_column": log_data.get("entity_column"),
        "status": log_data.get("status", "pending"),
        "rows_loaded": log_data.get("rows_loaded"),
        "last_run_at": log_data.get("last_run_at"),
        "record_type": "import" if import_triggered else "upload",
    }

    if import_triggered:
        # Append-only: luôn INSERT mới — không tìm record cũ để upsert
        logs.insert(0, log_entry)
        saved_entry = log_entry
    else:
        # Upload / update: upsert theo file_path hoặc filename (pending records)
        existing_idx = next(
            (
                i
                for i, item in enumerate(logs)
                if (item.get("id") == log_entry["id"])
                or (
                    item.get("record_type") in ("upload", None)
                    and (
                        item.get("file_path") == log_entry["file_path"] or item.get("filename") == log_entry["filename"]
                    )
                )
            ),
            -1,
        )
        if existing_idx >= 0:
            prev_id = logs[existing_idx].get("id")
            logs[existing_idx].update({k: v for k, v in log_entry.items() if v is not None})
            if prev_id:
                logs[existing_idx]["id"] = prev_id
            saved_entry = logs[existing_idx]
        else:
            logs.insert(0, log_entry)
            saved_entry = log_entry

    logs_path = _get_logs_file()
    logs_path.write_text(json.dumps(logs, indent=2, ensure_ascii=False), encoding="utf-8")
    try:
        logs_path.chmod(0o666)
    except OSError:
        pass
    return saved_entry
