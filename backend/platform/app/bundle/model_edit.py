"""Workspace bundle editing cho dbt Model CRUD (soi gương dag_edit.py).

Model doc = {layer, materialized?, sql, tags[], tests{}} — transform chọn vào DAG
qua dbt_selector/tags (KHÔNG gắn tay model vào DAG). Validator (validate_workspace)
lo mọi rule semantic ở Plan stage (layer hợp lệ, duplicate name...).
"""

from __future__ import annotations

import logging
from typing import Any

import yaml

from app.bundle.workspace_edit import SAFE_NAME_RE
from app.bundle.yaml_util import safe_dump_yaml

_ALLOWED_SPEC_KEYS = {
    "layer",
    "materialized",
    "unique_key",
    "incremental_strategy",
    "on_schema_change",
    "sql",
    "tags",
    "tests",
    "columns",
    "indexes",
    "rls",
}
_VALID_LAYERS = {"staging", "dwh", "mart"}
logger = logging.getLogger(__name__)


def _coerce_layer(layer: str | None) -> str | None:
    if layer in ("dimensions", "facts", "intermediate"):
        return "dwh"
    if layer == "marts":
        return "mart"
    return layer


def _sanitize_model_spec(spec: dict[str, Any]) -> dict[str, Any]:
    unknown = set(spec) - _ALLOWED_SPEC_KEYS
    if unknown:
        raise ValueError(f"spec chứa key không hỗ trợ: {sorted(unknown)}")
    out = {k: v for k, v in spec.items() if v is not None}
    raw_layer = out.get("layer")
    coerced = _coerce_layer(raw_layer)
    if coerced not in _VALID_LAYERS:
        raise ValueError(f"layer '{raw_layer}' không hợp lệ — chọn một trong {sorted(_VALID_LAYERS)}")
    out["layer"] = coerced
    if not str(out.get("sql", "")).strip():
        raise ValueError("sql không được rỗng")
    tags = out.get("tags")
    if tags is not None:
        if not isinstance(tags, list) or not all(isinstance(t, str) for t in tags):
            raise ValueError("tags phải là danh sách chuỗi")
    indexes = out.get("indexes")
    if indexes is not None:
        if not isinstance(indexes, list):
            raise ValueError("indexes phải là danh sách")
    return out


def _find_model_by_name(entries: dict[str, bytes], model_name: str):
    for rel_path, content in list(entries.items()):
        if not rel_path.endswith((".yaml", ".yml")):
            continue
        try:
            doc = yaml.safe_load(content.decode("utf-8"))
        except Exception as exc:
            logger.debug("Ignoring malformed model YAML entry %s", rel_path, exc_info=exc)
            doc = None
        if (
            isinstance(doc, dict)
            and doc.get("kind") == "dbt_model"
            and doc.get("metadata", {}).get("name") == model_name
        ):
            return rel_path, doc
    return None


def upsert_model_in_bundle(
    entries: dict[str, bytes],
    model_name: str,
    spec: dict[str, Any],
) -> dict[str, bytes]:
    """Thêm/cập nhật một dbt model doc; giữ path cũ nếu doc đã tồn tại (theo metadata.name)."""
    if not SAFE_NAME_RE.match(model_name):
        raise ValueError(f"Tên model '{model_name}' không hợp lệ (chỉ a-z, 0-9, _)")
    clean_spec = _sanitize_model_spec(spec)

    updated_entries = {k.replace("\\", "/"): v for k, v in entries.items()}
    existing = _find_model_by_name(updated_entries, model_name)
    target_path = existing[0] if existing else f"models/{clean_spec['layer']}/{model_name}.yaml"

    # Xoá các path cũ nếu khác target_path
    if existing and existing[0] != target_path:
        updated_entries.pop(existing[0], None)

    doc = {
        "kind": "dbt_model",
        "version": 1,
        "metadata": {"name": model_name},
        "spec": clean_spec,
    }
    updated_entries[target_path] = safe_dump_yaml(doc, sort_keys=False).encode("utf-8")
    return updated_entries


def delete_model_from_bundle(entries: dict[str, bytes], model_name: str) -> dict[str, bytes]:
    """Gỡ một dbt model doc khỏi bundle. Model khác đang ref() tới nó sẽ fail lúc
    dbt compile — validator không parse SQL, người xóa tự chịu trách nhiệm (plan diff
    hiển thị rõ để review)."""
    if not SAFE_NAME_RE.match(model_name):
        raise ValueError(f"Tên model '{model_name}' không hợp lệ")
    updated_entries = {k.replace("\\", "/"): v for k, v in entries.items()}
    existing = _find_model_by_name(updated_entries, model_name)
    if existing is None:
        raise ValueError(f"Model '{model_name}' không tồn tại trong workspace")
    del updated_entries[existing[0]]
    return updated_entries
