"""Diff engine (Plan) — so hash canonical giữa bundle zip và workspace hiện tại."""

from __future__ import annotations

import hashlib
import json
from typing import Any

from .schema import ResourceDoc, WorkspaceDoc


def canonical_hash(doc: ResourceDoc) -> str:
    """Hash nội dung khai báo — KHÔNG gồm path (đổi chỗ file không phải thay đổi)."""
    raw = {"kind": doc.kind, "version": doc.version, "metadata": doc.metadata.model_dump(), "spec": doc.spec}
    canonical = json.dumps(raw, sort_keys=True, ensure_ascii=False)
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def plan_diff(zip_docs: list[ResourceDoc], cur_docs: list[ResourceDoc]) -> dict[str, Any]:
    zip_map = {f"{d.kind}:{d.metadata.name}": canonical_hash(d) for d in zip_docs}
    cur_map = {f"{d.kind}:{d.metadata.name}": canonical_hash(d) for d in cur_docs}
    details = []
    for key in sorted(set(zip_map) | set(cur_map)):
        hz, hc = zip_map.get(key), cur_map.get(key)
        kind, name = key.split(":", 1)
        if hz and not hc:
            action, reason = "INSERT", "New resource in bundle"
        elif hz and hc and hz != hc:
            action, reason = "UPDATE", "Modified specification"
        elif hz and hc:
            action, reason = "NO-CHANGE", "Identical specification"
        else:
            action, reason = "ORPHAN", "In workspace but not in bundle (declarative_sync would delete)"
        details.append({"kind": kind, "name": name, "action": action, "reason": reason})
    summary = {
        "insert": sum(1 for d in details if d["action"] == "INSERT"),
        "update": sum(1 for d in details if d["action"] == "UPDATE"),
        "unchanged": sum(1 for d in details if d["action"] == "NO-CHANGE"),
        "orphan": sum(1 for d in details if d["action"] == "ORPHAN"),
    }
    return {"summary": summary, "details": details}


def _runtime_files(entries: dict[str, bytes]) -> dict[str, str]:
    """Các file bundle không phải ResourceDoc nhưng có thể đổi runtime.

    Chỉ include input có contract rõ ràng: singular dbt tests và custom Python được
    một dlt_source khai báo. File khác (README, note, export phụ trợ) không làm Plan
    nhiễu và cũng không được coi là executable ngầm.
    """
    files = {path: "dbt_test" for path in entries if path.startswith("tests/") and path.endswith(".sql")}
    workspace = WorkspaceDoc.load_from_entries(entries)
    for resource in workspace.resources:
        if resource.kind != "dlt_source" or not isinstance(resource.spec, dict):
            continue
        if resource.spec.get("source_type") != "python":
            continue
        code_file = resource.spec.get("code_file")
        if isinstance(code_file, str) and code_file in entries:
            files[code_file] = "python_source"
    return files


def runtime_file_diff(next_entries: dict[str, bytes], current_entries: dict[str, bytes]) -> list[dict[str, str]]:
    """Diff deterministic cho file runtime ngoài ResourceDoc.

    Resource diff vẫn là semantic diff chính. File diff bổ sung bằng chứng review cho
    input runtime vốn không có YAML ResourceDoc tương ứng.
    """
    next_files = _runtime_files(next_entries)
    current_files = _runtime_files(current_entries)
    changes: list[dict[str, str]] = []
    for path in sorted(set(next_files) | set(current_files)):
        nxt = next_entries.get(path)
        cur = current_entries.get(path)
        if nxt is None:
            action = "DELETE"
            kind = current_files[path]
        elif cur is None:
            action = "ADD"
            kind = next_files[path]
        elif hashlib.sha256(nxt).digest() != hashlib.sha256(cur).digest():
            action = "MODIFY"
            kind = next_files.get(path, current_files[path])
        else:
            continue
        changes.append({"path": path, "action": action, "kind": kind})
    return changes
