"""Unit tests for dbt manifest lineage extraction (Task 3)."""
from app.compiler.dbt_manifest_lineage import (extract_dbt_lineage,
                                                find_downstream_models_from_lineage)


def test_extract_dbt_lineage_models_and_sources():
    manifest = {
        "nodes": {
            "model.archetype.stg_app_events": {
                "name": "stg_app_events",
                "resource_type": "model",
                "original_file_path": "models/staging/stg_app_events.sql",
                "depends_on": {
                    "nodes": ["source.archetype.raw.app_events_mysql"]
                },
            },
            "model.archetype.test": {
                "name": "test",
                "resource_type": "model",
                "original_file_path": "models/intermediate/test.sql",
                "depends_on": {
                    "nodes": ["source.archetype.raw.app_events_mysql", "test.archetype.unique_test"]
                },
            },
            "test.archetype.unique_test": {
                "name": "unique_test",
                "resource_type": "test",
                "original_file_path": "tests/test.sql",
                "depends_on": {"nodes": []},
            },
        },
        "sources": {
            "source.archetype.raw.app_events_mysql": {
                "source_name": "raw",
                "name": "app_events_mysql",
                "resource_type": "source",
            }
        },
    }

    result = extract_dbt_lineage(manifest)
    assert result["origin"] == "manifest"
    node_ids = {n["id"]: n for n in result["nodes"]}
    assert "stg_app_events" in node_ids
    assert node_ids["stg_app_events"]["layer"] == "staging"
    assert node_ids["stg_app_events"]["resource_type"] == "model"
    assert node_ids["stg_app_events"]["missing"] is False

    assert "test" in node_ids
    assert node_ids["test"]["layer"] == "dwh"
    assert node_ids["test"]["resource_type"] == "model"
    assert node_ids["test"]["missing"] is False

    assert "raw.app_events_mysql" in node_ids
    assert node_ids["raw.app_events_mysql"]["layer"] == "raw"
    assert node_ids["raw.app_events_mysql"]["resource_type"] == "source"
    assert node_ids["raw.app_events_mysql"]["missing"] is False

    assert "unique_test" not in node_ids

    edges = [(e["source"], e["target"]) for e in result["edges"]]
    assert ("raw.app_events_mysql", "stg_app_events") in edges
    assert ("raw.app_events_mysql", "test") in edges
    assert not any("unique_test" in edge for edge in edges)


def test_extract_dbt_lineage_model_to_model():
    manifest = {
        "nodes": {
            "model.archetype.stg_orders": {
                "name": "stg_orders",
                "resource_type": "model",
                "original_file_path": "models/staging/stg_orders.sql",
                "depends_on": {"nodes": ["source.archetype.raw.orders"]},
            },
            "model.archetype.fct_orders": {
                "name": "fct_orders",
                "resource_type": "model",
                "original_file_path": "models/marts/fct_orders.sql",
                "depends_on": {"nodes": ["model.archetype.stg_orders"]},
            },
        },
        "sources": {
            "source.archetype.raw.orders": {
                "source_name": "raw",
                "name": "orders",
                "resource_type": "source",
            }
        },
    }

    result = extract_dbt_lineage(manifest)
    node_ids = {n["id"]: n for n in result["nodes"]}
    assert "fct_orders" in node_ids
    assert node_ids["fct_orders"]["layer"] == "mart"
    edges = [(e["source"], e["target"]) for e in result["edges"]]
    assert ("raw.orders", "stg_orders") in edges
    assert ("stg_orders", "fct_orders") in edges


