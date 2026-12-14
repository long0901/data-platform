"""BI Dashboard Compiler.

Biên dịch khai báo BiDashboardSpec thành định dạng artifact JSON chuẩn hoá
cho hệ thống BI (Metabase / Superset / Embedded BI).
Tự động giải quyết template macro {{ ref('...') }} sang quan hệ vật lý PostgreSQL (schema.table).
"""

from __future__ import annotations

import json
import re
from typing import Any

from app.bundle.schema import BiDashboardSpec
from app.bundle.validator import require_valid_name

_REF_PATTERN = re.compile(r"\{\{\s*ref\(['\"]([a-zA-Z0-9_]+)['\"]\)\s*\}\}")


def resolve_model_ref(query: str | None, model_layer_map: dict[str, str] | None = None) -> str | None:
    """Thay thế {{ ref('model_name') }} thành schema.model_name (mặc định mart.<model_name>)."""
    if not query:
        return query
    layer_map = model_layer_map or {}

    def _replace(match: re.Match) -> str:
        model_name = match.group(1)
        layer = layer_map.get(model_name, "mart")
        return f"{layer}.{model_name}"

    return _REF_PATTERN.sub(_replace, query)


def compile_bi_dashboard(spec: BiDashboardSpec, name: str, model_layer_map: dict[str, str] | None = None) -> str:
    """Biên dịch BiDashboardSpec thành JSON string chuẩn hoá cho build/bi/dashboards/<name>.json."""
    require_valid_name(name, f"bi_dashboard {name}")
    layer_map = model_layer_map or {}

    tabs_output = []
    for t_idx, tab in enumerate(spec.tabs):
        tab_id = tab.id or tab.name or f"tab_{t_idx}"
        cards_output = []
        for _c_idx, card in enumerate(tab.cards):
            query = card.query
            if query:
                resolved_query = resolve_model_ref(query, layer_map)
            elif card.model_ref:
                target_layer = layer_map.get(card.model_ref, "mart")
                resolved_query = f"SELECT * FROM {target_layer}.{card.model_ref}"  # noqa: S608 - both identifiers are validated model metadata
            else:
                resolved_query = None

            col = card.col if card.col is not None else card.grid.get("col")
            row = card.row if card.row is not None else card.grid.get("row")
            size_x = card.size_x if card.size_x is not None else card.grid.get("size_x")
            size_y = card.size_y if card.size_y is not None else card.grid.get("size_y")
            viz_settings = card.visualization_settings or card.viz_settings
            param_mappings = [m.model_dump() if hasattr(m, "model_dump") else m for m in card.parameter_mappings]

            cards_output.append(
                {
                    "name": card.name,
                    "display": card.display,
                    "description": card.description,
                    "model_ref": card.model_ref,
                    "query": resolved_query,
                    "col": col,
                    "row": row,
                    "size_x": size_x,
                    "size_y": size_y,
                    "series": card.series,
                    "parameter_mappings": param_mappings,
                    "visualization_settings": viz_settings,
                }
            )

        tabs_output.append(
            {
                "id": tab_id,
                "name": tab.name or tab_id,
                "title": tab.title or tab.name or tab_id,
                "cards": cards_output,
            }
        )

    curated_output = []
    for cm in spec.curated_models:
        target_layer = layer_map.get(cm.ref or "", "mart")
        curated_output.append(
            {
                "name": cm.name,
                "ref": cm.ref,
                "target_relation": f"{target_layer}.{cm.ref}",
                "description": cm.description,
                "pinned": cm.pinned,
                "position": cm.position,
            }
        )

    filters_output = [f.model_dump() for f in spec.filters]

    payload = {
        "slug": name,
        "name": spec.title or name,
        "title": spec.title or name,
        "description": spec.description,
        "engine": spec.engine,
        "collection": spec.collection,
        "curated_models": curated_output,
        "tabs": tabs_output,
        "filters": filters_output,
    }
    return json.dumps(payload, indent=2, ensure_ascii=False)


def compile_metabase_collection(spec: Any, name: str, title: str | None = None) -> str:
    """Biên dịch MetabaseCollectionSpec thành JSON string chuẩn hoá."""
    require_valid_name(name, f"metabase_collection {name}")
    resolved_title = title or getattr(spec, "title", None) or name
    description = getattr(spec, "description", None)
    color = getattr(spec, "color", "#509EE3")
    pinned = getattr(spec, "pinned", True)

    payload = {
        "slug": name,
        "name": name,
        "title": resolved_title,
        "description": description,
        "color": color,
        "pinned": pinned,
    }
    return json.dumps(payload, indent=2, ensure_ascii=False)


