"""Test Metabase-native bundle schema parsing & validation.

Kiểm tra các resource kind mới:
- metabase_collection (hoặc bi_collection)
- metabase_model (hoặc bi_model)
- metabase_question (hoặc bi_question)
- metabase_dashboard (hoặc bi_dashboard)
và nhận diện thư mục metabase/ trong WorkspaceDoc.
"""
import pytest
from app.bundle.schema import WorkspaceDoc
from app.bundle.validator import validate_workspace


def test_metabase_native_resources_parse():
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
    assert ws.parse_errors == []
    kinds = {r.kind for r in ws.resources}
    assert kinds == {"metabase_collection", "metabase_model", "metabase_question", "metabase_dashboard"}

    # Validation semantic
    errors = validate_workspace(ws)
    assert errors == []