def test_find_downstream_models_traversal():
    from app.compiler.dbt_manifest_lineage import find_downstream_models
    manifest = {
        "nodes": {
            "model.archetype.stg_orders": {
                "name": "stg_orders",
                "resource_type": "model",
                "original_file_path": "models/staging/stg_orders.sql",
                "depends_on": {"nodes": ["source.archetype.raw.orders"]},
            },
            "model.archetype.int_orders": {
                "name": "int_orders",
                "resource_type": "model",
                "original_file_path": "models/intermediate/int_orders.sql",
                "depends_on": {"nodes": ["model.archetype.stg_orders"]},
            },
            "model.archetype.mart_sales": {
                "name": "mart_sales",
                "resource_type": "model",
                "original_file_path": "models/marts/mart_sales.sql",
                "depends_on": {"nodes": ["model.archetype.int_orders"]},
            },
            "model.archetype.stg_customers": {
                "name": "stg_customers",
                "resource_type": "model",
                "original_file_path": "models/staging/stg_customers.sql",
                "depends_on": {"nodes": ["source.archetype.raw.customers"]},
            },
        },
        "sources": {
            "source.archetype.raw.orders": {"source_name": "raw", "name": "orders", "resource_type": "source"},
            "source.archetype.raw.customers": {"source_name": "raw", "name": "customers", "resource_type": "source"},
        },
    }

    downstream = find_downstream_models("orders", manifest)
    assert set(downstream) == {"stg_orders", "int_orders", "mart_sales"}
    assert "stg_customers" not in downstream


def test_find_downstream_models_from_lineage_graph():
    from app.compiler.dbt_manifest_lineage import find_downstream_models_from_lineage
    lineage = {
        "origin": "manifest",
        "nodes": [
            {"id": "raw.orders", "name": "orders", "type": "source"},
            {"id": "stg_orders", "name": "stg_orders", "type": "model"},
            {"id": "int_orders", "name": "int_orders", "type": "model"},
            {"id": "mart_sales", "name": "mart_sales", "type": "model"},
            {"id": "raw.customers", "name": "customers", "type": "source"},
            {"id": "stg_customers", "name": "stg_customers", "type": "model"},
        ],
        "edges": [
            {"source": "raw.orders", "target": "stg_orders"},
            {"source": "stg_orders", "target": "int_orders"},
            {"source": "int_orders", "target": "mart_sales"},
            {"source": "raw.customers", "target": "stg_customers"},
        ]
    }
    models = find_downstream_models_from_lineage("orders", lineage)
    assert set(models) == {"stg_orders", "int_orders", "mart_sales"}
    assert "stg_customers" not in models




def test_manifest_catches_dependency_that_regex_would_miss():
    """Quan hệ sinh ra trong Jinja loop — manifest thấy, parser regex ref()/source() thì không.

    Đây là lý do bỏ build_lineage() bằng regex khỏi api.py: model dưới đây không có chuỗi
    `{{ ref('stg_orders') }}` nào trong SQL để regex bắt được (nó nằm trong vòng for, tên
    model do biến sinh ra), nên regex trả về ĐỒ THỊ THIẾU CẠNH — dẫn tới skip_dbt=True và
    bỏ qua im lặng toàn bộ transform. dbt parse resolve Jinja thật nên manifest luôn đúng.

        {% for e in var('entities') %}
        select * from {{ ref('stg_orders_' ~ e) }}
        {% endfor %}
    """
    manifest = {
        "nodes": {
            "model.archetype.stg_orders_vn01": {
                "name": "stg_orders_vn01",
                "resource_type": "model",
                "original_file_path": "models/staging/stg_orders_vn01.sql",
                "depends_on": {"nodes": ["source.archetype.raw.orders"]},
            },
            "model.archetype.int_orders_all": {
                "name": "int_orders_all",
                "resource_type": "model",
                "original_file_path": "models/intermediate/int_orders_all.sql",
                # cạnh này chỉ tồn tại sau khi Jinja được resolve
                "depends_on": {"nodes": ["model.archetype.stg_orders_vn01"]},
            },
        },
        "sources": {
            "source.archetype.raw.orders": {
                "source_name": "raw",
                "name": "orders",
                "resource_type": "source",
            }
        },
    }

    downstream = find_downstream_models_from_lineage("orders", extract_dbt_lineage(manifest))
    # phải đi hết chuỗi raw.orders -> stg_orders_vn01 -> int_orders_all theo topological order
    assert downstream == ["stg_orders_vn01", "int_orders_all"]


def test_find_downstream_returns_empty_when_no_lineage():
    """Chưa Apply (lineage.json chưa có) -> rỗng, không raise."""
    assert find_downstream_models_from_lineage("orders", None) == []
    assert find_downstream_models_from_lineage("orders", {"nodes": [], "edges": []}) == []
