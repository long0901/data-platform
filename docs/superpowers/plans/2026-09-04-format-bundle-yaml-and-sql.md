# Format Bundle YAML & SQL Editor Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Chuẩn hóa toàn bộ 37 file cấu hình YAML trong Bundle sang Block YAML chuẩn (thụt lề rõ ràng, SQL đa dòng `sql: |` theo chuẩn SQL, không dùng inline dict/list), đồng thời cấu hình Monaco Editor hỗ trợ `wordWrap` và định dạng dễ đọc.

**Architecture:** Tạo công cụ chuẩn hóa YAML & SQL (`scripts/format_bundle_yaml.py`), chạy format và validate schema toàn bộ bundle `examples/retail_analytics_bundle/`, cập nhật cấu hình `MonacoYaml.tsx`, nạp qua Plan & Apply live, và kiểm thử trình duyệt chụp ảnh bằng chứng trực quan trên cả `/workspace` và `/dbt`.

**Tech Stack:** Python 3, PyYAML/ruamel.yaml, Next.js 16, Monaco Editor, Playwright.

## Global Constraints
- Bảo toàn 100% ngữ nghĩa dữ liệu, khóa logic (PK, FK, incremental_key, table, schema, schedule, notify).
- Câu truy vấn SQL dbt model phải là block scalar `sql: |` với thụt lề 2 spaces và các mệnh đề `SELECT`, `FROM`, `JOIN`, `WHERE`, `GROUP BY` được xuống dòng rõ ràng.
- Bật `wordWrap: "on"` trong `MonacoYaml.tsx`.
- Chụp ảnh màn hình bằng chứng trực quan sau khi hoàn tất (MANDATORY GATE).
- Commit local sau khi hoàn thành, KHÔNG push.

---

### Task 1: Cấu hình Monaco Editor (`frontend/src/components/MonacoYaml.tsx`)
**Files:**
- Modify: `frontend/src/components/MonacoYaml.tsx`

- [ ] **Step 1: Bật wordWrap và các tùy chọn hiển thị tối ưu**
```tsx
options={{
  readOnly: !onChange,
  minimap: { enabled: false },
  fontSize: 13,
  wordWrap: "on",
  tabSize: 2,
  scrollBeyondLastLine: false,
  folding: true,
  renderLineHighlight: "all",
  automaticLayout: true,
}}
```
- [ ] **Step 2: Typecheck frontend**
```bash
npm --prefix frontend run typecheck
```

---

### Task 2: Viết Script Chuẩn Hóa và Format Toàn Bộ Bundle YAML & SQL
**Files:**
- Create: `scripts/format_bundle_yaml.py`
- Modify: Tất cả 37 file trong `examples/retail_analytics_bundle/`

- [ ] **Step 1: Viết script `scripts/format_bundle_yaml.py`**
Script xử lý:
1. Ingestion (`kind: dlt_source`): `metadata` dạng block 2 dòng, `spec` dạng block đa dòng cho từng thuộc tính.
2. Transformation (`kind: dbt_model`):
   - `metadata` dạng block 2 dòng.
   - `spec`:
     - `sql: |` với SQL được format xuống dòng cho `select`, các cột (thụt lề), `from`, `join`, `where`, `group by`.
     - `tests` dạng block mapping và list rules.
     - `indexes` dạng block list các column.
3. Pipelines (`kind: dag`):
   - `dlt_sources` và `refresh_targets` dạng gạch đầu dòng YAML.
   - `notify` dạng block.
4. Dashboards (`kind: bi_dashboard`): Giữ nguyên định dạng chuẩn.

- [ ] **Step 2: Chạy script format và validate cú pháp**
```bash
python3 scripts/format_bundle_yaml.py
```

- [ ] **Step 3: Kiểm tra tính hợp lệ bằng schema validator của backend**
Đảm bảo tất cả 37 file YAML đều parse thành công mà không có bất kỳ lỗi syntax nào.

---

### Task 3: Apply Bundle Mới Vào Workspace Live & Rebuild Web
**Files:**
- Modify: `workspace/versions/.../bundle/`

- [ ] **Step 1: Đóng gói ZIP bundle mới và nạp qua API Plan/Apply**
```bash
python3 -c "import shutil; shutil.make_archive('/tmp/retail_analytics_bundle', 'zip', 'examples/retail_analytics_bundle')"
curl -s -X POST -H "X-API-Token: admin" -F "bundle=@/tmp/retail_analytics_bundle.zip" http://127.0.0.1:8010/api/plan
```
Verify: 0 errors. Sau đó gọi `/api/apply`.

- [ ] **Step 2: Rebuild Docker container `platform-web`**
```bash
docker compose up -d --build platform-web
```

---

### Task 4: Kiểm Thử Trình Duyệt Playwright & Chụp Ảnh Bằng Chứng (MANDATORY GATE)
**Files:**
- Create: `frontend/scripts/verify_formatted_yaml_ui.mjs`

- [ ] **Step 1: Chụp ảnh Monaco Editor trong Workspace Studio (`/workspace`)**
Mở file `transformation/dwh/fct_order_items.yaml`, chụp ảnh màn hình xác nhận YAML đẹp, thụt lề chuẩn, SQL nhiều dòng rõ ràng (`14_workspace_formatted_yaml_editor.png`).

- [ ] **Step 2: Chụp ảnh SQL Editor trong Transformation Studio (`/dbt`)**
Mở model `mart_regional_sales` tab SQL Editor, chụp ảnh màn hình xác nhận SQL xuống dòng chuẩn (`15_dbt_sql_editor_formatted.png`).

---

### Task 5: Git Commit Local & Báo Cáo Kết Quả
- [ ] **Step 1: Commit local**
```bash
git add .
git commit -m "feat(bundle): format all bundle yaml files with multi-line block sql and enhance monaco wordwrap"
```
- [ ] **Step 2: Cập nhật walkthrough.md và báo cáo người dùng.**
