# System End-to-End Verification Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans or step-by-step execution to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Kiểm tra xác thực toàn diện năng lực vận hành thực tế của Declarative Data Platform trên 7 tầng hệ thống (PostgreSQL 18, dbt 1.11, dlt 1.30, Airflow 3, FastAPI Backend, Metabase BI và Next.js 16 Frontend UI).

**Architecture:** Thực hiện quy trình Bottom-Up từ Database & Storage $\to$ Transformation Engine $\to$ Ingestion Smoke Run $\to$ Orchestration Scheduler $\to$ Control Plane API $\to$ BI Layer $\to$ Browser Automation & Visual Evidence Capture.

**Tech Stack:** PostgreSQL 18, dbt-core 1.11.12, dlt 1.30.0, Apache Airflow 3.3.0, FastAPI, Metabase v0.63, Next.js 16, Playwright/CDP Browser Automation.

## Global Constraints
- Phải dùng lệnh thực tế trên container Docker và lưu lại output/bằng chứng.
- TUYỆT ĐỐI KHÔNG dùng `dbt --empty` trên bảng `materialized: table`. Dùng `dbt show --limit 5`.
- BẮT BUỘC chụp ảnh màn hình bằng browser subagent kiểm thử giao diện thực tế trước khi báo hoàn thành (MANDATORY GATE).
- Báo cáo bằng tiếng Việt, số liệu rõ ràng.

---

### Task 1: PostgreSQL 18 Warehouse & Security Verification
**Scope:** Kiểm tra kết nối, schemas, bảng và số lượng records trong từng tầng dữ liệu.
- [ ] **Step 1:** Kiểm tra 9 schemas và quyền sở hữu (`raw`, `staging`, `dwh`, `mart`).
- [ ] **Step 2:** Thống kê chi tiết bảng và record count của các tầng `raw`, `staging`, `dwh`, `mart`.
- [ ] **Step 3:** Kiểm tra quyền đọc của `bi_user` trên schema `mart` và xác nhận không có quyền truy cập schema `raw`.

---

### Task 2: dbt 1.11 Transformation Engine Verification
**Scope:** Kiểm tra khả năng biên dịch, preview và lineage graph từ `manifest.json`.
- [ ] **Step 1:** Xác nhận `dbt parse` không có lỗi cú pháp (20 models, 54 tests).
- [ ] **Step 2:** Thực thi `dbt show --select stg_categories --limit 5` (staging layer).
- [ ] **Step 3:** Thực thi `dbt show --select dim_products --limit 5` (dwh layer).
- [ ] **Step 4:** Thực thi `dbt show --select mart_executive_daily_kpis --limit 5` (mart layer).
- [ ] **Step 5:** Kiểm tra trích xuất Lineage Graph từ API `/api/workspace/lineage`.

---

### Task 3: dlt Ingestion Smoke Isolation Verification
**Scope:** Kiểm tra runtime ingestion của dlt vào schema biệt lập `raw_smoke`.
- [ ] **Step 1:** Kích hoạt ad-hoc ingestion job qua Platform API hoặc script dlt pipeline.
- [ ] **Step 2:** Kiểm tra bảng trong schema `raw_smoke` được nạp dữ liệu.
- [ ] **Step 3:** Xác nhận schema `raw` chính không bị ô nhiễm dữ liệu smoke test.

---

### Task 4: Airflow 3.3.0 Orchestration Engine Verification
**Scope:** Kiểm tra Scheduler, DAG Processor và khả năng trigger/giám sát task run.
- [ ] **Step 1:** Kiểm tra endpoint `/api/v2/monitor/health` (metadatabase, scheduler, dag_processor).
- [ ] **Step 2:** Kiểm tra danh sách 7 DAGs chính + 3 adhoc DAGs qua `airflow dags list`.
- [ ] **Step 3:** Kiểm tra lịch sử các DAG runs qua API `/api/runs/recent`.

---

### Task 5: Platform API Control Plane Verification
**Scope:** Kiểm tra toàn bộ các endpoints trọng yếu của FastAPI Backend.
- [ ] **Step 1:** `GET /api/health` xác nhận `active_apply_id`.
- [ ] **Step 2:** `GET /api/workspace/tree` xác nhận cấu trúc Bundle.
- [ ] **Step 3:** `GET /api/workspace/models/{name}/preview-data` cho model `mart_regional_sales`.
- [ ] **Step 4:** `GET /api/connections` kiểm tra danh sách data sources.

---

### Task 6: Metabase BI Verification
**Scope:** Kiểm tra kết nối Metabase tới Postgres và query các thẻ KPI.
- [ ] **Step 1:** Kiểm tra Metabase HTTP health và danh sách collections.
- [ ] **Step 2:** Query dữ liệu trực tiếp qua thẻ biểu đồ trong Metabase API.

---

### Task 7: Frontend Web UI & Visual Evidence (MANDATORY GATE)
**Scope:** Sử dụng Browser CDP tự động duyệt và chụp ảnh màn hình các trang giao diện.
- [ ] **Step 1:** Truy cập `http://localhost:3010/workspace` chụp ảnh Workspace Studio & Code Editor.
- [ ] **Step 2:** Truy cập `http://localhost:3010/transformation` chụp ảnh Transformation Studio & Data Preview.
- [ ] **Step 3:** Truy cập `http://localhost:3010/pipelines` chụp ảnh Data Pipelines & DAGs list.
- [ ] **Step 4:** Truy cập `http://localhost:3010/dashboards` chụp ảnh BI Dashboards & Embedded Analytics.
- [ ] **Step 5:** Tổng hợp toàn bộ bằng chứng vào Walkthrough Artifact.
