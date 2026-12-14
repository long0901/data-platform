# Design Spec: Phase 3 — Lineage từ dbt Manifest & UI/Compiler Fixes

**Ngày tạo:** 2026-08-17  
**Trạng thái:** Proposed  
**Mục tiêu:** Nâng cấp trích xuất Lineage Graph chuẩn từ `dbt manifest` (`dbt parse`), bổ sung cơ chế auto-degrade khi thiếu binary dbt, hỗ trợ cấu hình `PLATFORM_DBT_PARSE`, và hoàn thiện các điểm tinh chỉnh UI/Compiler còn lại từ Chặng 1.

---

## 1. Bối cảnh & Vấn đề

1. **Chặng 1 (Phase 1 & Phase 2)** đã hoàn thành:
   - Loại bỏ `dbt_test` khỏi DAG daily.
   - Hỗ trợ `sql_file` và chặn Path Traversal.
   - Endpoint `GET /api/workspace/models` trả về danh sách nhẹ.
   - Bộ nhớ đệm in-memory `_DOCS_CACHE`.
   - Giao diện `/dbt` hỗ trợ phân nhóm Layer, tìm kiếm theo thời gian thực, Dual SQL tabs (Definition / Compiled), và Dagre LR Auto-Layout.
2. **Các điểm tồn đọng cần xử lý**:
   - **Click node `raw.*` hoặc ghost node trên đồ thị**: `onSelectNode` truyền ID sang `selectedModelName` khiến query model detail gọi `GET /api/workspace/models/raw.app_events_mysql` và bị 404 thừa.
   - **fitView dependency**: Graph chỉ refit khi `flowNodes.length` đổi, nếu filter đổi qua lại giữa 2 layer có cùng số lượng node thì không trigger refit.
   - **Matcher singular test**: `"/tests/" in norm` quá rộng, bắt nhầm cả `models/tests/*.sql`.
   - **Thông báo SQL cũ**: Còn text `-- this model has no SQL or uses sql_file`.
   - **Lineage hiện tại dùng Regex scan**: Chưa phản ánh 100% ngữ nghĩa thật của dbt (macro phức tạp, variables, test dependencies), cần trích xuất trực tiếp từ `dbt parse` manifest.

---

## 2. Thiết kế Chi tiết

### Phần A: Minor Fixes & UI / Compiler Cleanup

#### 1. Xử lý Click Node Source / Ghost trên Lineage Graph
- **Vị trí**: `frontend/src/app/dbt/page.tsx`
- **Cơ chế**:
  - Xác định xem node được chọn có phải là model trong danh sách hay không:
    ```tsx
    const isModelSelected = Boolean(
      selectedModelName && models.some((m) => m.name === selectedModelName)
    );
    ```
  - Trong React Query hook gọi `apiGetModelDetail`:
    ```tsx
    enabled: Boolean(selectedModelName && isModelSelected)
    ```
  - Trong khung hiển thị SQL Editor:
    - Nếu `isModelSelected === true`: Hiển thị Monaco editor với model SQL / compiled SQL như hiện tại.
    - Nếu `selectedModelName` là bảng nguồn (bắt đầu bằng `raw.` hoặc `resource_type === "source"`): Hiển thị editor ở trạng thái readonly với nội dung:
      ```sql
      -- raw source table — no model SQL
      ```
      kèm thông tin breadcrumb hoặc banner phụ trợ rõ ràng.
    - Nếu là missing ghost node: Hiển thị `-- missing model reference — no SQL definition`.

#### 2. Cập nhật Text Fallback cho Model không có SQL
- **Vị trí**: `frontend/src/app/dbt/page.tsx`
- **Sửa**: Đổi `-- this model has no SQL or uses sql_file` thành `-- this model has no SQL`.

#### 3. Tinh chỉnh fitView Dependency
- **Vị trí**: `frontend/src/components/LineageGraph.tsx`
- **Sửa**: Thay thế dependency `flowNodes.length` trong `useEffect` bằng chuỗi định danh các node:
  ```tsx
  const nodeIdsKey = useMemo(() => flowNodes.map((n) => n.id).sort().join(","), [flowNodes]);
  useEffect(() => {
    if (flowNodes.length > 0) {
      fitView({ padding: 0.2, duration: 300 });
    }
  }, [nodeIdsKey, fitView]);
  ```

