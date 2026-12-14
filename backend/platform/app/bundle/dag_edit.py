"""Workspace bundle editing cho Dynamic Pipeline DAG CRUD (soi gương workspace_edit.py).

Một DAG doc là ingestion job (dlt_sources + no_dbt) hoặc refresh job
(refresh_targets). Compiler tự resolve upstream của refresh target; không cần tag.
"""

from __future__ import annotations

from typing import Any

from app.bundle.validator import NAME_RE
from app.bundle.workspace_edit import _iter_dag_entries
from app.bundle.yaml_util import safe_dump_yaml

# Chỉ nhận các key spec đã biết — chặn client nhét key lạ (kể cả key nhạy cảm)
# vào bundle qua API; bundle upload tay ở Workspace vẫn tự do như trước.
_ALLOWED_SPEC_KEYS = {
    "dag_id",
    "schedule",
    "start_date",
    "catchup",
    "dlt_sources",
    "refresh_targets",
    "dbt_selector",
    "no_dbt",
    "notify_command",
    "notify",
    "dagrun_timeout_hours",
    "retries",
    "retry_delay_minutes",
    "max_active_runs",
    "sla_seconds",
    "description",
}


def _sanitize_dag_spec(spec: dict[str, Any]) -> dict[str, Any]:
    cleaned = dict(spec)
    # Strip metadata keys if accidentally nested in spec
    cleaned.pop("name", None)
    cleaned.pop("kind", None)
    cleaned.pop("apiVersion", None)
    cleaned.pop("metadata", None)

    unknown = set(cleaned) - _ALLOWED_SPEC_KEYS
    if unknown:
        raise ValueError(f"spec chứa key không hỗ trợ: {sorted(unknown)}")
    out = {k: v for k, v in cleaned.items() if v is not None}
    if not isinstance(out.get("dlt_sources", []), list):
        raise ValueError("dlt_sources phải là danh sách tên source")
    if not isinstance(out.get("refresh_targets", []), list):
        raise ValueError("refresh_targets phải là danh sách tên dbt model")
    return out


def _find_dag_by_name(entries: dict[str, bytes], dag_name: str):
    for rel_path, dag_doc, dag_spec in _iter_dag_entries(entries):
        meta = dag_doc.get("metadata", {}) if isinstance(dag_doc, dict) else {}
        if meta.get("name") == dag_name:
            return rel_path, dag_doc, dag_spec
    return None


def upsert_dag_in_bundle(
    entries: dict[str, bytes],
    dag_name: str,
    spec: dict[str, Any],
) -> dict[str, bytes]:
    """Thêm/cập nhật một DAG doc; giữ nguyên path cũ nếu doc đã tồn tại (theo metadata.name)."""
    if not NAME_RE.match(dag_name):
        raise ValueError(f"Tên DAG '{dag_name}' không hợp lệ (chỉ a-z, 0-9, _ bắt đầu bằng chữ cái hoặc _)")
    clean_spec = _sanitize_dag_spec(spec)

    # Chuẩn hoá toàn bộ keys sang forward slash để tương thích đa nền tảng
    updated_entries = {k.replace("\uf05c", "/").replace("\\", "/"): v for k, v in entries.items()}

    # Tìm tất cả file cũ của DAG này (tránh sót file cũ do khác extension hoặc khác dir)
    old_paths = [
        p
        for p, doc, _ in _iter_dag_entries(updated_entries)
        if isinstance(doc, dict) and doc.get("metadata", {}).get("name") == dag_name
    ]

    has_pipelines = any(k.startswith("pipelines/") for k in updated_entries)
    default_dir = "pipelines" if has_pipelines else "dags"
    target_path = old_paths[0] if old_paths else f"{default_dir}/{dag_name}.yaml"

    # Xóa sạch các path cũ để tránh duplicate resource
    for p in old_paths:
        updated_entries.pop(p, None)

    dag_doc = {
        "kind": "dag",
        "version": 1,
        "metadata": {"name": dag_name},
        "spec": clean_spec,
    }
    updated_entries[target_path] = safe_dump_yaml(dag_doc, sort_keys=False).encode("utf-8")
    return updated_entries


def delete_dag_from_bundle(entries: dict[str, bytes], dag_name: str) -> dict[str, bytes]:
    """Gỡ một DAG doc khỏi bundle — sources/models giữ nguyên (chúng chỉ 'mồ côi'
    cho tới khi được gắn vào DAG khác)."""
    if not NAME_RE.match(dag_name):
        raise ValueError(f"Tên DAG '{dag_name}' không hợp lệ")
    updated_entries = {k.replace("\uf05c", "/").replace("\\", "/"): v for k, v in entries.items()}
    paths_to_delete = [
        p
        for p, doc, _ in _iter_dag_entries(updated_entries)
        if isinstance(doc, dict) and doc.get("metadata", {}).get("name") == dag_name
    ]
    if not paths_to_delete:
        raise ValueError(f"DAG '{dag_name}' không tồn tại trong workspace")
    for p in paths_to_delete:
        updated_entries.pop(p, None)
    return updated_entries
