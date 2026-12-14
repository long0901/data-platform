# Chuẩn Hoá Sidebar Toàn Hệ Thống Theo Chuẩn Postgres Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Đồng bộ hóa 100% giao diện Sidebar của **Pipelines Studio** (`pipelines/page.tsx`) và **dlt Ingestion** (`IngestionSidebar.tsx`) theo đúng Design Tokens, typography (`font-sans text-13`), padding (`py-1.5`), độ rộng (`w-tree-panel = 260px`), cấu trúc header 2 tầng và màu sắc chuẩn mực đã được hoàn thiện ở trang Postgres (`SchemaTree.tsx`).

**Architecture:** Áp dụng trực tiếp các token cốt lõi từ `globals.css` và `tailwind.config.ts`: chuyển `w-80` (320px) sang `w-tree-panel` (260px); thay đổi typography tên DAG / Source từ `font-mono text-xs font-semibold` sang `font-sans text-13 text-text-primary`; đưa padding dòng từ `px-3 py-2.5` về `py-1.5 pl-3 pr-2` và thu nhỏ khoảng cách status dots (`mt-1 pl-5.5`), giúp giảm chiều cao hàng từ ~54px xuống ~36px; tách cấu trúc Header thành 2 tầng chuẩn (Title + Refresh ở trên, Section Subheader + `+ New` ở dưới).

**Tech Stack:** Next.js 16 (App Router), React 19, TailwindCSS, Lucide React, TypeScript.

**Spec:** Brainstorming Phương án 1 đã thống nhất trực tiếp cùng người dùng.

## Global Constraints

- Tuân thủ quy tắc `AGENTS.md`: Trả lời bằng tiếng Việt, tên hàm/file/class giữ tiếng Anh; commit local sau mỗi task hoàn thành, không push; tự động kích hoạt kiểm thử trình duyệt CDP/Browser Automation chụp ảnh màn hình xác minh giao diện.
- Giữ nguyên các chức năng tương tác hiện có: trigger run, toggle accordion, mở Run Drawer/Terminal, lọc search query, deep link Airflow UI.
- Không thay đổi logic state hay backend API endpoints.

---

### Task 1: Chuẩn hoá Sidebar Pipelines Studio (`frontend/src/app/pipelines/page.tsx`)

**Files:**
- Modify: `frontend/src/app/pipelines/page.tsx` (vùng sidebar dòng 838 đến 1188)

**Interfaces:**
- Consumes: Design tokens `w-tree-panel`, `text-13`, `text-text-primary`, `text-primary`, `bg-primary-light`, `border-primary`
- Produces: Sidebar Pipelines Studio có kích thước 260px, font chữ sans-serif 13px, header 2 tầng và danh sách DAG gọn gàng.

- [ ] **Step 1: Cập nhật Aside Container và Search Box**
  Đổi thẻ `<aside className="w-80 ...">` thành:
  ```tsx
  <aside className="w-tree-panel shrink-0 border-r border-border bg-surface flex flex-col h-screen-minus-topbar select-none">
  ```
  Giữ nguyên search input với class `text-13 bg-bg-app border-border`.

- [ ] **Step 2: Cập nhật Header thành cấu trúc 2 tầng chuẩn Postgres**
  Tách hàng header đơn hiện tại thành 2 hàng:
  - Hàng 1 (Title + Refresh):
    ```tsx
    <div className="flex items-center justify-between">
      <div className="flex items-center gap-2">
        <Network size={18} className="text-primary shrink-0" aria-hidden="true" />
        <span className="text-sm font-semibold text-text-primary">Pipelines Studio</span>
      </div>
      <button
        type="button"
        onClick={handleRefresh}
        aria-label="Refresh"
        className="flex size-6 items-center justify-center rounded p-1 text-text-secondary hover:bg-bg hover:text-text-primary transition-colors cursor-pointer"
      >
        <RefreshCw size={14} className={dagsLoading ? "animate-spin" : ""} aria-hidden="true" />
      </button>
    </div>
    ```
  - Hàng 2 (Subheader PIPELINES + New Action):
    ```tsx
    <div className="mb-1.5 flex items-center justify-between border-b border-border px-2 pb-2">
      <span className="text-2xs font-bold uppercase tracking-wider text-text-secondary">
        PIPELINES
      </span>
      <button
        type="button"
        onClick={() => {
          setEditingDoc(null);
          setBuilderOpen(true);
        }}
        className="flex items-center gap-1 text-xs font-medium text-text-secondary hover:text-primary transition-colors cursor-pointer"
      >
        <Plus size={16} aria-hidden="true" />
        <span>New</span>
      </button>
    </div>
    ```