#### 4. Thu hẹp Matcher Singular Tests
- **Vị trí**: `backend/platform/app/compiler/__init__.py`
- **Sửa**: Thay điều kiện `"/tests/" in norm` bằng `norm.startswith("tests/")` để chỉ bắt các file nằm trong thư mục `tests/` gốc của bundle.

#### 5. Dọn dẹp Comment Cũ
- Làm sạch các comment lỗi thời trong `backend/platform/app/compiler/dbt_compiler.py` và `backend/platform/Dockerfile`.

---

### Phần B: Phase 3 — Lineage từ `dbt manifest` (`dbt parse`)

#### 1. Cập nhật Dockerfile của `platform-api`
- **Vị trí**: `backend/platform/Dockerfile`
- **Thay đổi**:
  - Cài đặt `dbt-core==1.11.12` và `dbt-postgres==1.11.0` (khớp chính xác phiên bản của worker).
  - Copy `backend/dbt/profiles.yml.example` vào vị trí cố định `/opt/dbt-parse/profiles.yml`.
  - Cập nhật tài liệu comment: `platform-api` chứa dbt chỉ nhằm mục đích static parsing / syntax validation và trích xuất lineage qua `dbt parse`, không chạy ETL pipelines.

#### 2. Cấu hình Môi trường (`app/config.py`)
- Thêm trường cấu hình:
  ```python
  class Settings(BaseSettings):
      ...
      platform_dbt_parse: str = "strict"  # "strict" | "warn" | "off"
  ```

#### 3. Apply Hook & Lineage Extractor (`app/apply_engine.py`)
Quy trình thực thi trong `apply_plan`:

```mermaid
sequenceDiagram
    participant User as Client / API
    participant Apply as apply_plan()
    participant Dbt as dbt CLI (dbt parse)
    participant Store as Version Store

    User->>Apply: POST /api/apply (plan_id)
    Apply->>Apply: compile_workspace() -> compiled dict
    alt shutil.which("dbt") is None
        Apply->>Apply: Log warning, fallback warn (không fail)
    else dbt binary exists and platform_dbt_parse != "off"
        Apply->>Apply: Write compiled["dbt/*"] to temp scratch dir
        Apply->>Dbt: dbt parse --profiles-dir /opt/dbt-parse --target-path ...
        alt Parse Error & strict mode
            Dbt-->>Apply: Non-zero exit code + stderr/stdout
            Apply-->>User: 200 OK {"status": "failed", "reason": "invalid_bundle", "errors": [tail errors]}
        else Parse Success
            Dbt-->>Apply: target/manifest.json generated
            Apply->>Apply: extract_dbt_lineage(manifest.json)
            Apply->>Apply: compiled["dbt/lineage.json"] = json_content
        end
    end
    Apply->>Store: create_version(entries, compiled, apply_id)
    Apply->>Store: activate_version(apply_id)
    Apply-->>User: 200 OK {"status": "applied", "apply_id": apply_id}
```

- **Chi tiết Subprocess**:
  - `subprocess.run`:
    ```python
    subprocess.run(
        ["dbt", "parse", "--profiles-dir", "/opt/dbt-parse", "--target-path", str(target_path), "--log-path", str(scratch_path / "logs")],
        cwd=str(scratch_path),
        env={**os.environ, "DBT_PG_PASSWORD": "parse-only", "DBT_SEND_ANONYMOUS_USAGE_STATS": "false"},
        timeout=120,
        capture_output=True,
        text=True,
    )
    ```
  - **Capture Output**: Thu nhận cả `stdout` và `stderr`. Khi parse lỗi, lấy 20 dòng cuối cùng (tail) trả về trong `errors`.
  - **Auto-degrade**: Nếu `shutil.which("dbt") is None` (ví dụ chạy unit test / dev local mà chưa cài dbt), tự động chuyển sang chế độ `warn` (log warning, không ngắt apply).

