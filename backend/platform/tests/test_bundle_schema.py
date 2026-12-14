import yaml
from app.bundle.schema import parse_doc, DocMetadata, ResourceDoc, WorkspaceDoc
from app.bundle.validator import validate_workspace


def _entries(prefix=""):
    return {
        f"{prefix}system.yaml": yaml.safe_dump({
            "kind": "system", "version": 1,
            "metadata": {"name": "ws"}, "spec": {}}).encode(),
        f"{prefix}pipelines/sales/sources/orders.yaml": yaml.safe_dump({
            "kind": "dlt_source", "version": 1,
            "metadata": {"name": "orders", "pipeline": "sales"},
            "spec": {"source_type": "mysql", "connection": "mysql_orders",
                     "table": "orders", "primary_key": "id",
                     "incremental_key": "updated_at",
                     "write_disposition": "merge"}}).encode(),
    }


def test_parse_source_doc():
    raw = yaml.safe_load(_entries()["pipelines/sales/sources/orders.yaml"])
    doc = parse_doc(raw)
    assert isinstance(doc, ResourceDoc)
    assert doc.kind == "dlt_source"
    assert doc.metadata.name == "orders"


def test_load_normalizes_root_folder():
    # người dùng zip cả folder (my_ws/system.yaml) — phổ biến nhất khi zip bằng tay
    ws = WorkspaceDoc.load_from_entries(_entries(prefix="my_ws/"))
    assert ws.system is not None
    assert len(ws.resources) == 1
    assert ws.resources[0].path == "pipelines/sales/sources/orders.yaml"


def test_validate_rejects_unknown_kind_and_missing_connection():
    ws = WorkspaceDoc.load_from_entries({
        "system.yaml": _entries()["system.yaml"],
        "x.yaml": yaml.safe_dump({"kind": "dlt_source", "version": 1,
            "metadata": {"name": "b", "pipeline": "p"},
            "spec": {"source_type": "mysql", "connection": "unknown_conn",
                     "table": "t"}}).encode(),
    })
    errors = validate_workspace(ws, known_connections={"mysql_orders"})
    assert any("unknown_conn" in e for e in errors)


def test_validate_duplicate_per_kind_only():
    # cùng name khác kind là hợp lệ (diff key = kind:name)
    e = _entries()
    e["pipelines/sales/dag.yaml"] = yaml.safe_dump({
        "kind": "dag", "version": 1,
        "metadata": {"name": "orders", "pipeline": "sales"},
        "spec": {"dlt_sources": ["orders"]}}).encode()
    ws = WorkspaceDoc.load_from_entries(e)
    errors = validate_workspace(ws, known_connections={"mysql_orders"})
    assert errors == []


def test_workspace_missing_system_yaml_is_error():
    ws = WorkspaceDoc.load_from_entries({
        "foo.yaml": _entries()["pipelines/sales/sources/orders.yaml"]})
    errors = validate_workspace(ws, known_connections={"mysql_orders"})
    assert any("system.yaml" in e for e in errors)


def test_validate_detects_snake_case_secret_keys():
    # Secret keys in snake_case (db_password, auth_token, etc.) must be detected
    ws = WorkspaceDoc.load_from_entries({
        "system.yaml": _entries()["system.yaml"],
        "source.yaml": yaml.safe_dump({
            "kind": "dlt_source", "version": 1,
            "metadata": {"name": "src", "pipeline": "p"},
            "spec": {"source_type": "mysql", "connection": "mysql_orders",
                     "table": "t", "db_password": "secret123"}}).encode(),
    })
    errors = validate_workspace(ws, known_connections={"mysql_orders"})
    assert any("db_password" in e for e in errors)

    # Test other snake_case patterns
    ws2 = WorkspaceDoc.load_from_entries({
        "system.yaml": _entries()["system.yaml"],
        "source.yaml": yaml.safe_dump({
            "kind": "dlt_source", "version": 1,
            "metadata": {"name": "src", "pipeline": "p"},
            "spec": {"source_type": "mysql", "connection": "mysql_orders",
                     "table": "t", "auth_token": "token123"}}).encode(),
    })
    errors2 = validate_workspace(ws2, known_connections={"mysql_orders"})
    assert any("auth_token" in e for e in errors2)


