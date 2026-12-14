# Workspace Tree Collapsed by Default & LocalStorage Persistence Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Thu gọn mặc định toàn bộ các nhóm trong cây thư mục Workspace Studio (`/workspace`), lưu và khôi phục trạng thái mở/đóng qua `localStorage`, đồng thời tự động bung nhóm khi tìm kiếm.

**Architecture:** Quản lý `expandedGroups` trong Next.js Client Component với default state là `false`, an toàn SSR hydration qua `useEffect`, tự động ghi vào `localStorage` khi click toggle, và hỗ trợ search auto-expand dynamic calculation.

**Tech Stack:** Next.js 16, React 19, Lucide React, Playwright, TailwindCSS.

## Global Constraints
- Tuân thủ cấu trúc thư mục mới: `pipelines`, `ingestion`, `transformation`, `seeds`, `vectors`, `dashboards`, `other`.
- LocalStorage key: `archetype_workspace_tree_expanded_groups`.
- Tự động kích hoạt kiểm thử trình duyệt Playwright và chụp ảnh màn hình bằng chứng sau khi sửa Frontend UI (MANDATORY GATE).
- Commit local sau khi hoàn tất, KHÔNG push.

---

### Task 1: Cập Nhật Trạng Thái Collapsed & LocalStorage Trong Frontend

**Files:**
- Modify: `frontend/src/app/workspace/page.tsx:170-185`, `frontend/src/app/workspace/page.tsx:220-230`, `frontend/src/app/workspace/page.tsx:470-750`
- Test: `frontend/scripts/verify_workspace_bi_dashboards_ui.mjs`

**Interfaces:**
- Consumes: `localStorage` browser API, `treeData` from `/api/workspace/tree`.
- Produces: `isGroupExpanded(groupKey: string): boolean`, persisted `archetype_workspace_tree_expanded_groups`.

- [ ] **Step 1: Khai báo DEFAULT_EXPANDED_GROUPS và hiệu chỉnh state trong `frontend/src/app/workspace/page.tsx`**
```tsx
const DEFAULT_EXPANDED_GROUPS: Record<string, boolean> = {
  pipelines: false,
  ingestion: false,
  transformation: false,
  seeds: false,
  vectors: false,
  dashboards: false,
  other: false,
};
const STORAGE_KEY_EXPANDED_GROUPS = "archetype_workspace_tree_expanded_groups";
```

- [ ] **Step 2: Thêm useEffect hydrate từ localStorage và hàm toggleGroup lưu localStorage**
```tsx
const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>(DEFAULT_EXPANDED_GROUPS);

useEffect(() => {
  try {
    const saved = localStorage.getItem(STORAGE_KEY_EXPANDED_GROUPS);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (typeof parsed === "object" && parsed !== null) {
        setExpandedGroups((prev) => ({ ...prev, ...parsed }));
      }
    }
  } catch {
    // Ignore storage parse errors
  }
}, []);

const toggleGroup = (key: string) => {
  setExpandedGroups((prev) => {
    const next = { ...prev, [key]: !prev[key] };
    try {
      localStorage.setItem(STORAGE_KEY_EXPANDED_GROUPS, JSON.stringify(next));
    } catch {
      // Ignore write errors
    }
    return next;
  });
};

const isGroupExpanded = (key: string, fileCount: number): boolean => {
  if (searchQuery.trim().length > 0 && fileCount > 0) {
    return true;
  }
  return Boolean(expandedGroups[key]);
};
```

- [ ] **Step 3: Cập nhật điều kiện render các nhóm trên cây thư mục JSX**
Thay thế `expandedGroups[key]` bằng `isGroupExpanded(key, groupedFiles[key].length)` trên tất cả 7 danh mục.

- [ ] **Step 4: Chạy Typecheck xác nhận không có lỗi TypeScript**
```bash
npm --prefix frontend run typecheck
```
Expected: code 0.

---

### Task 2: Cập Nhật Kịch Bản Playwright Kiểm Thử Đóng/Mở & LocalStorage

**Files:**
- Modify: `frontend/scripts/verify_workspace_bi_dashboards_ui.mjs`

- [ ] **Step 1: Viết test case xác minh trạng thái mặc định đóng**
Kiểm tra khi mới vào trang: các file items (như `retail_executive_studio.yaml`, `stg_categories.yaml`) chưa được hiển thị. Chụp ảnh `11_workspace_sidebar_all_collapsed.png`.

- [ ] **Step 2: Viết test case click mở nhóm DASHBOARDS**
Click vào header `DASHBOARDS`, xác minh file `retail_executive_studio.yaml` xuất hiện. Chụp ảnh `12_workspace_sidebar_dashboard_expanded.png`.

- [ ] **Step 3: Viết test case reload trang xác minh tính năng ghi nhớ LocalStorage**
Gọi `page.reload()`, chờ trang tải xong, kiểm tra `DASHBOARDS` vẫn ở trạng thái mở và các nhóm khác vẫn đóng.

- [ ] **Step 4: Viết test case tìm kiếm tự động bung nhóm**
Gõ `"master"` vào ô tìm kiếm, kiểm tra nhóm `PIPELINES` tự động bung ra hiển thị file khớp.

---

### Task 3: Rebuild Container `platform-web` và Chạy Kiểm Thử E2E Trình Duyệt

**Files:**
- Output: `docs/e2e-evidence/11_workspace_sidebar_all_collapsed.png`, `docs/e2e-evidence/12_workspace_sidebar_dashboard_expanded.png`

- [ ] **Step 1: Rebuild container `platform-web`**
```bash
docker compose up -d --build platform-web
```

- [ ] **Step 2: Chạy script kiểm thử Playwright**
```bash
node frontend/scripts/verify_workspace_bi_dashboards_ui.mjs
```

- [ ] **Step 3: Xác minh các ảnh chụp màn hình bằng chứng trực quan**

---

### Task 4: Git Commit Local & Báo Cáo Kết Quả
- [ ] **Step 1: Commit local các thay đổi**
```bash
git add frontend/src/app/workspace/page.tsx frontend/scripts/verify_workspace_bi_dashboards_ui.mjs docs/superpowers/plans/
git commit -m "feat(ui): collapse tree view groups by default with localStorage persistence and search auto-expand"
```
- [ ] **Step 2: Cập nhật walkthrough.md và báo cáo người dùng kèm hình ảnh.**
