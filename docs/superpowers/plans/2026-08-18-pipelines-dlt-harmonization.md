# Kế hoạch Thực hiện: Đồng bộ Giao diện Trang Pipelines (`/pipelines`) với Ingestion Hub (`/dlt`)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Nâng cấp trang danh sách Pipelines (`/pipelines`) đồng bộ hoàn toàn với cấu trúc trực quan của trang Ingestion Hub (`/dlt`): bổ sung hàng 4 thẻ KPI Metrics, thanh tìm kiếm `TableToolbar`, bọc bảng trong `SectionTableCard`, và sử dụng module tìm kiếm chung `search.ts`.

**Architecture:** Tạo `frontend/src/lib/search.ts` hỗ trợ lọc đa trường. Cập nhật `frontend/src/app/pipelines/page.tsx` để tính toán KPI tự động từ DAG records, DAG docs, Ingestion sources và Lineage dbt models, render 4 thẻ `StatCard`, thanh `TableToolbar` và `SectionTableCard`.

**Tech Stack:** Next.js 16 (React 19), TailwindCSS với semantic tokens, Playwright E2E automation.

## Global Constraints
- Không dùng arbitrary Tailwind values. Sử dụng token semantic trong `tailwind.config.ts`.
- Giữ nguyên toàn bộ logic điều khiển DAG (Trigger test run, Pause/Resume, Edit modal, Delete confirmation dialog).
- Bắt buộc kiểm thử trực quan bằng Browser CDP Playwright và nhúng ảnh chụp màn hình vào báo cáo nghiệm thu theo `AGENTS.md`.

---

### Task 1: Tạo Module Tiện ích Tìm kiếm Dùng Chung (`frontend/src/lib/search.ts`)

**Files:**
- Create: `frontend/src/lib/search.ts`

**Interfaces:**
- Produces:
  ```typescript
  export function filterItems<T>(
    items: T[],
    query: string,
    extractFields: (item: T) => (string | null | undefined)[]
  ): T[]
  ```

- [ ] **Step 1: Viết `frontend/src/lib/search.ts`**
  - Xử lý loại bỏ dấu tiếng Việt (nếu có), chuyển lowercase.
  - Tách từ khóa theo khoảng trắng và so khớp tất cả các token.

- [ ] **Step 2: Kiểm tra Lint và Typecheck**

```bash
cd frontend && npx tsc --noEmit && npx eslint src/lib/search.ts --quiet
```

- [ ] **Step 3: Commit Task 1**

```bash
git add frontend/src/lib/search.ts
git commit -m "feat(utils): add shared multi-field search filter utility"
```

---

### Task 2: Nâng Cấp Giao Diện Trang Pipelines (`frontend/src/app/pipelines/page.tsx`)

**Files:**
- Modify: `frontend/src/app/pipelines/page.tsx`

- [ ] **Step 1: Thêm logic tính toán 4 KPI Metrics**
  - `totalPipelines`: Số lượng pipeline (tính từ `dagDocs.length` hoặc `dags.length`).
  - `activePipelines`: Số lượng DAG có `is_paused === false`.
  - `totalSourcesAssigned`: Tổng số DLT source được gán vào các pipeline.
  - `totalDbtModels`: Tổng số dbt models downstream được trigger.

- [ ] **Step 2: Cập nhật JSX trong `PipelinesPage`**
  - Render hàng 4 `StatCard` (Total Pipelines, Active Pipelines, Sources Assigned, dbt Models Managed).
  - Tích hợp `TableToolbar` bên trong `SectionTableCard` với state `searchValue`.
  - Lọc danh sách pipelines qua `filterItems` từ `@/lib/search`.
  - Bọc bảng trong `SectionTableCard` với tiêu đề `Configured Orchestration Pipelines` và badge số lượng.

- [ ] **Step 3: Kiểm tra Typecheck và Lint**

```bash
cd frontend && npx tsc --noEmit && npx eslint src/app/pipelines/page.tsx --quiet
```

- [ ] **Step 4: Commit Task 2**

```bash
git add frontend/src/app/pipelines/page.tsx
git commit -m "feat(pipelines): harmonize pipelines list page layout with 4 KPI stat cards, search toolbar, and section table card"
```

---

### Task 3: Build Frontend, Rebuild Container & Kiểm Thử Trực Quan (MANDATORY CDP GATE)

**Files:**
- Modify: `scripts/e2e_pipeline_detail_verify.mjs`

- [ ] **Step 1: Cập nhật kịch bản test để kiểm tra Search và KPI Cards trên `/pipelines`**
  - Mở `/pipelines`, kiểm tra hiển thị 4 thẻ KPI.
  - Nhập từ khóa tìm kiếm `"demo"` vào thanh search $\rightarrow$ Chụp ảnh màn hình kết quả lọc.

- [ ] **Step 2: Build frontend & Rebuild Container `platform-web`**

```bash
cd frontend && npm run build
docker compose up -d --build platform-web
```

- [ ] **Step 3: Chạy Playwright E2E Verification**

```bash
node scripts/e2e_pipeline_detail_verify.mjs
```

- [ ] **Step 4: Commit Task 3, Cập nhật Walkthrough & Báo Cáo**

```bash
git add scripts/e2e_pipeline_detail_verify.mjs
git commit -m "test(e2e): verify harmonized pipelines page with KPI cards and search filter"
```
