# Metabase-Native Declarative BI Taxonomy Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Chuyển đổi cấu trúc phân hệ BI từ file monolithic `dashboards/retail_executive_studio.yaml` sang cấu trúc chuẩn 100% Metabase Domain: `metabase/<collection>/[models, questions, dashboards]`, phân tách thành các resource độc lập `metabase_collection`, `metabase_model`, `metabase_question`, `metabase_dashboard`.

**Architecture:** Mở rộng Pydantic Schema trong `app.bundle.schema`, nâng cấp compiler trong `app.compiler.bi_compiler`, tái cấu trúc `examples/retail_analytics_bundle`, cập nhật sync script `setup_metabase_retail_dashboard.py`, và cập nhật hiển thị Frontend Workspace Studio.

**Tech Stack:** Python 3.11, Pydantic v2, FastAPI, Pytest, Next.js 16, TypeScript, Metabase REST API (v0.63.15.3).

**Spec:** `docs/superpowers/specs/2026-09-10-metabase-native-bi-declarative-taxonomy-design.md`

## Global Constraints
- Nguồn chuẩn là declarative bundle trong `workspace/` hoặc `examples/retail_analytics_bundle/`.
- Hỗ trợ cả tiền tố `metabase_*` và alias tương thích ngược `bi_*`.
- Parser nhận diện các thư mục: `metabase/`, `bi/`, và `dashboards/`.
- Toàn bộ unit tests backend và frontend phải pass 100%.
- Kiểm thử UI frontend với Playwright OS Watchdog runner và chụp ảnh bằng chứng màn hình trước khi báo hoàn thành.
- Commit local sau mỗi bước (KHÔNG push).

---

### Task 1: Pydantic Schemas cho Metabase Resources

**Files:**
- Create: `backend/platform/tests/test_metabase_bundle_schema.py`
- Modify: `backend/platform/app/bundle/schema.py`
- Modify: `backend/platform/app/bundle/validator.py`

**Interfaces:**
- Produces:
  - `MetabaseCollectionSpec`, `MetabaseModelSpec`, `MetabaseQuestionSpec`, `MetabaseDashboardSpec`
  - `ResourceDoc` hỗ trợ kinds: `metabase_collection`, `metabase_model`, `metabase_question`, `metabase_dashboard` (và `bi_*`)
  - `WorkspaceDoc.load_from_entries` nhận diện thư mục `metabase/`

- [ ] **Step 1: Viết failing test cho schema mới**

Tạo `backend/platform/tests/test_metabase_bundle_schema.py`:
```python
import pytest
from app.bundle.schema import WorkspaceDoc

def test_metabase_native_resources_parse():
    entries = {
        "metabase/retail_analytics/collection.yaml": b"""
kind: metabase_collection
version: 1
metadata:
  name: retail_analytics
  title: "Ph\u00e2n T\u00edch B\u00e1n L\u1ebb"
spec:
  color: "#509EE3"
""",
        "metabase/retail_analytics/models/mart_kpi.yaml": b"""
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
        "metabase/retail_analytics/questions/kpi_gmv.yaml": b"""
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
""",
        "metabase/retail_analytics/dashboards/executive.yaml": b"""
kind: metabase_dashboard
version: 1
metadata:
  name: executive
  title: "Dashboard \u0110i\u1ec1u H\u00e0nh"
  collection: retail_analytics
spec:
  tabs:
    - name: "T\u1ed5ng Quan"
      cards:
        - question_ref: kpi_gmv
          grid: {size_x: 6, size_y: 4, col: 0, row: 0}
"""
    }
    ws = WorkspaceDoc.load_from_entries(entries)
    assert ws.parse_errors == []
    kinds = {r.kind for r in ws.resources}
    assert kinds == {"metabase_collection", "metabase_model", "metabase_question", "metabase_dashboard"}
```

- [ ] **Step 2: Chạy test để xác nhận fail**

