# Chuẩn Hóa Kiến Trúc RAW -> STAGING Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Chuẩn hóa và gia cố toàn diện tầng STAGING (9 models) đọc từ RAW (9 tables): áp dụng triệt để whitespace trimming, bổ sung cột kiểm toán `created_at`, chuẩn hóa timestamp không timezone, bọc coalesce an toàn và tăng cường bộ tests ràng buộc miền giá trị.

**Architecture:** Staging layer là First Line of Defense: toàn bộ chuỗi text và mã khóa được TRIM(); các trường tiền tệ/cờ được COALESCE(); bổ sung created_at cho các bảng giao dịch OMS; thêm domain tests (rating 1-5, not_null trên toàn bộ các cột cốt lõi).

**Tech Stack:** dbt-core 1.11, PostgreSQL 18, Docker, Playwright.

**Spec:** `docs/superpowers/specs/2026-09-08-raw-to-staging-architecture-refinement-design.md`

## Global Constraints
- Giữ nguyên cấu trúc 4 layer: `raw` -> `staging` -> `dwh` -> `mart`.
- Giữ nguyên 5 core marts, không breaking các bảng downstream.
- Mọi thay đổi model trong bundle đều apply qua Platform API.
- Không push git remote (chỉ commit local).
- Agent phải tự mở ảnh chụp màn hình (visual self-review qua tool `view_file`) kiểm tra trước khi báo cáo hoàn thành.

---

### Task 1: Dọn Dẹp Bảng Tàn Dư Trong Schema RAW

**Files:**
- Database DDL: `DROP TABLE IF EXISTS raw.preview_test CASCADE;`

- [ ] **Step 1: Thực thi lệnh drop bảng `raw.preview_test`**
- [ ] **Step 2: Kiểm tra lại schema `raw` sạch sẽ**

---

### Task 2: Chuẩn Hóa Tầng Master Data Staging (`stg_categories`, `stg_customers`, `stg_stores`, `stg_products`)

**Files:**
- Modify: `examples/retail_analytics_bundle/transformation/staging/stg_categories.yaml`
- Modify: `examples/retail_analytics_bundle/transformation/staging/stg_customers.yaml`
- Modify: `examples/retail_analytics_bundle/transformation/staging/stg_stores.yaml`
- Modify: `examples/retail_analytics_bundle/transformation/staging/stg_products.yaml`

- [ ] **Step 1: Cập nhật `stg_categories.yaml` (trim, test not_null)**
- [ ] **Step 2: Cập nhật `stg_customers.yaml` (trim, lower, test not_null)**
- [ ] **Step 3: Cập nhật `stg_stores.yaml` (trim, upper region, test not_null)**
- [ ] **Step 4: Cập nhật `stg_products.yaml` (trim, coalesce cost/retail/is_active, tests)**
- [ ] **Step 5: Commit Task 2**

---

### Task 3: Chuẩn Hóa Tầng Giao Dịch & Tương Tác Staging (`stg_orders`, `stg_order_items`, `stg_payments`, `stg_product_reviews`, `stg_sales_targets`)

**Files:**
- Modify: `examples/retail_analytics_bundle/transformation/staging/stg_orders.yaml`
- Modify: `examples/retail_analytics_bundle/transformation/staging/stg_order_items.yaml`
- Modify: `examples/retail_analytics_bundle/transformation/staging/stg_payments.yaml`
- Modify: `examples/retail_analytics_bundle/transformation/staging/stg_product_reviews.yaml`
- Modify: `examples/retail_analytics_bundle/transformation/staging/stg_sales_targets.yaml`

- [ ] **Step 1: Cập nhật `stg_orders.yaml` (thêm created_at, trim, tests)**
- [ ] **Step 2: Cập nhật `stg_order_items.yaml` (thêm created_at, trim, tests not_null quantity/price)**
- [ ] **Step 3: Cập nhật `stg_payments.yaml` (thêm created_at, trim, coalesce, tests)**
- [ ] **Step 4: Cập nhật `stg_product_reviews.yaml` (trim, test accepted_values rating [1..5])**
- [ ] **Step 5: Cập nhật `stg_sales_targets.yaml` (coalesce target_vnd, test not_null)**
- [ ] **Step 6: Commit Task 3**

---

### Task 4: Re-Plan/Apply Bundle, Chạy `dbt build` & Xác Minh Toàn Diện

**Files:**
- Script / API calls

- [ ] **Step 1: Gói zip bundle và gửi POST /api/plan -> POST /api/apply qua Platform API**
- [ ] **Step 2: Chạy `dbt build` trong container `airflow-scheduler` (mục tiêu PASS 100%, zero warning)**
- [ ] **Step 3: Query kiểm tra dữ liệu thực tế trong staging views và DWH**
- [ ] **Step 4: Commit Task 4**

---

### Task 5: Kiểm Thử Trình Duyệt & Agent Visual Self-Review

**Files:**
- Script: `frontend/scripts/capture_live_verification.mjs`

- [ ] **Step 1: Chạy Playwright chụp ảnh full-page 3 tabs Metabase và platform webapp**
- [ ] **Step 2: Agent Visual Self-Review: Dùng `view_file` mở trực tiếp 3 ảnh chụp màn hình kiểm tra visual layout và số liệu**
- [ ] **Step 3: Cập nhật `walkthrough.md` với đầy đủ bằng chứng và kết quả tự review**
