# Design Document: Refactor dbt Models & Graph Scalability (Stage 1)

- **Date**: 2026-08-17
- **Scope**: Stage 1 (Phase 1 & Phase 2 from dbt refactor roadmap)
- **Status**: Validated Design

---

## 1. Context & Motivation

Trang `/dbt` hiện tại gặp một số vấn đề về hiệu năng và tiêu chuẩn vận hành:
1. **Hiệu năng & Khả năng mở rộng (Scalability)**:
   - Endpoint `GET /api/workspace/models` trả về toàn bộ danh sách models kèm full SQL trong một payload duy nhất.
   - Backend quét lại toàn bộ file trên đĩa ở mỗi request, gây lãng phí tài nguyên IO khi số lượng model tăng lên.
   - Lineage graph render tất cả nodes cùng lúc với layout cột cố định, chiều cao 460px cứng, không hỗ trợ lọc/tìm kiếm hay focus mode.
2. **Chuẩn hoá vận hành dbt**:
   - DAG Airflow đang có task `dbt_test` chạy sau `dbt build`. Theo chuẩn dbt, `dbt build` đã chạy xen kẽ cả `run`, `test`, `seed`, `snapshot` theo thứ tự đồ thị dependency. Task `dbt_test` chạy sau là trùng lặp.
   - Thiếu cấu hình `test-paths: ["tests"]` trong project compiled khiến các singular tests (`tests/*.sql`) không được nhận diện.
3. **Bug nạp `sql_file`**:
   - Trường `ModelSpec.sql_file` trong bundle schema không được resolve nội dung khi load workspace, khiến model compile ra placeholder `-- TODO` và UI hiển thị "not viewable".

---

## 2. Architecture & Detailed Design

### 2.1. Backend API, Compiler & Cache

#### A. Chuẩn hoá DAG Airflow & DAG Compiler
- **File**: `backend/platform/app/compiler/dag_compiler.py` và `backend/airflow/dags/daily_elt.py`
- **Thay đổi**:
  - Xoá task `dbt_test` (BashOperator).
  - Cập nhật dependency chuỗi task: `[{dlt_sources...}] >> dbt_build >> refresh_notify`.
  - Kết quả test từng model vẫn được lưu đầy đủ trong `run_results.json` của `dbt build` và được `print_run_results.py` / API `/dag-run/.../dbt-results` trích xuất chính xác.
- **Cập nhật unit tests**: `test_compilers.py`, `test_dbt_selector.py`, `test_daily_elt.py`.

#### B. Sửa lỗi `ModelSpec.sql_file` trong Bundle Schema
- **File**: `backend/platform/app/bundle/schema.py`
- **Thay đổi**:
  - Trong phương thức `WorkspaceDoc.load_from_entries`:
    - Khi duyệt resource có `kind == "dbt_model"`, nếu `spec.get("sql_file")` tồn tại và `spec.get("sql")` rỗng:
      - Đọc nội dung file từ `entries` theo path tương đối an toàn (ngăn chặn path-traversal qua `os.path.normpath` / `is_relative_to`).
      - Gán nội dung đã đọc vào `spec["sql"]`.
      - Nếu file không tồn tại trong bundle, thêm thông báo lỗi vào `parse_errors`.

#### C. Tối ưu Payload API & Bổ sung Endpoints Model Detail
- **File**: `backend/platform/app/api.py`
- **Thay đổi**:
  1. `GET /api/workspace/models`:
     - Cắt bỏ trường `spec` (loại bỏ SQL string lớn).
     - Trả về cấu trúc danh sách nhẹ:
       ```json
       {
         "models": [
           {
             "name": "dim_customers",
             "pipeline": "sales",
             "layer": "dimensions",
             "path": "models/dimensions/dim_customers.yaml",
             "tags": ["sales", "core"],
             "materialized": "table",
             "has_sql": true
           }
         ]
       }
       ```
  2. `GET /api/workspace/models/{name}` (Mới):
     - Trả về full `ModelDoc` bao gồm đầy đủ `spec` và `spec.sql`.
     - Trả về `404 Not Found` nếu model không tồn tại trong workspace.
  3. `GET /api/workspace/models/{name}/compiled` (Mới):
     - Đọc file SQL đã compile tại `workspace/current/build/dbt/models/<layer>/<name>.sql`.
     - Trả về nội dung SQL (`text/plain` hoặc `{ "compiled_sql": "..." }`), `404 Not Found` nếu model chưa được compile hoặc không tồn tại.

#### D. Cache Bundle Scan Disk theo Version
- **File**: `backend/platform/app/store.py`
- **Thay đổi**:
  - Cache kết quả `get_workspace_docs()` bằng tuple key `(str(workspace_dir()), active_apply_id)`.
  - Sử dụng `threading.Lock` để đồng bộ truy cập đa luồng an toàn.
  - Tự động invalidate / cache miss khi có version mới được kích hoạt qua `apply` hoặc `rollback`.

#### E. Hỗ trợ Singular Tests & Ghost Nodes trong Lineage
- **File**: `backend/platform/app/compiler/dbt_compiler.py` và `backend/platform/app/api.py`
- **Thay đổi**:
  - Thêm `test-paths: ["tests"]` vào template `dbt_project.yml`.
  - Trong hàm `compile_workspace`: sao chép toàn bộ file hợp lệ từ `tests/*.sql` trong bundle sang `build/dbt/tests/<name>.sql`.
  - Trong hàm `build_lineage()`: Khi một model tham chiếu `ref('non_existent_model')`, backend trả về node đại diện với cờ cảnh báo:
    ```json
    {
      "id": "non_existent_model",
      "layer": "unknown",
      "missing": true
    }
    ```