```bash
docker exec -i archetype-dp-platform-api-1 pytest tests/test_metabase_bundle_schema.py -v
```
Expected: FAIL do Pydantic chưa nhận diện `metabase_*` và thư mục `metabase/`.

- [ ] **Step 3: Cập nhật `schema.py` và `validator.py`**

Trong `backend/platform/app/bundle/schema.py`:
- Thêm các class:
  ```python
  class MetabaseCollectionSpec(BaseModel):
      model_config = ConfigDict(extra="allow")
      title: Optional[str] = None
      description: Optional[str] = None
      color: Optional[str] = "#509EE3"
      pinned: bool = True

  class MetabaseModelSpec(BaseModel):
      model_config = ConfigDict(extra="allow")
      ref: Optional[str] = None
      query: Optional[str] = None
      description: Optional[str] = None
      pinned: bool = True
      position: Optional[int] = None

  class MetabaseQuestionSpec(BaseModel):
      model_config = ConfigDict(extra="allow")
      display: Literal["scalar", "smartscalar", "bar", "line", "pie", "row", "gauge", "table", "area", "combo", "funnel", "map", "pivot"] = "table"
      model_ref: Optional[str] = None
      query: Optional[str] = None
      description: Optional[str] = None
      viz_settings: dict[str, Any] = Field(default_factory=dict)
      visualization_settings: dict[str, Any] = Field(default_factory=dict)

  class MetabaseDashcardSpec(BaseModel):
      model_config = ConfigDict(extra="allow")
      question_ref: Optional[str] = None
      card_ref: Optional[str] = None # Alias
      # Hỗ trợ backward compat nếu còn inline
      name: Optional[str] = None
      display: Optional[str] = None
      query: Optional[str] = None
      grid: dict[str, int] = Field(default_factory=dict)
      col: Optional[int] = None
      row: Optional[int] = None
      size_x: Optional[int] = None
      size_y: Optional[int] = None

  class MetabaseTabSpec(BaseModel):
      model_config = ConfigDict(extra="allow")
      id: Optional[str] = None
      name: str
      title: Optional[str] = None
      position: Optional[int] = None
      cards: list[MetabaseDashcardSpec] = Field(default_factory=list)

  class MetabaseDashboardSpec(BaseModel):
      model_config = ConfigDict(extra="allow")
      engine: Literal["metabase", "superset"] = "metabase"
      title: Optional[str] = None
      description: Optional[str] = None
      pinned: bool = True
      collection: Optional[str] = None
      collection_position: Optional[int] = 1
      tabs: list[MetabaseTabSpec] = Field(default_factory=list)
      filters: list[DashboardFilterSpec] = Field(default_factory=list)
      # Tương thích cũ
      curated_models: list[CuratedModelSpec] = Field(default_factory=list)
  ```
- Cập nhật `ResourceDoc.kind` và `load_from_entries` để đọc prefix `metabase/`.
- Alias `BiCollectionSpec = MetabaseCollectionSpec`, `BiModelSpec = MetabaseModelSpec`, `BiQuestionSpec = MetabaseQuestionSpec`.

- [ ] **Step 4: Chạy lại test để xác nhận pass**

```bash
docker exec -i archetype-dp-platform-api-1 pytest tests/test_metabase_bundle_schema.py -v
```
Expected: PASS

- [ ] **Step 5: Commit local**

```bash
git add backend/platform/app/bundle/schema.py backend/platform/app/bundle/validator.py backend/platform/tests/test_metabase_bundle_schema.py
git commit -m "feat(schema): add Metabase-native bundle specs for collection, model, question, dashboard"
```

---

### Task 2: Nâng cấp BI Compiler Hỗ trợ Metabase Artifacts

**Files:**
- Create: `backend/platform/tests/test_metabase_compiler.py`
- Modify: `backend/platform/app/compiler/bi_compiler.py`
- Modify: `backend/platform/app/compiler/__init__.py`

**Interfaces:**
- Produces:
  - `compile_metabase_collection`, `compile_metabase_model`, `compile_metabase_question`, `compile_metabase_dashboard`
  - Output files in `build/metabase/<collection>/...`

