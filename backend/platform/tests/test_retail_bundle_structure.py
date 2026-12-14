"""Test kiểm tra cấu trúc bundle chuẩn hoá mới (ingestion, transformation, pipelines, dashboards)

Đảm bảo bundle retail_analytics_bundle load, validate và compile thành công 100%.
"""
import json
import pathlib
import pytest

from app.bundle.schema import WorkspaceDoc
from app.bundle.validator import validate_workspace
from app.compiler import compile_workspace


@pytest.fixture
def retail_bundle_entries():
    candidates = [
        pathlib.Path(__file__).resolve().parent.parent.parent.parent / "examples" / "retail_analytics_bundle",
        pathlib.Path("/examples/retail_analytics_bundle"),
        pathlib.Path("/opt/platform/examples/retail_analytics_bundle"),
    ]
    bundle_dir = next((p for p in candidates if p.is_dir() and any(p.glob("*.yaml"))), None)
    if not bundle_dir:
        pytest.skip("retail_analytics_bundle directory not found in this environment (container-isolated test run)")
    entries = {}
    for p in bundle_dir.rglob("*.yaml"):
        rel = str(p.relative_to(bundle_dir)).replace("\\", "/")
        entries[rel] = p.read_bytes()
    return entries


def test_retail_bundle_folder_structure_and_renaming(retail_bundle_entries):
    # Kiểm tra các thư mục chuẩn mới
    has_ingestion = any(k.startswith("ingestion/") for k in retail_bundle_entries)
    has_transformation = any(k.startswith("transformation/") for k in retail_bundle_entries)
    has_pipelines = any(k.startswith("pipelines/") for k in retail_bundle_entries)
    has_metabase = any(k.startswith("metabase/") for k in retail_bundle_entries)

    assert has_ingestion, "Bundle thiếu thư mục ingestion/"
    assert has_transformation, "Bundle thiếu thư mục transformation/"
    assert has_pipelines, "Bundle thiếu thư mục pipelines/"
    assert has_metabase, "Bundle thiếu thư mục metabase/"

    # Đảm bảo không còn đường dẫn cấp cao cũ
    assert not any(k.startswith("sources/") for k in retail_bundle_entries), "Bundle không được còn thư mục cũ sources/"
    assert not any(k.startswith("models/") for k in retail_bundle_entries), "Bundle không được còn thư mục cũ models/"
    assert not any(k.startswith("dags/") for k in retail_bundle_entries), "Bundle không được còn thư mục cũ dags/"
    assert not any(k.startswith("dashboards/") for k in retail_bundle_entries), "Bundle không được còn thư mục cũ dashboards/"


def test_retail_bundle_load_and_validation(retail_bundle_entries):
    ws = WorkspaceDoc.load_from_entries(retail_bundle_entries)
    assert ws.parse_errors == []
    assert ws.system is not None

    # Kiểm tra danh sách các loại resource
    kinds = {r.kind for r in ws.resources}
    expected_kinds = {
        "dlt_source",
        "dbt_model",
        "dag",
        "metabase_collection",
        "metabase_model",
        "metabase_question",
        "metabase_dashboard",
    }
    assert kinds == expected_kinds

    # Validate semantic với registry connection mẫu của retail bundle
    known_connections = {"pg_analytics", "mssql_analytics", "mysql_analytics"}
    errors = validate_workspace(ws, known_connections=known_connections)
    assert errors == [], f"Validation gặp lỗi: {errors}"


def test_retail_bundle_compilation_and_bi_dashboard(retail_bundle_entries):
    ws = WorkspaceDoc.load_from_entries(retail_bundle_entries)
    compiled = compile_workspace(ws, entries=retail_bundle_entries)

    # 1. Collection artifact
    coll_path = "metabase/retail_analytics/collection.json"
    assert coll_path in compiled, f"Thiếu file biên dịch Collection: {coll_path}"
    coll_data = json.loads(compiled[coll_path])
    assert coll_data["name"] == "retail_analytics"
    assert coll_data["title"] == "Phân Tích Bán Lẻ"

    # 2. Models (5 files)
    model_paths = [
        "metabase/retail_analytics/models/mart_executive_daily_kpis.json",
        "metabase/retail_analytics/models/mart_regional_sales.json",
        "metabase/retail_analytics/models/mart_product_performance.json",
        "metabase/retail_analytics/models/mart_customer_retention.json",
        "metabase/retail_analytics/models/mart_sales_target_attainment.json",
    ]
    for mp in model_paths:
        assert mp in compiled, f"Thiếu file model: {mp}"

    # 3. Questions (19 files)
    q_keys = [k for k in compiled if k.startswith("metabase/retail_analytics/questions/")]
    assert len(q_keys) == 19, f"Kỳ vọng 19 questions, nhận được {len(q_keys)}"

    # 4. Dashboard artifact
    dash_path = "metabase/retail_analytics/dashboards/retail_executive_studio.json"
    assert dash_path in compiled, f"Thiếu file biên dịch Metabase Dashboard: {dash_path}"

    dash_data = json.loads(compiled[dash_path])
    assert dash_data["slug"] == "retail_executive_studio"
    assert dash_data["engine"] == "metabase"
    assert dash_data["title"] == "Trung Tâm Điều Hành Bán Lẻ Đa Chi Nhánh"

    # 3 tabs
    assert len(dash_data["tabs"]) == 3
    tab_names = [t["name"] for t in dash_data["tabs"]]
    assert tab_names == ["Tổng Quan Điều Hành", "Hiệu Quả Kinh Doanh & Khu Vực", "Lợi Nhuận Sản Phẩm & Khách Hàng"]

    # Cards count (19 cards)
    total_cards = sum(len(t["cards"]) for t in dash_data["tabs"])
    assert total_cards == 19, f"Tổng số cards mong đợi là 19, thực tế: {total_cards}"

    # First card references kpi_total_gmv
    overview_tab = dash_data["tabs"][0]
    first_card = overview_tab["cards"][0]
    assert first_card["question_ref"] == "kpi_total_gmv"

    # 4 global filters
    assert len(dash_data["filters"]) == 4
    filter_ids = [f["id"] for f in dash_data["filters"]]
    assert filter_ids == ["param_date", "param_entity", "param_category", "param_region"]
