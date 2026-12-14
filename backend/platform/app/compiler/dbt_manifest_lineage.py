"""Extract compact lineage JSON from dbt manifest.json."""

from __future__ import annotations

from typing import Any


def extract_dbt_lineage(manifest: dict[str, Any]) -> dict[str, Any]:
    nodes: list[dict[str, Any]] = []
    edges: list[dict[str, str]] = []
    seen_nodes: set[str] = set()
    seen_edges: set[tuple[str, str]] = set()

    # 1. Process sources
    for src in (manifest.get("sources") or {}).values():
        if src.get("resource_type") == "source":
            s_name = src.get("source_name")
            t_name = src.get("name")
            if s_name and t_name:
                sid = f"{s_name}.{t_name}"
                if sid not in seen_nodes:
                    seen_nodes.add(sid)
                    nodes.append(
                        {
                            "id": sid,
                            "layer": "raw",
                            "resource_type": "source",
                            "missing": False,
                        }
                    )

    # 2. Process models
    for m in (manifest.get("nodes") or {}).values():
        if m.get("resource_type") != "model":
            continue
        m_name = m.get("name")
        if not m_name:
            continue
        rel_path = m.get("original_file_path", "")
        parts = rel_path.replace("\\", "/").split("/")
        raw_layer = (
            parts[1] if len(parts) > 2 and parts[0] == "models" else (m.get("config", {}).get("schema") or "staging")
        )
        if raw_layer in ("dimensions", "facts", "intermediate"):
            layer = "dwh"
        elif raw_layer == "marts":
            layer = "mart"
        else:
            layer = raw_layer

        if m_name not in seen_nodes:
            seen_nodes.add(m_name)
            nodes.append(
                {
                    "id": m_name,
                    "layer": layer,
                    "resource_type": "model",
                    "missing": False,
                }
            )

        for parent in m.get("depends_on", {}).get("nodes", []):
            parent_parts = parent.split(".")
            if parent.startswith("source.") and len(parent_parts) >= 4:
                parent_id = f"{parent_parts[2]}.{parent_parts[3]}"
                if parent_id not in seen_nodes:
                    seen_nodes.add(parent_id)
                    nodes.append(
                        {
                            "id": parent_id,
                            "layer": "raw",
                            "resource_type": "source",
                            "missing": False,
                        }
                    )
                edge_key = (parent_id, m_name)
                if edge_key not in seen_edges:
                    seen_edges.add(edge_key)
                    edges.append({"source": parent_id, "target": m_name})
            elif parent.startswith("model.") and len(parent_parts) >= 3:
                parent_id = parent_parts[-1]
                edge_key = (parent_id, m_name)
                if edge_key not in seen_edges:
                    seen_edges.add(edge_key)
                    edges.append({"source": parent_id, "target": m_name})

    return {"origin": "manifest", "nodes": nodes, "edges": edges}


def find_downstream_models_from_lineage(dest_table: str, lineage: dict[str, Any] | None) -> list[str]:
    """Find all dbt models directly or indirectly downstream from raw.<dest_table> given extracted lineage dict."""
    if not lineage:
        return []
    target_source_id = f"raw.{dest_table}"

    # Build adjacency list: parent -> list of children
    children_map: dict[str, list[str]] = {}
    for edge in lineage.get("edges", []):
        src = edge.get("source")
        tgt = edge.get("target")
        if src and tgt:
            children_map.setdefault(src, []).append(tgt)

    # Traverse downstream using BFS
    visited: set[str] = set()
    queue = [target_source_id]
    downstream: list[str] = []

    while queue:
        curr = queue.pop(0)
        for child in children_map.get(curr, []):
            if child not in visited:
                visited.add(child)
                downstream.append(child)
                queue.append(child)

    return downstream


def find_downstream_models(dest_table: str, manifest: dict[str, Any] | None) -> list[str]:
    """Find all dbt models directly or indirectly downstream from raw.<dest_table>."""
    if not manifest:
        return []
    lineage = extract_dbt_lineage(manifest)
    return find_downstream_models_from_lineage(dest_table, lineage)