- [ ] **Step 1: Viết test cho compiler**

Tạo `backend/platform/tests/test_metabase_compiler.py`:
```python
import json
from app.bundle.schema import WorkspaceDoc
from app.compiler import compile_workspace

def test_compile_metabase_native_bundle():
    entries = { ... } # Sử dụng sample bundle từ Task 1
    ws = WorkspaceDoc.load_from_entries(entries)
    compiled = compile_workspace(ws, entries=entries)
    
    assert "metabase/retail_analytics/collection.json" in compiled
    assert "metabase/retail_analytics/models/mart_kpi.json" in compiled
    assert "metabase/retail_analytics/questions/kpi_gmv.json" in compiled
    assert "metabase/retail_analytics/dashboards/executive.json" in compiled
```

- [ ] **Step 2: Chạy test để xác nhận fail**

```bash
docker exec -i archetype-dp-platform-api-1 pytest tests/test_metabase_compiler.py -v
```

- [ ] **Step 3: Cập nhật `bi_compiler.py`**

- Thêm logic biên dịch:
  - `compile_metabase_collection`
  - `compile_metabase_model`
  - `compile_metabase_question`
  - `compile_metabase_dashboard`
- Tích hợp vào `compile_workspace` trong `app/compiler/__init__.py`.

- [ ] **Step 4: Chạy lại test để xác nhận pass**

```bash
docker exec -i archetype-dp-platform-api-1 pytest tests/test_metabase_compiler.py -v
```
Expected: PASS

- [ ] **Step 5: Commit local**

```bash
git add backend/platform/app/compiler/bi_compiler.py backend/platform/app/compiler/__init__.py backend/platform/tests/test_metabase_compiler.py
git commit -m "feat(compiler): compile Metabase collection, models, questions, and dashboards"
```

---

### Task 3: Tái cấu trúc Retail Analytics Bundle sang `metabase/retail_analytics/`

**Files:**
- Create: `examples/retail_analytics_bundle/metabase/retail_analytics/collection.yaml`
- Create: 5 files trong `examples/retail_analytics_bundle/metabase/retail_analytics/models/`
- Create: 18 files trong `examples/retail_analytics_bundle/metabase/retail_analytics/questions/`
- Create: `examples/retail_analytics_bundle/metabase/retail_analytics/dashboards/retail_executive_studio.yaml`
- Delete: `examples/retail_analytics_bundle/dashboards/retail_executive_studio.yaml`
- Modify: `backend/platform/tests/test_retail_bundle_structure.py`

- [ ] **Step 1: Tạo các file YAML mới chuẩn 100%**

1. `metabase/retail_analytics/collection.yaml`:
   - Metadata: `name: retail_analytics`, `title: "Phân Tích Bán Lẻ"`
2. `metabase/retail_analytics/models/`:
   - `mart_executive_daily_kpis.yaml`
   - `mart_regional_sales.yaml`
   - `mart_product_performance.yaml`
   - `mart_customer_retention.yaml`
   - `mart_sales_target_attainment.yaml`
3. `metabase/retail_analytics/questions/`:
   - Tách 18 câu cards từ `retail_executive_studio.yaml` thành các question files độc lập với tên rõ nghĩa (kpi_total_gmv, chart_sales_by_region, v.v.).
4. `metabase/retail_analytics/dashboards/retail_executive_studio.yaml`:
   - Gọn nhẹ ~40 dòng, chỉ chứa 3 tabs trỏ tới các `question_ref` và các filter.
5. Xóa file cũ `dashboards/retail_executive_studio.yaml`.

- [ ] **Step 2: Cập nhật `test_retail_bundle_structure.py`**

- Kiểm tra sự tồn tại của thư mục `metabase/`
- Kiểm tra các models, questions, và dashboard được parse và compile đầy đủ.

- [ ] **Step 3: Chạy test kiểm thử retail bundle**

