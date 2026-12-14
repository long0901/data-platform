# Implementation Plan: Xóa Bỏ /dashboards & /assistant — Đặt Nút "Open Metabase ↗" Lên Header Top Bar

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Dọn dẹp triệt để 100% mã nguồn thừa liên quan đến `/dashboards` và `/assistant` (cả frontend, backend, test, mock users), dọn sạch Sidebar và đặt nút `[Open Metabase ↗]` cố định trên thanh Top Bar Header (`AppShell`).

**Architecture:**
- Frontend: Xóa `app/dashboards`, `app/assistant`, `components/ai`. Cập nhật `AppShell.tsx` thêm nút `Open Metabase ↗` bên phải logo. Cập nhật `SidebarNav.tsx` xóa section `AI & SERVING`. Dọn dẹp `lib/api.ts`.
- Backend: Xóa `app/bi/`, `app/ai/router.py`, `app/ai/service.py`, `app/ai/guardrails.py`. Cập nhật `app/main.py`. Xóa 3 file test không còn dùng.
- Giữ nguyên tuyệt đối: `vector_router.py`, `vector_service.py`, `providers.py`, `app/vectors/`.
- Verification: Pytest suite backend 100% pass, Next.js build clean, Docker container build & restart, Playwright E2E visual verification.

---

### Task 1: Dọn Dẹp Backend API & Tests

**Files:**
- Modify: `backend/platform/app/main.py`
- Delete: `backend/platform/app/bi/`
- Delete: `backend/platform/app/ai/router.py`
- Delete: `backend/platform/app/ai/service.py`
- Delete: `backend/platform/app/ai/guardrails.py`
- Delete: `backend/platform/tests/test_bi_router.py`
- Delete: `backend/platform/tests/test_ai_rls_security.py`
- Delete: `backend/platform/tests/test_ai_guardrails.py`

- [ ] **Step 1: Cập nhật `backend/platform/app/main.py`**
Xóa import và include của `ai_router` và `bi_router`.

- [ ] **Step 2: Xóa các file router, service và test không còn dùng**
```bash
rm -rf backend/platform/app/bi
rm -f backend/platform/app/ai/router.py backend/platform/app/ai/service.py backend/platform/app/ai/guardrails.py
rm -f backend/platform/tests/test_bi_router.py backend/platform/tests/test_ai_rls_security.py backend/platform/tests/test_ai_guardrails.py
```

- [ ] **Step 3: Chạy Pytest backend**
Run: `docker exec -e PYTHONPATH=/srv archetype-dp-platform-api-1 pytest tests/`
Expected: 100% tests pass.

- [ ] **Step 4: Commit thay đổi backend**
```bash
git add -u
git commit -m "chore(backend): remove legacy assistant and bi routers, services, and tests"
```

---

### Task 2: Dọn Dẹp Frontend & Đặt Nút "Open Metabase ↗" Lên Header

**Files:**
- Modify: `frontend/src/components/layout/AppShell.tsx`
- Modify: `frontend/src/components/SidebarNav.tsx`
- Modify: `frontend/src/lib/api.ts`
- Delete: `frontend/src/app/dashboards/`
- Delete: `frontend/src/app/assistant/`
- Delete: `frontend/src/components/ai/`
- Delete: `frontend/scripts/verify_dashboards_portal.mjs`

- [ ] **Step 1: Cập nhật `AppShell.tsx`**
Thêm nút `Open Metabase ↗` vào góc phải của `<header>`:
```tsx
<div className="flex items-center gap-3">
  <a
    href="http://localhost:3020"
    target="_blank"
    rel="noopener noreferrer"
    className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-text-primary hover:text-white bg-surface-light hover:bg-primary border border-border hover:border-primary rounded-lg transition-all shadow-sm group"
  >
    <BarChart3 size={14} className="text-primary group-hover:text-white transition-colors" />
    <span>Open Metabase</span>
    <ExternalLink size={12} className="opacity-70 group-hover:text-white transition-colors" />
  </a>
</div>
```

- [ ] **Step 2: Cập nhật `SidebarNav.tsx`**
Xóa toàn bộ section `AI & SERVING`.

- [ ] **Step 3: Cập nhật `lib/api.ts`**
Xóa `AIQueryRequest`, `AIQueryResponse`, `AIHistoryItem`, `apiAiQuery`, `apiAiSyncEmbeddings`, `apiAiGetHistory`.

- [ ] **Step 4: Xóa thư mục `app/dashboards`, `app/assistant`, `components/ai`**
```bash
rm -rf frontend/src/app/dashboards frontend/src/app/assistant frontend/src/components/ai frontend/scripts/verify_dashboards_portal.mjs
```

- [ ] **Step 5: Kiểm tra build TypeScript & Next.js**
Run: `npm --prefix frontend run build`
Expected: Exit code 0, không còn route `/dashboards` hay `/assistant`.

- [ ] **Step 6: Commit thay đổi frontend**
```bash
git add -A
git commit -m "feat(ui): add Open Metabase button to AppShell top bar, remove assistant and dashboards pages"
```

---

### Task 3: Build Container `platform-web` & Khởi Động Lại

- [ ] **Step 1: Build lại image Docker `platform-web`**
Run: `docker compose build platform-web`

- [ ] **Step 2: Khởi động lại container**
Run: `docker compose up -d --no-deps platform-web platform-api`
Expected: Tất cả container `healthy`.

---

### Task 4: Kiểm Thử Tự Động Playwright & Chụp Ảnh Bằng Chứng (MANDATORY GATE)

**Files:**
- Create: `frontend/scripts/verify_app_shell_header.mjs`

- [ ] **Step 1: Chạy Playwright kiểm tra nút "Open Metabase ↗" trên Header và Sidebar đã dọn sạch**
- [ ] **Step 2: Chụp ảnh màn hình lưu vào `docs/e2e-evidence/` và artifact directory**
- [ ] **Step 3: Cập nhật Walkthrough và báo cáo người dùng**
