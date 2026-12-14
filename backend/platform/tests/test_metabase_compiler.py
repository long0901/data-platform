"""Test Metabase compiler outputs.

Kiểm tra compile_workspace biên dịch ra các file JSON tương ứng trong build/metabase/:
- metabase/<collection>/collection.json
- metabase/<collection>/models/<model>.json
- metabase/<collection>/questions/<question>.json
- metabase/<collection>/dashboards/<dashboard>.json
"""
import json
import pytest
from app.bundle.schema import WorkspaceDoc
from app.compiler import compile_workspace


def test_compile_metabase_native_resources():
    entries = {
        "system.yaml": b"""
kind: system
version: 1
metadata:
  name: test_system
spec: {}
""",
        "metabase/retail_analytics/collection.yaml": rb"""
kind: metabase_collection
version: 1
metadata:
  name: retail_analytics
  title: "Ph\u00e2n T\u00edch B\u00e1n L\u1ebb"
spec:
  color: "#509EE3"
  pinned: true
""",
        "metabase/retail_analytics/models/mart_kpi.yaml": rb"""
kind: metabase_model
version: 1
metadata:
  name: mart_kpi
  title: "Ch\u1ec9 S\u1ed1 \u0110i\u1ec1u H\u00e0nh"
  collection: retail_analytics
spec:
  ref: mart_executive_daily_kpis
  pinned: true
  position: 1
""",
        "metabase/retail_analytics/questions/kpi_gmv.yaml": rb"""
kind: metabase_question
version: 1
metadata:
  name: kpi_gmv
  title: "T\u1ed5ng GMV"
  collection: retail_analytics
spec:
  display: scalar
  model_ref: mart_kpi
  query: "SELECT coalesce(sum(gmv), 0) FROM {{ ref('mart_executive_daily_kpis') }}"
  viz_settings:
    scalar.field: "gmv"
""",
        "metabase/retail_analytics/dashboards/executive.yaml": rb"""
kind: metabase_dashboard
version: 1
metadata:
  name: executive
  title: "Dashboard \u0110i\u1ec1u H\u00e0nh"
  collection: retail_analytics
spec:
  pinned: true
  tabs:
    - name: "T\u1ed5ng Quan"
      position: 1
      cards:
        - question_ref: kpi_gmv
          grid: {size_x: 6, size_y: 4, col: 0, row: 0}
  filters:
    - id: param_date
      name: "Ng\u00e0y"
      slug: date
      type: "date/all-options"
"""
    }
    ws = WorkspaceDoc.load_from_entries(entries)
    compiled = compile_workspace(ws, entries=entries)

    # 1. Collection artifact
    assert "metabase/retail_analytics/collection.json" in compiled
    coll_data = json.loads(compiled["metabase/retail_analytics/collection.json"])
    assert coll_data["name"] == "retail_analytics"
    assert coll_data["title"] == "Phân Tích Bán Lẻ"

    # 2. Model artifact
    assert "metabase/retail_analytics/models/mart_kpi.json" in compiled
    model_data = json.loads(compiled["metabase/retail_analytics/models/mart_kpi.json"])
    assert model_data["name"] == "mart_kpi"
    assert model_data["target_relation"] == "mart.mart_executive_daily_kpis"

    # 3. Question artifact
    assert "metabase/retail_analytics/questions/kpi_gmv.json" in compiled
    q_data = json.loads(compiled["metabase/retail_analytics/questions/kpi_gmv.json"])
    assert q_data["name"] == "kpi_gmv"
    assert q_data["display"] == "scalar"
    assert "mart.mart_executive_daily_kpis" in q_data["query"]

    # 4. Dashboard artifact
    assert "metabase/retail_analytics/dashboards/executive.json" in compiled
    dash_data = json.loads(compiled["metabase/retail_analytics/dashboards/executive.json"])
    assert dash_data["name"] == "executive"
    assert len(dash_data["tabs"]) == 1
    assert dash_data["tabs"][0]["cards"][0]["question_ref"] == "kpi_gmv"
