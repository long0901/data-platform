# Implementation Plan: Tối Giản Hóa /dashboards Thành Single-View Dashboard Gallery

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Chuyển đổi toàn bộ trang `/dashboards` thành 1 màn hình Dashboard Gallery tối giản, trực quan, loại bỏ hoàn toàn hệ thống 3 tab và thông tin thừa thãi.

**Architecture:**
- Frontend (`frontend/src/app/dashboards/page.tsx`):
  - 1-screen Dashboard Gallery.
  - Header với badge `Metabase Live (:3020)` và nút `Open Metabase Studio ↗`.
  - Search bar + Category filter.
  - Grid card các Dashboard thực tế với deep-link mở trực tiếp Metabase + Card "+ Create New Dashboard".
- Build & Verification:
  - `npm --prefix frontend run build` kiểm tra TypeScript & compilation.
  - `docker compose build platform-web` & restart container.
  - Playwright E2E chụp ảnh thực tế cổng 3010.

---

### Task 1: Refactor `frontend/src/app/dashboards/page.tsx` Sang Single-View Gallery

**Files:**
- Modify: `frontend/src/app/dashboards/page.tsx`

- [ ] **Step 1: Xóa bỏ tabs và thông tin dư thừa (connection parameters, data mart table)**
- [ ] **Step 2: Xây dựng Header gọn gàng với status pill và nút launcher**
- [ ] **Step 3: Xây dựng thanh Search & Category Filter**
- [ ] **Step 4: Xây dựng Grid Cards trực quan cho Dashboards**
- [ ] **Step 5: Kiểm tra TypeScript & build với `npm --prefix frontend run build`**
- [ ] **Step 6: Commit thay đổi vào git**

---

### Task 2: Build & Khởi Động Container `platform-web`

- [ ] **Step 1: Build Docker image `platform-web`**
Run: `docker compose build platform-web`

- [ ] **Step 2: Khởi động lại container**
Run: `docker compose up -d --no-deps platform-web`

---

### Task 3: Kiểm Thử Playwright & Chụp Bằng Chứng Trực Quan (MANDATORY GATE)

**Files:**
- Modify: `frontend/scripts/verify_dashboards_portal.mjs`

- [ ] **Step 1: Cập nhật script Playwright chụp ảnh màn hình duy nhất của Dashboard Gallery**
- [ ] **Step 2: Chạy script và lưu ảnh vào `docs/e2e-evidence/` và artifact directory**
- [ ] **Step 3: Cập nhật Walkthrough và báo cáo người dùng**
