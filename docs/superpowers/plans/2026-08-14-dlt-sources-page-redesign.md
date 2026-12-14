# Plan: Redesign Trang `/dlt` (Ingestion Sources) & Bộ UI Kit Dùng Chung

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Redesign trang `/dlt` (Ingestion Sources) theo layout chuẩn `bitex_refactor` (Stack 1 cột: PageHeader $\rightarrow$ 3 StatCards $\rightarrow$ SectionTableCard với Accordion data-table), đồng thời tạo bộ UI Kit dùng chung (`PageHeader`, `StatCard`, `SectionTableCard`, `TableToolbar`, `StatusBadge`).

**Architecture:** Next.js App Router, Tailwind CSS (Token-only, light-mode), Lucide React Icons, TanStack Query, Toast System.

**Tech Stack:** React 18, Next.js 14, TypeScript, Tailwind CSS.

## Global Constraints

- Tuân thủ nghiêm ngặt **Token-only rule**: KHÔNG dùng arbitrary hex trong mã nguồn TSX. Tất cả màu sắc định nghĩa trong `globals.css` và `tailwind.config.ts`.
- Giao diện tiếng Việt chuẩn mực, chuyên nghiệp.
- Không sửa đổi backend API, giữ nguyên contract `/api/workspace/sources` và `apiTriggerTestRun`.
- Thao tác kiểm thử giao diện Web UI bắt buộc dùng CDP / Playwright browser simulation và chụp ảnh màn hình làm bằng chứng.
- Commit local sau mỗi task.

---

### Task 1: Bổ sung Design Tokens vào `globals.css` & `tailwind.config.ts`

**Files:**
- Modify: `frontend/src/app/globals.css`
- Modify: `frontend/tailwind.config.ts`

**Interfaces:**
- Produces: CSS variables & Tailwind utility classes cho UI kit mới

- [ ] **Step 1: Thêm CSS variables vào `globals.css`**

Thêm các tokens:
- `--color-surface-hover: #F9FAFB`
- `--color-surface-light: #F3F4F6`
- `--color-border-subtle: #F1F5F9`
- `--color-success-light: #ECFDF5`
- `--color-success-border: #A7F3D0`
- `--color-danger-light: #FEF2F2`
- `--color-danger-border: #FECACA`
- `--color-warning-light: #FEF3C7`
- `--color-warning-border: #FDE68A`
- `--color-code-bg: #0d1117`
- `--color-code-fg: #e6edf3`
- `--shadow-card: 0 1px 3px 0 rgb(0 0 0 / 0.1), 0 1px 2px -1px rgb(0 0 0 / 0.1)`

- [ ] **Step 2: Cập nhật `tailwind.config.ts`**

Map các biến CSS vào `theme.extend`:
- `colors`: `surface-hover`, `surface-light`, `border-subtle`, `success.light`, `success.border`, `danger.light`, `danger.border`, `warning.light`, `warning.border`, `code.bg`, `code.fg`
- `boxShadow`: `card`

- [ ] **Step 3: Verify TypeScript / Lint**

Run:
```bash
cd frontend && npm run typecheck
```

- [ ] **Step 4: Commit**

```bash
git add frontend/src/app/globals.css frontend/tailwind.config.ts
git commit -m "feat(ui): add surface, badge, code block, and card shadow design tokens"
```

---

### Task 2: Xây dựng Bộ UI Kit Dùng Chung (`PageHeader`, `StatCard`, `SectionTableCard`, `TableToolbar`, `StatusBadge`)

**Files:**
- Create: `frontend/src/components/ui/PageHeader.tsx`
- Create: `frontend/src/components/ui/StatCard.tsx`
- Create: `frontend/src/components/ui/SectionTableCard.tsx`
- Create: `frontend/src/components/ui/TableToolbar.tsx`
- Create: `frontend/src/components/ui/StatusBadge.tsx`

**Interfaces:**
- Consumes: Design tokens
- Produces: Reusable UI Kit components for all platform pages

- [ ] **Step 1: Tạo `PageHeader.tsx`**

Hỗ trợ `title`, `subtitle`, `action` slot.

- [ ] **Step 2: Tạo `StatCard.tsx`**

Hỗ trợ `title`, `value`, `icon`, `variant: "total" | "active" | "error" | "warning"`.

- [ ] **Step 3: Tạo `SectionTableCard.tsx`**

Hỗ trợ `title`, `count`, `toolbar` slot, `children` (table body).

- [ ] **Step 4: Tạo `TableToolbar.tsx`**

Hỗ trợ search input (`Search` icon) + `onRefresh` button (`RefreshCw` icon with spinning state).

- [ ] **Step 5: Tạo `StatusBadge.tsx`**

Hỗ trợ `status: "success" | "warning" | "danger" | "info" | "default"` kèm dot indicator.

- [ ] **Step 6: Verify Typecheck & Lint**

Run:
```bash
cd frontend && npm run lint && npm run typecheck
```

- [ ] **Step 7: Commit**

```bash
git add frontend/src/components/ui/PageHeader.tsx frontend/src/components/ui/StatCard.tsx frontend/src/components/ui/SectionTableCard.tsx frontend/src/components/ui/TableToolbar.tsx frontend/src/components/ui/StatusBadge.tsx
git commit -m "feat(ui): create reusable UI kit (PageHeader, StatCard, SectionTableCard, TableToolbar, StatusBadge)"
```

---

### Task 3: Redesign Trang `/dlt` (Ingestion Sources)

**Files:**
- Modify: `frontend/src/app/dlt/page.tsx`

**Interfaces:**
- Consumes: UI Kit, `/api/workspace/sources`, `apiTriggerTestRun`, `RunTerminal`, `useToast`
- Produces: Modern Ingestion Sources management page

- [ ] **Step 1: Viết lại `dlt/page.tsx`**

Triển khai cấu trúc:
1. `PageHeader`: Tiêu đề "dlt — Ingestion Sources" + subtitle + Quick Action Link to `/workspace`.
2. 3 `StatCards`: TỔNG SOURCES, PIPELINES, TEST RUN.
3. `SectionTableCard`: Chứa `TableToolbar` và Accordion Data Table.
4. Bảng các cột: `Source`, `Pipeline`, `Path`, `Status`, `Actions` (Test Run button).
5. Expanded Row: Spec viewer với dark `<pre>` block + `RunTerminal` inline khi source đang chạy.
6. Error handling qua `useToast`.
7. Empty state tinh tế khi chưa có source.

- [ ] **Step 2: Verify Typecheck & Lint**

Run:
```bash
cd frontend && npm run lint && npm run typecheck
```

- [ ] **Step 3: Commit**

```bash
git add frontend/src/app/dlt/page.tsx
git commit -m "feat(dlt): redesign ingestion sources page with statcards and accordion table"
```

---

### Task 4: Kiểm thử Tích hợp & Real User Simulation (CDP Browser Verification)

**Files:**
- Create: Scratch CDP script

**Interfaces:**
- Consumes: Running `platform-web` on port 3010
- Produces: Screenshot evidence of interaction flows

- [ ] **Step 1: Chạy CDP browser simulation**

Mô phỏng:
- Truy cập `http://localhost:3010/dlt`.
- Verify PageHeader & 3 StatCards.
- Test search filtering trên `TableToolbar`.
- Test click row mở rộng Accordion Spec.
- Test click nút "Test Run".
- Chụp ảnh màn hình lưu vào artifacts.

- [ ] **Step 2: Rebuild `platform-web` container**

Run:
```bash
docker compose up -d --build platform-web
```
Expected: Container khởi động thành công và healthy.