- **Thuật toán trích xuất `extract_dbt_lineage(manifest: dict) -> dict`**:
  - Duyệt qua `manifest["nodes"]` và `manifest["sources"]`:
    - Bỏ qua các node có `resource_type == "test"`.
    - Với `model`:
      - `id`: `node["name"]`
      - `layer`: Lấy từ segment đầu của file path tương đối trong `models/` (ví dụ `models/intermediate/test.sql` ➔ `layer = "intermediate"`), fallback `"staging"`.
      - `resource_type`: `"model"`
      - `missing`: `False`
    - Với `source`:
      - `id`: `f"{node['source_name']}.{node['name']}"`
      - `layer`: `"raw"`
      - `resource_type`: `"source"`
      - `missing`: `False`
  - Trích xuất `edges`:
    - Với mỗi model node, duyệt qua `node.get("depends_on", {}).get("nodes", [])`:
      - Nếu parent là `source.<pkg>.<source_name>.<table_name>` ➔ parent_id = `f"{source_name}.{table_name}"`.
      - Nếu parent là `model.<pkg>.<model_name>` ➔ parent_id = `model_name`.
      - Bỏ qua các parent là `test.*` hoặc loại khác.
      - Thêm edge: `{"source": parent_id, "target": model_id}`.
  - Kết quả lưu vào `compiled["dbt/lineage.json"]`:
    ```json
    {
      "origin": "manifest",
      "nodes": [...],
      "edges": [...]
    }
    ```

#### 4. Phục vụ API (`GET /api/workspace/lineage` trong `app/api.py`)
- Kiểm tra xem file `current_link() / "build" / "dbt" / "lineage.json"` có tồn tại hay không:
  - Nếu tồn tại: Đọc và trả về trực tiếp (có `"origin": "manifest"`).
  - Nếu không tồn tại (fallback): Chạy hàm `build_lineage(models)` hiện tại và trả về kèm trường `"origin": "regex"`.

#### 5. Frontend UI Badge Nguồn Lineage
- **Vị trí**: `frontend/src/components/LineageGraph.tsx`
- Cập nhật `LineageData` type:
  ```typescript
  export type LineageData = {
    nodes: LineageNode[];
    edges: LineageEdge[];
    origin?: "manifest" | "regex";
  };
  ```
- Hiển thị badge trên thanh công cụ của Lineage Graph:
  - Khi `origin === "manifest"`: Badge xanh lá `● dbt manifest`.
  - Khi `origin === "regex"` hoặc preview: Badge xám/vàng `○ SQL scan (preview)`.

---

## 3. Kế hoạch Kiểm thử & Xác nhận (Verification Plan)

### Automated Tests
1. **Unit Tests (`backend/platform/tests/test_dbt_parse_lineage.py`)**:
   - Test `extract_dbt_lineage` với sample manifest dict (kiểm tra map source id, model layer, lọc bỏ test nodes).
   - Test `apply_plan` với mock `subprocess.run`:
     - Chế độ `strict` + parse thành công ➔ ghi file `build/dbt/lineage.json`.
     - Chế độ `strict` + parse thất bại ➔ trả về `{"status": "failed", "reason": "invalid_bundle", "errors": [...]}`.
     - Chế độ `warn` + parse thất bại ➔ ghi nhận log warning, apply vẫn thành công.
     - Chế độ `off` ➔ không gọi subprocess.
     - Thiếu `dbt` binary (`which("dbt") is None`) ➔ auto-degrade, apply thành công.
   - Test `GET /api/workspace/lineage`:
     - Trả về manifest lineage khi file `lineage.json` tồn tại (`origin: "manifest"`).
     - Fallback về regex scan khi không có file (`origin: "regex"`).
2. **Integration Test**:
   - Chạy test có đánh dấu `@pytest.mark.integration` chạy `dbt parse` thật nếu môi trường có sẵn dbt.
3. **Frontend Tests**:
   - `npm run typecheck`, `npm run lint`, `npm run build`.

### Manual / Browser E2E Tests
1. Chạy E2E Browser script `scripts/e2e_dbt_ui_test.mjs`:
   - Kiểm tra hiển thị badge `dbt manifest`.
   - Nhấp chọn node `raw.app_events_mysql` trên đồ thị ➔ xác nhận không có network call 404, editor hiển thị `-- raw source table — no model SQL`.
   - Nhấp chọn node `stg_app_events` ➔ hiển thị Definition SQL và Compiled SQL bình thường.
   - Chụp ảnh màn hình làm bằng chứng trực quan.
