# Source/Destination Form Layout & Dynamic Primary Key Loading Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Cấu trúc lại giao diện modal Create Ingestion Source thành 2 khối trực quan: **1. Source Configuration (Nguồn dữ liệu)** và **2. Destination Configuration (Đích nạp DWH)**; đơn giản hóa các trường Source thành ô nhập Text chuẩn và tự động nạp danh sách cột từ schema `raw` vào dropdown Primary Key khi chọn bảng đích.

**Architecture:**
- Frontend: Cập nhật `SourceFormModal.tsx`:
  - Khối 1 (Source): `Connection Name`, `Source Table Name` (`<Input>`), `Source Schema` (`<Input>`), `Incremental Column` (`<Input>`).
  - Khối 2 (Destination): `Destination Schema` (`raw` cố định), `RAW Destination Table` (`SelectWithCustom`), `Write Disposition`, `Primary Key` (`SelectWithCustom` tự động query `pgColumns("raw", destTable)`).

**Tech Stack:** React 19, TypeScript, Next.js 16, Tailwind CSS, pgApi, Playwright / CDP Browser Automation.

## Global Constraints

- Không dùng thư viện UI ngoài hệ thống design system hiện có.
- Frontend build chạy với `npm --prefix frontend run build`.
- BẮT BUỘC chụp ảnh màn hình (Screenshot) qua CDP / Browser Automation làm bằng chứng sau khi hoàn thành code UI.
- Giữ nguyên convention commit, KHÔNG git push.

---

### Task 1: Cập nhật `SourceFormModal.tsx` với Bố cục Source/Dest & Dynamic PK Loading

**Files:**
- Modify: `frontend/src/components/ui/SourceFormModal.tsx`

**Interfaces:**
- Consumes: `pgColumns("raw", destTable)` từ `frontend/src/lib/pgApi.ts`
- Produces: Giao diện phân khối rõ ràng và danh sách cột thực tế trong dropdown Primary Key.

- [ ] **Step 1: Thêm state và effect load columns cho `destTable`**

Trong `SourceFormModalContent`:
- Thêm state `rawTableColumns: PgColumn[]`.
- `useEffect` lắng nghe `destTable`: Khi `destTable` thay đổi và có giá trị, gọi `pgColumns("raw", destTable)` để cập nhật `rawTableColumns`. Nếu lỗi hoặc bảng chưa tồn tại trong `raw`, reset về `[]`.
- `pkOptions`: Nếu `rawTableColumns.length > 0`, map thành `{ label: `${col.name} (${col.data_type})${col.is_primary_key ? " ★ PK" : ""}`, value: col.name }` cùng các option phụ (`${firstCol}, _legal_entity`). Nếu `rawTableColumns.length === 0`, fallback về danh sách mẫu (`id`, `id, _legal_entity`, `id, tenant_id`).

- [ ] **Step 2: Đổi các trường phía Source về `<Input>` chuẩn**

- `Source Table Name`: `<Input>`
- `Source Schema`: `<Input>`
- `Incremental Column`: `<Input>`

- [ ] **Step 3: Tổ chức lại 2 khối Section Cards (Source vs Destination)**

- Khối 1: Header **Source Configuration** với icon Database/Layers/Filesheet.
- Khối 2: Header **Destination Configuration (PostgreSQL DWH)** với trường `Destination Schema` (hiển thị `raw (Warehouse Ingestion Schema)`) + `RAW Destination Table` + `Write Disposition` + `Primary Key`.

- [ ] **Step 4: Kiểm tra build TypeScript / Frontend**

Chạy lệnh: `npm --prefix frontend run build`
Kết quả mong đợi: Build thành công không có lỗi type error.

- [ ] **Step 5: Commit task 1**

```bash
git add frontend/src/components/ui/SourceFormModal.tsx
git commit -m "feat(ui): organize source/dest sections and dynamically load table columns for primary key"
```

---

### Task 2: Rebuild Container, Browser Automation Test & Visual Evidence

**Files:**
- Test: `scripts/e2e_source_combobox_test.mjs`

- [ ] **Step 1: Rebuild container `platform-web`**

```bash
docker compose build platform-web && docker compose up -d --no-deps platform-web
```

- [ ] **Step 2: Chạy kiểm thử Playwright / CDP và chụp ảnh màn hình**

Cập nhật và chạy script test:
- Mở modal Create Ingestion Source trên `http://localhost:3010/dlt`.
- Kiểm tra 2 khối Source & Destination rõ ràng.
- Chọn bảng có sẵn trong RAW Destination Table (ví dụ `app_events_mysql` hoặc `sales_csv`) và xác nhận dropdown Primary Key tự động load danh sách cột thực tế của bảng đó.
- Lưu ảnh màn hình vào artifact `/home/cthuy/.gemini/antigravity-ide/brain/57368f76-94b3-4ba9-a3b9-4dee55cd8b29/source_dest_layout_evidence.png`.

- [ ] **Step 3: Chạy toàn bộ backend test suite**

```bash
PYTHONPATH=backend/platform backend/platform/.venv/bin/pytest backend/platform/tests/
```

- [ ] **Step 4: Cập nhật walkthrough.md với bằng chứng trực quan**