```bash
docker exec -i archetype-dp-platform-api-1 pytest tests/test_retail_bundle_structure.py -v
```
Expected: PASS 100%

- [ ] **Step 4: Commit local**

```bash
git add examples/retail_analytics_bundle/metabase/ backend/platform/tests/test_retail_bundle_structure.py
git rm examples/retail_analytics_bundle/dashboards/retail_executive_studio.yaml
git commit -m "refactor(bundle): migrate retail analytics dashboard into Metabase native taxonomy"
```

---

### Task 4: Cập nhật Metabase Sync Provisioner

**Files:**
- Modify: `backend/platform/scripts/setup_metabase_retail_dashboard.py`
- Test: Chạy sync thử nghiệm và kiểm tra REST API của Metabase.

- [ ] **Step 1: Cập nhật `setup_metabase_retail_dashboard.py`**

- Thay vì hardcode định nghĩa cards trong script, script đọc các file JSON hoặc YAML từ `metabase/retail_analytics/`:
  1. Đồng bộ Collection ID (`/api/collection`)
  2. Đồng bộ 5 Models (`/api/card` type `model`)
  3. Đồng bộ 18 Questions (`/api/card` type `question`)
  4. Đồng bộ Dashboard (`/api/dashboard`), gán dashcards nối tới các Question IDs đã tạo.

- [ ] **Step 2: Chạy script đồng bộ trực tiếp lên Metabase**

```bash
python3 backend/platform/scripts/setup_metabase_retail_dashboard.py
```
Expected: Sync thành công 5 Models, 18 Questions và 1 Dashboard trên Metabase.

- [ ] **Step 3: Commit local**

```bash
git add backend/platform/scripts/setup_metabase_retail_dashboard.py
git commit -m "feat(metabase): update provisioning script to sync native models, questions, and dashboards"
```

---

### Task 5: Cập nhật Frontend UI Workspace Studio & Kiểm thử Playwright (MANDATORY GATE)

**Files:**
- Modify: `frontend/src/features/workspace/workspaceFileGrouping.ts`
- Modify: `frontend/src/components/workspace/WorkspaceFilesList.tsx`
- Modify: `frontend/tests/workspace/workspaceFileGrouping.test.ts`
- Test: `frontend/scripts/verify_metabase_taxonomy_ui.mjs`

- [ ] **Step 1: Cập nhật grouping logic trong frontend**

- Thêm nhận diện thư mục `metabase/` trong `workspaceFileGrouping.ts`.
- Gán icon chuyên biệt:
  - Thư mục `models/` $\to$ Icon Database/Model
  - Thư mục `questions/` $\to$ Icon BarChart/LineChart
  - Thư mục `dashboards/` $\to$ Icon LayoutDashboard
- Chạy unit test:
  ```bash
  cd frontend && npm run test:unit
  ```

- [ ] **Step 2: Rebuild container web**

```bash
docker compose build platform-web && docker compose up -d --no-deps platform-web
```

- [ ] **Step 3: Viết và chạy script kiểm thử Playwright trực quan**

Tạo script `frontend/scripts/verify_metabase_taxonomy_ui.mjs` để truy cập `http://127.0.0.1:3010/workspace`:
- Mở danh mục `Metabase` trên cây thư mục.
- Kiểm tra hiển thị các thư mục con `models/`, `questions/`, `dashboards/`.
- Mở xem một file question (`kpi_total_gmv.yaml`) và dashboard (`retail_executive_studio.yaml`).
- Chụp ảnh bằng chứng màn hình lưu vào artifact `18_workspace_metabase_taxonomy.png`.
- Chạy script qua OS Watchdog runner:
  ```bash
  bash frontend/scripts/run-ui-verify.sh frontend/scripts/verify_metabase_taxonomy_ui.mjs
  ```

- [ ] **Step 4: Cập nhật Walkthrough và commit local**

- Nhúng ảnh `18_workspace_metabase_taxonomy.png` vào `walkthrough.md`.
- Commit local git (KHÔNG push).