---

### 2.2. Frontend UI/UX & Lineage Graph

#### A. Model List & Trình xem SQL (`frontend/src/app/dbt/page.tsx`)
- **Search & Filter**:
  - Thanh tìm kiếm hỗ trợ lọc case-insensitive theo `name` và `tags`.
  - Hiển thị bộ đếm số lượng: `"Showing X of Y models"`.
- **Phân nhóm Layer**:
  - Gom nhóm danh sách model theo thứ tự chuẩn: `staging` $\rightarrow$ `intermediate` $\rightarrow$ `dimensions` $\rightarrow$ `facts` $\rightarrow$ `marts`.
  - Mỗi section hiển thị số lượng model tương ứng.
  - Áp dụng CSS `content-visibility: auto` và `contain-intrinsic-size: 1px 48px` cho mỗi dòng model để tối ưu DOM render.
- **Lazy SQL Viewer & Tab chuyển đổi**:
  - Tích hợp component `LazyMonaco`.
  - Khi click vào model: gọi `GET /api/workspace/models/{name}` để lấy full SQL và hiển thị.
  - Hỗ trợ 2 tabs:
    - **Definition SQL**: SQL gốc khai báo trong bundle.
    - **Compiled SQL**: SQL sau khi platform compiler biên dịch (gọi lazy `GET /api/workspace/models/{name}/compiled`).
  - Nút **Edit Model** mở `ModelFormModal` với dữ liệu lấy từ detail query.

#### B. Lineage Graph Engine (`frontend/src/components/LineageGraph.tsx`)
- **Tự động Layout bằng `@dagrejs/dagre`**:
  - Sử dụng `@dagrejs/dagre` với cấu hình hướng đi `rankdir: "LR"`, node dimension `208 x 64`, khoảng cách node tách biệt rõ ràng.
- **Scale Threshold & Focus Mode**:
  - Hằng số `FULL_GRAPH_MAX_NODES = 75`.
  - Khi tổng số node $\le 75$: Render toàn bộ graph mặc định.
  - Khi tổng số node $> 75$: Tự động kích hoạt **Focus Mode** — chỉ render đồ thị con xung quanh model đang được chọn (BFS upstream + downstream $\le N$ hops, mặc định $N=2$).
  - Bổ sung bộ chọn số hop (1 hop / 2 hops / 3 hops / All) và badge thông báo: `"Showing X of Y nodes — focused on <model> ±N"`.
- **Tìm kiếm & Bộ lọc trên Graph**:
  - Filter chips cho phép bật/tắt từng layer (`raw`, `staging`, `intermediate`, `dimensions`, `facts`, `marts`), cho phép ẩn nhanh `raw` sources.
  - Dropdown tìm kiếm node trực tiếp trên graph $\rightarrow$ chọn node sẽ tự động pan/zoom tới node và sync sang panel detail.
- **Trực quan hoá Ghost Nodes & Highlight**:
  - Node có `missing: true` render với viền đỏ nét đứt và nhãn cảnh báo `[Missing Ref]`.
  - Khi chọn 1 node: node đó được highlight rõ nét, các node/edge không kề bị làm mờ nhẹ (dimming).
- **Responsive Layout**:
  - Chiều cao container co giãn linh hoạt: `h-[60vh] min-h-[320px] max-h-[720px]`.
  - Bọc trong `<ReactFlowProvider>` và tự động gọi `fitView({ duration: 200 })` khi thay đổi layout/filter.

---

## 3. Verification Plan

### 3.1. Automated Unit & Integration Tests
- **Backend**:
  - `pytest tests/test_bundle_schema.py`: Kiểm tra resolve `sql_file`, chống path traversal.
  - `pytest tests/test_api.py`: Kiểm tra `GET /workspace/models` không chứa `spec`, kiểm tra `GET /workspace/models/{name}` và compiled endpoint (200 & 404).
  - `pytest tests/test_compilers.py`: Kiểm tra DAG compile không còn `dbt_test`, kiểm tra `test-paths` và copy singular tests.
  - `pytest tests/test_store.py`: Kiểm tra cache `get_workspace_docs` theo version.
  - `pytest tests/test_lineage.py`: Kiểm tra sinh ghost node khi gặp dangling ref.
  - `pytest backend/airflow/tests/test_daily_elt.py`: Kiểm tra DAG syntax và chuỗi task không còn `dbt_test`.
- **Frontend**:
  - `cd frontend && npm run typecheck && npm run lint && npm run build`.

### 3.2. E2E & Visual Verification
- Khởi động stack qua Docker Compose.
- Truy cập `/dbt`:
  - Kiểm tra Network tab: Payload danh sách models nhẹ, chỉ fetch SQL khi click vào từng model.
  - Kiểm tra giao diện tìm kiếm, phân nhóm layer, toggle Definition / Compiled SQL.
  - Kiểm tra Lineage Graph với layout Dagre, thử nghiệm Focus mode, filter chips và ghost node cảnh báo.