def test_system_yaml_requires_valid_kind():
    # system.yaml with wrong kind (e.g. copy-pasted from dlt_source) is error
    ws = WorkspaceDoc.load_from_entries({
        "system.yaml": yaml.safe_dump({
            "kind": "dlt_source", "version": 1,
            "metadata": {"name": "ws"},
            "spec": {}}).encode(),
    })
    errors = validate_workspace(ws, known_connections=set())
    assert any("kind" in e and "system" in e for e in errors)


def test_system_yaml_requires_version():
    # system.yaml missing version is error
    ws = WorkspaceDoc.load_from_entries({
        "system.yaml": yaml.safe_dump({
            "kind": "system",
            "metadata": {"name": "ws"},
            "spec": {}}).encode(),
    })
    errors = validate_workspace(ws, known_connections=set())
    assert any("version" in e for e in errors)


def test_system_yaml_requires_metadata():
    # system.yaml missing metadata is error
    ws = WorkspaceDoc.load_from_entries({
        "system.yaml": yaml.safe_dump({
            "kind": "system", "version": 1,
            "spec": {}}).encode(),
    })
    errors = validate_workspace(ws, known_connections=set())
    assert any("metadata" in e for e in errors)


def test_validate_rejects_replace_with_incremental_key():
    ws = WorkspaceDoc.load_from_entries({
        "system.yaml": _entries()["system.yaml"],
        "pipelines/sales/sources/bad_source.yaml": yaml.safe_dump({
            "kind": "dlt_source", "version": 1,
            "metadata": {"name": "bad_src", "pipeline": "sales"},
            "spec": {
                "source_type": "mysql",
                "connection": "mysql_orders",
                "table": "orders",
                "incremental_key": "updated_at",
                "write_disposition": "replace"
            }
        }).encode(),
    })
    errors = validate_workspace(ws, known_connections={"mysql_orders"})
    assert any("write_disposition=replace không thể kết hợp với incremental_key" in e for e in errors)


def test_load_resolves_sql_file_for_dbt_model():
    e = _entries()
    e["models/staging/stg_orders.yaml"] = yaml.safe_dump({
        "kind": "dbt_model", "version": 1,
        "metadata": {"name": "stg_orders", "pipeline": "sales"},
        "spec": {"layer": "staging", "sql_file": "models/staging/stg_orders.sql"}
    }).encode()
    e["models/staging/stg_orders.sql"] = b"select * from raw.orders"
    ws = WorkspaceDoc.load_from_entries(e)
    assert ws.parse_errors == []
    model_doc = next(r for r in ws.resources if r.metadata.name == "stg_orders")
    assert model_doc.spec["sql"] == "select * from raw.orders"
    assert model_doc.spec["sql_file"] == "models/staging/stg_orders.sql"


def test_load_reports_error_when_sql_file_missing():
    e = _entries()
    e["models/staging/stg_orders.yaml"] = yaml.safe_dump({
        "kind": "dbt_model", "version": 1,
        "metadata": {"name": "stg_orders", "pipeline": "sales"},
        "spec": {"layer": "staging", "sql_file": "models/staging/missing.sql"}
    }).encode()
    ws = WorkspaceDoc.load_from_entries(e)
    assert any("missing.sql" in err for err in ws.parse_errors)


def test_load_rejects_sql_file_path_traversal():
    e = _entries()
    e["models/staging/stg_orders.yaml"] = yaml.safe_dump({
        "kind": "dbt_model", "version": 1,
        "metadata": {"name": "stg_orders", "pipeline": "sales"},
        "spec": {"layer": "staging", "sql_file": "../../../etc/passwd"}
    }).encode()
    ws = WorkspaceDoc.load_from_entries(e)
    assert any("không an toàn" in err or "thoát khỏi bundle" in err for err in ws.parse_errors)