- [ ] **Step 3: Cập nhật Item DAG trong các nhóm ACTIVE và PAUSED**
  Đổi từ padding dày và font-mono sang layout gọn gàng chuẩn Postgres:
  ```tsx
  <li key={item.dagId}>
    <div
      className={`group flex flex-col justify-center rounded-md border-l-2 py-1.5 pl-3 pr-2 transition-colors ${
        isSelected
          ? "border-primary bg-primary-light font-semibold text-primary"
          : "border-transparent text-text-primary hover:bg-bg"
      }`}
    >
      <button
        type="button"
        onClick={() => setSelectedDagId(item.dagId)}
        className="flex w-full items-center gap-2 truncate text-left focus-visible:outline-none cursor-pointer"
        title={item.dagId}
      >
        <Network
          size={14}
          className={`shrink-0 ${isSelected ? "text-primary" : "text-text-secondary"}`}
          aria-hidden="true"
        />
        <span
          className={`truncate text-13 font-normal ${
            isSelected ? "font-semibold text-primary" : "text-text-primary"
          }`}
        >
          {item.dagId}
        </span>
      </button>
      <div className="mt-1 pl-5.5 flex items-center">
        <StatusHistoryDots
          runs={runsByDagId.get(item.dagId) || []}
          limit={8}
          size="sm"
          onSelectRun={(runId) => {
            setSidePanel({
              type: "logs",
              runId,
              activeTask: "",
            });
          }}
        />
      </div>
    </div>
  </li>
  ```

- [ ] **Step 4: Cập nhật Run History timeline ở footer sidebar**
  Điều chỉnh padding timeline list cho vừa vặn với chiều ngang 260px:
  - Font tên DAG trong timeline item: `font-sans text-xs font-medium text-text-primary` (selected: `font-semibold text-primary`).
  - Giảm padding item xuống `px-2 py-1.5`.

- [ ] **Step 5: Kiểm tra build TypeScript**
  Chạy lệnh `npm run build` trong `frontend/` để đảm bảo không có lỗi type hoặc cú pháp.

- [ ] **Step 6: Commit local**
  ```bash
  git commit -m "style(pipelines): standardize sidebar with postgres design tokens and w-tree-panel"
  ```

---

### Task 2: Chuẩn hoá Sidebar Database Sources (`frontend/src/components/dlt/IngestionSidebar.tsx`)

**Files:**
- Modify: `frontend/src/components/dlt/IngestionSidebar.tsx`

**Interfaces:**
- Consumes: Design tokens `w-tree-panel`, `text-13`, `text-text-primary`, `text-primary`, `bg-primary-light`
- Produces: Sidebar Database Sources đồng bộ 260px và typography như Postgres / Pipelines.

- [ ] **Step 1: Cập nhật Aside Container**
  Đổi `<aside className="w-80 ...">` thành:
  ```tsx
  <aside className="w-tree-panel shrink-0 border-r border-border bg-surface flex flex-col h-screen-minus-topbar select-none">
  ```

- [ ] **Step 2: Cập nhật Header cấu trúc 2 tầng chuẩn**
  - Hàng 1 (Title + Count + Refresh):
    ```tsx
    <div className="flex items-center justify-between">
      <div className="flex items-center gap-2">
        <FolderInput size={18} className="text-primary shrink-0" aria-hidden="true" />
        <span className="text-sm font-semibold text-text-primary">Database Sources</span>
        <span className="text-3xs font-mono px-1.5 py-0.5 rounded bg-bg text-text-secondary border border-border">
          {totalSourcesCount}
        </span>
      </div>
      <button
        type="button"
        onClick={onRefresh}
        aria-label="Refresh"
        className="flex size-6 items-center justify-center rounded p-1 text-text-secondary hover:bg-bg hover:text-text-primary transition-colors cursor-pointer"
      >
        <RefreshCw size={14} className={isLoading ? "animate-spin" : ""} aria-hidden="true" />
      </button>
    </div>
    ```
  - Hàng 2 (Subheader CONNECTIONS + New Source Action):
    ```tsx
    <div className="mb-1.5 flex items-center justify-between border-b border-border px-2 pb-2">
      <span className="text-2xs font-bold uppercase tracking-wider text-text-secondary">
        CONNECTIONS
      </span>
      <button
        type="button"
        onClick={onNewSource}
        className="flex items-center gap-1 text-xs font-medium text-text-secondary hover:text-primary transition-colors cursor-pointer"
      >
        <Plus size={16} aria-hidden="true" />
        <span>New</span>
      </button>
    </div>
    ```

