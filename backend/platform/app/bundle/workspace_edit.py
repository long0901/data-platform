"""Workspace bundle editing utilities for Dynamic Source CRUD.

Allows programmatic upsert and deletion of source definitions.
"""

from __future__ import annotations

import logging
import re
from collections.abc import Generator
from typing import Any

import yaml

from app.services import store
from app.bundle.yaml_util import safe_dump_yaml

SAFE_NAME_RE = re.compile(r"^[a-z0-9_]+$")
logger = logging.getLogger(__name__)


def get_current_bundle_entries() -> dict[str, bytes]:
    """Read all file entries from the currently active bundle."""
    bundle_dir = store.current_link() / "bundle"
    if not bundle_dir.exists():
        return {}
    return {
        str(p.relative_to(bundle_dir)).replace("\uf05c", "/").replace("\\", "/"): p.read_bytes()
        for p in bundle_dir.rglob("*")
        if p.is_file()
    }


def _iter_dag_entries(
    entries: dict[str, bytes],
) -> Generator[tuple[str, dict[str, Any], dict[str, Any]], None, None]:
    """Iterate through all DAG documents in bundle (root dag.yaml or pipelines/*/dag.yaml or dags/*.yaml).

    Yields:
        (rel_path, dag_doc, spec)
    """
    for rel_path, content_bytes in list(entries.items()):
        norm_path = rel_path.replace("\uf05c", "/").replace("\\", "/")
        if not (
            norm_path in ("dag.yaml", "dag.yml")
            or norm_path.endswith("/dag.yaml")
            or norm_path.endswith("/dag.yml")
            or norm_path.startswith("dags/")
            or norm_path.startswith("pipelines/")
        ):
            continue
        try:
            dag_doc = yaml.safe_load(content_bytes.decode("utf-8"))
        except Exception as exc:
            logger.debug("Ignoring malformed DAG YAML entry %s", rel_path, exc_info=exc)
            dag_doc = None

        if isinstance(dag_doc, dict):
            kind = dag_doc.get("kind")
            spec = dag_doc.get("spec", dag_doc) if kind == "dag" else dag_doc
            yield norm_path, dag_doc, spec


def upsert_source_to_bundle(
    entries: dict[str, bytes],
    source_name: str,
    spec: dict[str, Any],
) -> dict[str, bytes]:
    """Add or update a source YAML file in the bundle entries (standalone, no auto-sync)."""
    if not SAFE_NAME_RE.match(source_name):
        raise ValueError(f"Tên source '{source_name}' không hợp lệ (chỉ chấp nhận a-z, 0-9, _)")

    updated_entries = dict(entries)

    # Ensure system.yaml exists in bundle
    if not any(k in ("system.yaml", "system.yml") for k in updated_entries):
        system_doc = {
            "kind": "system",
            "version": 1,
            "metadata": {"name": "archetype_dw"},
            "spec": {},
        }
        updated_entries["system.yaml"] = safe_dump_yaml(system_doc, sort_keys=False).encode("utf-8")

    # 1. Clean up any existing file for this source to prevent duplicate files
    old_paths = [
        p
        for p in updated_entries
        if p == f"sources/{source_name}.yaml"
        or p == f"sources/{source_name}.yml"
        or p == f"ingestion/{source_name}.yaml"
        or p == f"ingestion/{source_name}.yml"
        or p.endswith(f"/sources/{source_name}.yaml")
        or p.endswith(f"/sources/{source_name}.yml")
        or p.endswith(f"/ingestion/{source_name}.yaml")
        or p.endswith(f"/ingestion/{source_name}.yml")
    ]
    has_ingestion = any(k.startswith("ingestion/") for k in updated_entries)
    default_dir = "ingestion" if has_ingestion else "sources"
    source_path = old_paths[0] if old_paths else f"{default_dir}/{source_name}.yaml"
    for p in old_paths:
        del updated_entries[p]

    # Write source YAML with K8s-style ResourceDoc format
    source_doc = {
        "kind": "dlt_source",
        "version": 1,
        "metadata": {
            "name": source_name,
        },
        "spec": spec,
    }
    yaml_content = safe_dump_yaml(source_doc, sort_keys=False)
    updated_entries[source_path] = yaml_content.encode("utf-8")

    return updated_entries


def delete_source_from_bundle(
    entries: dict[str, bytes],
    source_name: str,
) -> dict[str, bytes]:
    """Delete a source YAML file from bundle entries and remove it from DAG dlt_sources."""
    if not SAFE_NAME_RE.match(source_name):
        raise ValueError(f"Tên source '{source_name}' không hợp lệ")

    updated_entries = dict(entries)

    # 1. Remove source file (check both flat and nested patterns for sources/ and ingestion/)
    paths_to_delete = [
        p
        for p in updated_entries
        if p == f"sources/{source_name}.yaml"
        or p == f"sources/{source_name}.yml"
        or p == f"ingestion/{source_name}.yaml"
        or p == f"ingestion/{source_name}.yml"
        or p.endswith(f"/sources/{source_name}.yaml")
        or p.endswith(f"/sources/{source_name}.yml")
        or p.endswith(f"/ingestion/{source_name}.yaml")
        or p.endswith(f"/ingestion/{source_name}.yml")
    ]

    if not paths_to_delete:
        raise ValueError(f"Source '{source_name}' không tồn tại trong workspace")

    for p in paths_to_delete:
        del updated_entries[p]

    # 2. Remove from all DAGs
    for rel_path, dag_doc, dag_spec in _iter_dag_entries(updated_entries):
        if "dlt_sources" in dag_spec:
            dlt_sources = dag_spec.get("dlt_sources")
            if isinstance(dlt_sources, list) and source_name in dlt_sources:
                dag_spec["dlt_sources"] = [s for s in dlt_sources if s != source_name]
                updated_dag_yaml = safe_dump_yaml(dag_doc, sort_keys=False)
                updated_entries[rel_path] = updated_dag_yaml.encode("utf-8")

    return updated_entries