def compile_metabase_model(
    spec: Any, name: str, title: str | None = None, model_layer_map: dict[str, str] | None = None
) -> str:
    """Biên dịch MetabaseModelSpec thành JSON string chuẩn hoá."""
    require_valid_name(name, f"metabase_model {name}")
    layer_map = model_layer_map or {}
    resolved_title = title or getattr(spec, "title", None) or name
    ref = getattr(spec, "ref", None)
    query = getattr(spec, "query", None)
    description = getattr(spec, "description", None)
    pinned = getattr(spec, "pinned", True)
    position = getattr(spec, "position", None)

    target_relation = None
    if ref:
        target_layer = layer_map.get(ref, "mart")
        target_relation = f"{target_layer}.{ref}"

    resolved_query = resolve_model_ref(query, layer_map) if query else None

    payload = {
        "slug": name,
        "name": name,
        "title": resolved_title,
        "ref": ref,
        "target_relation": target_relation,
        "query": resolved_query,
        "description": description,
        "pinned": pinned,
        "position": position,
    }
    return json.dumps(payload, indent=2, ensure_ascii=False)


def compile_metabase_question(
    spec: Any, name: str, title: str | None = None, model_layer_map: dict[str, str] | None = None
) -> str:
    """Biên dịch MetabaseQuestionSpec thành JSON string chuẩn hoá."""
    require_valid_name(name, f"metabase_question {name}")
    layer_map = model_layer_map or {}
    resolved_title = title or getattr(spec, "title", None) or name
    display = getattr(spec, "display", "table")
    model_ref = getattr(spec, "model_ref", None)
    query = getattr(spec, "query", None)
    description = getattr(spec, "description", None)
    viz_settings = getattr(spec, "visualization_settings", None) or getattr(spec, "viz_settings", None) or {}

    resolved_query = resolve_model_ref(query, layer_map) if query else None

    payload = {
        "slug": name,
        "name": name,
        "title": resolved_title,
        "display": display,
        "model_ref": model_ref,
        "query": resolved_query,
        "description": description,
        "visualization_settings": viz_settings,
    }
    return json.dumps(payload, indent=2, ensure_ascii=False)


def compile_metabase_dashboard(
    spec: Any, name: str, title: str | None = None, model_layer_map: dict[str, str] | None = None
) -> str:
    """Biên dịch MetabaseDashboardSpec thành JSON string chuẩn hoá."""
    require_valid_name(name, f"metabase_dashboard {name}")
    layer_map = model_layer_map or {}
    resolved_title = title or getattr(spec, "title", None) or name
    description = getattr(spec, "description", None)
    engine = getattr(spec, "engine", "metabase")
    collection = getattr(spec, "collection", None)
    pinned = getattr(spec, "pinned", True)
    collection_position = getattr(spec, "collection_position", 1)

    tabs_output = []
    for t_idx, tab in enumerate(getattr(spec, "tabs", [])):
        tab_id = getattr(tab, "id", None) or getattr(tab, "name", None) or f"tab_{t_idx}"
        cards_output = []
        for _c_idx, card in enumerate(getattr(tab, "cards", [])):
            question_ref = getattr(card, "question_ref", None) or getattr(card, "card_ref", None)
            col = getattr(card, "col", None)
            row = getattr(card, "row", None)
            size_x = getattr(card, "size_x", None)
            size_y = getattr(card, "size_y", None)
            grid = getattr(card, "grid", {}) or {}
            if col is None:
                col = grid.get("col")
            if row is None:
                row = grid.get("row")
            if size_x is None:
                size_x = grid.get("size_x")
            if size_y is None:
                size_y = grid.get("size_y")

            raw_query = getattr(card, "query", None)
            resolved_query = resolve_model_ref(raw_query, layer_map) if raw_query else None
            viz_settings = getattr(card, "visualization_settings", None) or getattr(card, "viz_settings", None) or {}

            cards_output.append(
                {
                    "question_ref": question_ref,
                    "name": getattr(card, "name", None) or question_ref,
                    "display": getattr(card, "display", None),
                    "query": resolved_query,
                    "col": col,
                    "row": row,
                    "size_x": size_x,
                    "size_y": size_y,
                    "visualization_settings": viz_settings,
                }
            )

        tabs_output.append(
            {
                "id": tab_id,
                "name": getattr(tab, "name", tab_id),
                "title": getattr(tab, "title", None) or getattr(tab, "name", tab_id),
                "cards": cards_output,
            }
        )

    filters_output = [f.model_dump() if hasattr(f, "model_dump") else f for f in getattr(spec, "filters", [])]

    payload = {
        "slug": name,
        "name": name,
        "title": resolved_title,
        "description": description,
        "engine": engine,
        "collection": collection,
        "pinned": pinned,
        "collection_position": collection_position,
        "tabs": tabs_output,
        "filters": filters_output,
    }
    return json.dumps(payload, indent=2, ensure_ascii=False)
