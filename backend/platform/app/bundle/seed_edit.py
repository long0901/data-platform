"""Workspace bundle editing cho dbt Seed CRUD.

Seed doc = {schema_name, csv_content, columns{}, tests{}}
"""

from __future__ import annotations

import logging
from typing import Any

import yaml

from app.bundle.workspace_edit import SAFE_NAME_RE
from app.bundle.yaml_util import safe_dump_yaml

_ALLOWED_SPEC_KEYS = {
    "schema_name",
    "csv_content",
    "csv_file",
    "columns",
    "tests",
}
logger = logging.getLogger(__name__)


def _sanitize_seed_spec(spec: dict[str, Any]) -> dict[str, Any]:
    unknown = set(spec) - _ALLOWED_SPEC_KEYS
    if unknown:
        raise ValueError(f"spec chứa key không hỗ trợ: {sorted(unknown)}")
    out = {k: v for k, v in spec.items() if v is not None}
    schema_name = out.get("schema_name", "dwh")
    if schema_name not in ("dwh", "staging", "mart"):
        raise ValueError(f"schema_name '{schema_name}' không hợp lệ (chỉ dwh|staging|mart)")
    out["schema_name"] = schema_name
    if not str(out.get("csv_content", "")).strip() and not out.get("csv_file"):
        raise ValueError("csv_content hoặc csv_file không được rỗng")
    return out


def _find_seed_by_name(entries: dict[str, bytes], seed_name: str):
    for rel_path, content in list(entries.items()):
        if not rel_path.endswith((".yaml", ".yml")):
            continue
        try:
            doc = yaml.safe_load(content.decode("utf-8"))
        except Exception as exc:
            logger.debug("Ignoring malformed seed YAML entry %s", rel_path, exc_info=exc)
            doc = None
        if isinstance(doc, dict) and doc.get("kind") == "dbt_seed" and doc.get("metadata", {}).get("name") == seed_name:
            return rel_path, doc
    return None


def upsert_seed_in_bundle(
    entries: dict[str, bytes],
    seed_name: str,
    spec: dict[str, Any],
) -> dict[str, bytes]:
    """Thêm/cập nhật một dbt seed doc; giữ path cũ nếu doc đã tồn tại (theo metadata.name)."""
    if not SAFE_NAME_RE.match(seed_name):
        raise ValueError(f"Tên seed '{seed_name}' không hợp lệ (chỉ a-z, 0-9, _)")
    clean_spec = _sanitize_seed_spec(spec)

    updated_entries = {k.replace("\\", "/"): v for k, v in entries.items()}
    existing = _find_seed_by_name(updated_entries, seed_name)
    target_path = existing[0] if existing else f"seeds/{seed_name}.yaml"

    if existing and existing[0] != target_path:
        updated_entries.pop(existing[0], None)

    doc = {
        "kind": "dbt_seed",
        "version": 1,
        "metadata": {"name": seed_name},
        "spec": clean_spec,
    }
    updated_entries[target_path] = safe_dump_yaml(doc, sort_keys=False).encode("utf-8")
    return updated_entries


def delete_seed_from_bundle(entries: dict[str, bytes], seed_name: str) -> dict[str, bytes]:
    """Gỡ một dbt seed doc khỏi bundle."""
    if not SAFE_NAME_RE.match(seed_name):
        raise ValueError(f"Tên seed '{seed_name}' không hợp lệ")
    updated_entries = {k.replace("\\", "/"): v for k, v in entries.items()}
    existing = _find_seed_by_name(updated_entries, seed_name)
    if existing is None:
        raise ValueError(f"Seed '{seed_name}' không tồn tại trong workspace")
    del updated_entries[existing[0]]
    return updated_entries