- [ ] **Step 3: Cập nhật Source Item trong các nhóm Connection**
  Đổi sang layout và typography chuẩn `text-13`:
  ```tsx
  <li key={source.name}>
    <div
      className={`group flex flex-col justify-center rounded-md border-l-2 py-1.5 pl-3 pr-2 transition-colors ${
        isSelected
          ? "border-primary bg-primary-light font-semibold text-primary"
          : "border-transparent text-text-primary hover:bg-bg"
      }`}
    >
      <button
        type="button"
        onClick={() => onSelectSource(source.name)}
        className="flex w-full items-center gap-2 truncate text-left focus-visible:outline-none cursor-pointer"
        title={`Source Identifier: ${source.name}\nSource Table: ${source.table}\nTarget Table: raw.${source.dest_table}`}
      >
        <TableIcon
          size={14}
          className={`shrink-0 ${isSelected ? "text-primary" : "text-text-secondary"}`}
          aria-hidden="true"
        />
        <span
          className={`truncate text-13 font-normal ${
            isSelected ? "font-semibold text-primary" : "text-text-primary"
          }`}
        >
          {source.name}
        </span>
      </button>
      <div className="mt-1 pl-5.5 flex items-center">
        <StatusHistoryDots
          runs={sourceRuns}
          limit={8}
          size="sm"
          onSelectRun={(runId) => {
            const pool = allRuns || recentRuns || [];
            const targetRun = pool.find((r) => r.dag_run_id === runId);
            const dagId = targetRun?.dag_id || source.dag_id || "adhoc_ingest";
            const isAdhoc = dagId === "adhoc_ingest";
            const taskId = isAdhoc ? "dlt_ingest" : `dlt_${source.name}`;
            onOpenRunDrawer?.({ dagId, dagRunId: runId, taskId });
          }}
        />
      </div>
    </div>
  </li>
  ```

- [ ] **Step 4: Kiểm tra build TypeScript**
  Chạy lệnh `npm run build` trong `frontend/`.

- [ ] **Step 5: Commit local**
  ```bash
  git commit -m "style(dlt): standardize ingestion sidebar with postgres design tokens"
  ```

---

### Task 3: Xác minh Trực quan với Browser Automation (MANDATORY GATE)

**Files:**
- Visual Testing & Screenshots

- [ ] **Step 1: Khởi động Browser Automation truy cập `http://localhost:3010/postgres`**
  Chụp ảnh màn hình thanh bên Postgres làm mốc chuẩn.

- [ ] **Step 2: Truy cập `http://localhost:3010/pipelines`**
  Tương tác: click chọn 1 pipeline (`retail_ingest_master_daily`), click accordion, kiểm tra độ rộng và font chữ `text-13`. Chụp ảnh màn hình.

- [ ] **Step 3: Truy cập `http://localhost:3010/dlt`**
  Kiểm tra thanh bên Database Sources, click chọn source. Chụp ảnh màn hình.

- [ ] **Step 4: So sánh trực tiếp side-by-side**
  Xác nhận chiều rộng 260px đồng nhất trên cả 3 trang, không còn bị giật layout khi chuyển tab, typography và màu sắc đồng bộ hoàn hảo.

---

## Verification Plan

### Automated Tests
- `npm run build` trong thư mục `frontend/` kiểm tra không có lỗi cú pháp hoặc TypeScript.

### Manual / Browser Verification
- Sử dụng subagent browser automation chụp ảnh so sánh thực tế cả 3 trang: Postgres, Pipelines Studio, dlt Ingestion.
