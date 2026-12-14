# Kế hoạch Thực hiện: Tạo Component Dùng Chung `ExecutionRunsDrawer` cho Pipeline & DLT Detail Pages

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Trích xuất toàn bộ logic và giao diện Slide-Over Drawer (gồm Live Terminal Logs, dbt Results, Task Tabs, phím Escape, Backdrop) thành một component dùng chung duy nhất `ExecutionRunsDrawer.tsx`, sau đó tích hợp vào cả 2 trang `pipelines/[dag]/page.tsx` và `dlt/[source]/page.tsx`.

**Architecture:** Tạo `frontend/src/components/ExecutionRunsDrawer.tsx` nhận các props linh hoạt (`dagId`, `runId`, `tasks`, `initialType`, `isIngestionOnly`, `onClose`, `isOpen`), tải và cache kết quả dbt model qua `apiRunDbtResults`, render `RunTerminal` full-height.

**Tech Stack:** Next.js 16 (React 19), TailwindCSS với semantic tokens, Playwright E2E automation.

## Global Constraints
- Tuân thủ DRY: không duplicate code Drawer, dbt results table hoặc Escape key handlers giữa 2 trang.
- Đảm bảo WCAG 2.2 touch target tối thiểu 24px/40px cho các nút bấm trong Drawer.
- Bắt buộc kiểm thử trực quan trên cả 2 trang và nhúng ảnh chụp màn hình vào báo cáo nghiệm thu theo `AGENTS.md`.

---

### Task 1: Tạo Component Dùng Chung `frontend/src/components/ExecutionRunsDrawer.tsx`

**Files:**
- Create: `frontend/src/components/ExecutionRunsDrawer.tsx`

**Interfaces:**
- Produces:
  ```typescript
  export interface ExecutionRunsDrawerProps {
    isOpen: boolean;
    onClose: () => void;
    dagId: string;
    runId: string;
    initialType?: "logs" | "dbt";
    activeTask?: string;
    tasks?: string[];
    isIngestionOnly?: boolean;
    state?: string;
  }
  export default function ExecutionRunsDrawer(props: ExecutionRunsDrawerProps): JSX.Element | null
  ```

- [ ] **Step 1: Viết `ExecutionRunsDrawer.tsx`**
  - Quản lý state tab nội bộ (`logs` vs `dbt`).
  - Quản lý `activeTask` khi người dùng chuyển tab task.
  - Tích hợp `DbtRunResultsDetail` và `RunTerminal` full height.
  - Xử lý sự kiện bàn phím phím `Escape` để đóng drawer.

- [ ] **Step 2: Kiểm tra Lint và Typecheck**

```bash
cd frontend && npx tsc --noEmit && npx eslint src/components/ExecutionRunsDrawer.tsx
```

- [ ] **Step 3: Commit Task 1**

```bash
git add frontend/src/components/ExecutionRunsDrawer.tsx
git commit -m "feat(components): add shared ExecutionRunsDrawer component for pipeline and dlt details"
```

---

### Task 2: Tái Cấu Trúc `pipelines/[dag]/page.tsx` và `dlt/[source]/page.tsx` Sử Dụng `ExecutionRunsDrawer`

**Files:**
- Modify: `frontend/src/app/pipelines/[dag]/page.tsx`
- Modify: `frontend/src/app/dlt/[source]/page.tsx`

- [ ] **Step 1: Refactor `pipelines/[dag]/page.tsx`**
  - Xóa component inline `DbtRunResultsDetail` và khối Drawer markup thủ công.
  - Sử dụng `<ExecutionRunsDrawer>` với `sidePanel` state.

- [ ] **Step 2: Refactor `dlt/[source]/page.tsx`**
  - Xóa `dbtPanel` và `activeRun` inline section cũ dưới đáy bảng.
  - Thêm state `drawerState: { isOpen: boolean; runId: string; type: "logs" | "dbt" } | null`.
  - Cập nhật bảng "Airflow Task Execution History" với 2 nút **dbt Models** và **View Logs** kích hoạt `drawerState`.
  - Nhúng `<ExecutionRunsDrawer>` ở cuối trang.

- [ ] **Step 3: Kiểm tra Typecheck và Lint trên cả 2 trang**

```bash
cd frontend && npx tsc --noEmit && npx eslint src/app/pipelines/[dag]/page.tsx src/app/dlt/[source]/page.tsx --quiet
```

- [ ] **Step 4: Commit Task 2**

```bash
git add frontend/src/app/pipelines/[dag]/page.tsx frontend/src/app/dlt/[source]/page.tsx
git commit -m "refactor(views): use shared ExecutionRunsDrawer across pipeline and dlt source detail pages"
```

---

### Task 3: Cập nhật Kịch bản Test E2E, Rebuild Container & Kiểm Thử Trực Quan (MANDATORY CDP GATE)

**Files:**
- Modify: `scripts/e2e_pipeline_detail_verify.mjs`
- Create: `scripts/e2e_dlt_detail_verify.mjs`

- [ ] **Step 1: Tạo kịch bản kiểm thử E2E cho DLT Source Detail (`scripts/e2e_dlt_detail_verify.mjs`)**
  - Mở `/dlt`, bấm vào source đầu tiên (`customers_src`).
  - Bấm nút **View Logs** trong bảng Airflow Task Execution History $\rightarrow$ Chụp ảnh Drawer mở lên với Light Console.
  - Bấm nút **dbt Models** $\rightarrow$ Chụp ảnh Drawer chuyển sang tab dbt.
  - Bấm nút **✕** hoặc nhấn Escape $\rightarrow$ Chụp ảnh Drawer đóng lại.

- [ ] **Step 2: Build frontend & Rebuild Container `platform-web`**

```bash
cd frontend && npm run build
docker compose up -d --build platform-web
```

- [ ] **Step 3: Chạy cả 2 bài test E2E Playwright**

```bash
node scripts/e2e_pipeline_detail_verify.mjs
node scripts/e2e_dlt_detail_verify.mjs
```

- [ ] **Step 4: Commit Task 3, Cập nhật Walkthrough & Báo Cáo**

```bash
git add scripts/e2e_dlt_detail_verify.mjs scripts/e2e_pipeline_detail_verify.mjs
git commit -m "test(e2e): verify shared ExecutionRunsDrawer across pipeline and dlt detail pages"
```