def test_validate_allows_multiple_sources_sharing_same_dest_table():
    ws = WorkspaceDoc.load_from_entries({
        "system.yaml": _entries()["system.yaml"],
        "pipelines/sales/sources/orders_mysql.yaml": yaml.safe_dump({
            "kind": "dlt_source", "version": 1,
            "metadata": {"name": "orders_mysql", "pipeline": "sales"},
            "spec": {"source_type": "mysql", "connection": "mysql_orders",
                     "table": "orders", "dest_table": "raw_orders",
                     "primary_key": "id", "write_disposition": "merge"}}).encode(),
        "pipelines/sales/sources/orders_pg.yaml": yaml.safe_dump({
            "kind": "dlt_source", "version": 1,
            "metadata": {"name": "orders_pg", "pipeline": "sales"},
            "spec": {"source_type": "postgres", "connection": "mysql_orders",
                     "table": "orders_alt", "dest_table": "raw_orders",
                     "primary_key": "id", "write_disposition": "merge"}}).encode(),
    })
    errors = validate_workspace(ws, known_connections={"mysql_orders"})
    assert errors == []


def test_doc_metadata_no_pipeline_field():
    doc = DocMetadata(name="orders")
    assert doc.name == "orders"
    assert "pipeline" not in doc.model_fields


def test_legacy_yaml_with_pipeline_parses_without_error():
    legacy_yaml = yaml.safe_dump({
        "kind": "dlt_source",
        "version": 1,
        "metadata": {"name": "orders", "pipeline": "sales"},
        "spec": {"source_type": "mysql", "connection": "mysql_orders", "table": "orders"},
    })
    raw = yaml.safe_load(legacy_yaml)
    doc = parse_doc(raw)
    assert isinstance(doc, ResourceDoc)
    assert doc.metadata.name == "orders"


def test_dag_spec_no_dbt_field():
    from app.bundle.schema import DagSpec
    dag_spec = DagSpec(schedule="@daily", no_dbt=True)
    assert dag_spec.no_dbt is True
    assert dag_spec.dlt_sources == []


def test_validate_dag_modes():
    # 1. Transform-only DAG (0 dlt sources, dbt enabled) -> VALID
    ws_transform_only = WorkspaceDoc.load_from_entries({
        "system.yaml": _entries()["system.yaml"],
        "dags/transform.yaml": yaml.safe_dump({
            "kind": "dag", "version": 1,
            "metadata": {"name": "transform_daily"},
            "spec": {"schedule": "@daily", "dlt_sources": [], "dbt_selector": "tag:sales"}
        }).encode(),
    })
    assert validate_workspace(ws_transform_only, known_connections={"mysql_orders"}) == []

    # 2. Ingestion-only DAG (>= 1 dlt source, no_dbt: true) -> VALID
    ws_ingestion_only = WorkspaceDoc.load_from_entries({
        "system.yaml": _entries()["system.yaml"],
        "sources/orders.yaml": _entries()["pipelines/sales/sources/orders.yaml"],
        "dags/ingest.yaml": yaml.safe_dump({
            "kind": "dag", "version": 1,
            "metadata": {"name": "ingest_fast"},
            "spec": {"schedule": "@hourly", "dlt_sources": ["orders"], "no_dbt": True}
        }).encode(),
    })
    assert validate_workspace(ws_ingestion_only, known_connections={"mysql_orders"}) == []

    # 3. Empty DAG (0 dlt sources, no_dbt: true) -> INVALID
    ws_empty = WorkspaceDoc.load_from_entries({
        "system.yaml": _entries()["system.yaml"],
        "dags/empty.yaml": yaml.safe_dump({
            "kind": "dag", "version": 1,
            "metadata": {"name": "empty_dag"},
            "spec": {"schedule": "@daily", "dlt_sources": [], "no_dbt": True}
        }).encode(),
    })
    errors = validate_workspace(ws_empty, known_connections={"mysql_orders"})
    assert any("at least one dlt ingestion source or dbt transformation task" in e for e in errors)


def test_load_bi_dashboard_spec():
    from app.bundle.schema import BiDashboardSpec
    raw_dashboard = {
        "kind": "bi_dashboard",
        "version": 1,
        "metadata": {
            "name": "retail_studio",
            "display_name": "Trung Tâm Bán Lẻ",
            "collection": "Phân Tích Bán Lẻ",
        },
        "spec": {
            "engine": "metabase",
            "pinned": True,
            "tabs": [
                {
                    "name": "Tổng Quan",
                    "position": 1,
                    "cards": [
                        {
                            "name": "Tổng GMV",
                            "display": "scalar",
                            "query": "SELECT sum(gmv) FROM {{ ref('mart_kpi') }}",
                            "grid": {"size_x": 6, "size_y": 4, "col": 0, "row": 0}
                        }
                    ]
                }
            ],
            "curated_models": [
                {
                    "name": "Mô Hình KPI",
                    "ref": "mart_kpi",
                    "pinned": True,
                    "position": 1
                }
            ],
            "filters": [
                {
                    "id": "param_date",
                    "name": "Khoảng Thời Gian",
                    "slug": "date_range",
                    "type": "date/all-options"
                }
            ]
        }
    }
    entries = {
        "system.yaml": _entries()["system.yaml"],
        "dashboards/retail_studio.yaml": yaml.safe_dump(raw_dashboard).encode("utf-8")
    }
    ws = WorkspaceDoc.load_from_entries(entries)
    assert ws.parse_errors == []
    dash_doc = next(r for r in ws.resources if r.kind == "bi_dashboard")
    assert dash_doc.metadata.name == "retail_studio"
    assert dash_doc.spec["engine"] == "metabase"
    typed_spec = BiDashboardSpec(**dash_doc.spec)
    assert len(typed_spec.tabs) == 1
    assert typed_spec.tabs[0].cards[0].display == "scalar"
    assert len(typed_spec.curated_models) == 1
    assert typed_spec.curated_models[0].ref == "mart_kpi"


def test_validate_bi_dashboard_success():
    raw_dashboard = {
        "kind": "bi_dashboard",
        "version": 1,
        "metadata": {"name": "retail_studio"},
        "spec": {
            "engine": "metabase",
            "curated_models": [{"name": "Mô Hình KPI", "ref": "mart_kpi"}],
            "tabs": [
                {
                    "name": "TongQuan",
                    "title": "Tổng Quan",
                    "cards": [
                        {
                            "name": "Tổng Doanh Thu",
                            "display": "scalar",
                            "query": "SELECT SUM(total) FROM {{ ref('mart_kpi') }}"
                        }
                    ]
                }
            ]
        }
    }
    raw_model = {
        "kind": "dbt_model",
        "version": 1,
        "metadata": {"name": "mart_kpi"},
        "spec": {"layer": "mart", "sql": "SELECT 1 as total"}
    }
    entries = {
        "system.yaml": _entries()["system.yaml"],
        "models/mart/mart_kpi.yaml": yaml.safe_dump(raw_model).encode("utf-8"),
        "dashboards/retail_studio.yaml": yaml.safe_dump(raw_dashboard).encode("utf-8")
    }
    ws = WorkspaceDoc.load_from_entries(entries)
    errors = validate_workspace(ws)
    assert errors == []


def test_validate_bi_dashboard_errors():
    raw_dashboard = {
        "kind": "bi_dashboard",
        "version": 1,
        "metadata": {"name": "retail_studio"},
        "spec": {
            "engine": "tableau_invalid",
            "curated_models": [{"name": "Mô Hình Lạ", "ref": "model_khong_ton_tai"}],
            "tabs": [
                {
                    "name": "Tab1",
                    "cards": [
                        {
                            "name": "Card A",
                            "display": "hologram_invalid",
                            "query": "SELECT * FROM {{ ref('missing_query_model') }}"
                        },
                        {
                            "name": "Card A",  # duplicate name
                            "display": "scalar",
                            "model_ref": "missing_model_ref"
                        }
                    ]
                }
            ]
        }
    }
    entries = {
        "system.yaml": _entries()["system.yaml"],
        "dashboards/retail_studio.yaml": yaml.safe_dump(raw_dashboard).encode("utf-8")
    }
    ws = WorkspaceDoc.load_from_entries(entries)
    errors = validate_workspace(ws)
    assert any("tableau_invalid" in e for e in errors)
    assert any("model_khong_ton_tai" in e for e in errors)
    assert any("hologram_invalid" in e for e in errors)
    assert any("missing_query_model" in e for e in errors)
    assert any("duplicate card name 'Card A'" in e for e in errors)
    assert any("missing_model_ref" in e for e in errors)
