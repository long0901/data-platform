# Loại bỏ hoàn toàn Valkey & Celery (Tối giản kiến trúc với LocalExecutor) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Loại bỏ hoàn toàn Valkey/Redis và Celery worker khỏi docker-compose, biến môi trường và tài liệu dự án để tối giản kiến trúc Data Platform chạy thuần túy `LocalExecutor`.

**Architecture:** Loại bỏ service `redis` (Valkey 8.1.9), `airflow-worker` và các biến Celery broker/result backend trong `docker-compose.yml`. Scheduler tiếp tục dùng `x-airflow-task-runtime` để thực thi trực tiếp task dlt/dbt. Xóa `REDIS_PASSWORD` khỏi `.env` / `.env.example`, đồng bộ `AGENTS.md` và `SECURITY.md`.

**Tech Stack:** Docker Compose v2, Apache Airflow 3.3.0 (`LocalExecutor`), PostgreSQL 18, FastAPI, Next.js 16.

## Global Constraints

- Không làm ảnh hưởng đến luồng chạy `LocalExecutor` trong container `airflow-scheduler`.
- Giữ nguyên các anchor cần thiết (`x-airflow-task-runtime`, `x-airflow-common`, `x-logging`).
- Tuân thủ quy tắc commit local sau mỗi task hoàn thành, không push, không amend/force.
- Version pin: `postgres:18`, `apache/airflow:3.3.0`, `dlt[postgres]==1.30.0`, `dbt-core==1.11.12`, `dbt-postgres==1.11.0`.

---

### Task 1: Dọn dẹp cấu hình Celery & Valkey trong `docker-compose.yml`

**Files:**
- Modify: `docker-compose.yml:14-34, 129-146, 220-237`

**Interfaces:**
- Consumes: Cấu hình compose hiện tại.
- Produces: `docker-compose.yml` sạch sẽ, không còn `redis`, `airflow-worker` và các biến `AIRFLOW__CELERY__*`.

- [ ] **Step 1: Xóa các biến môi trường Celery trong `x-airflow-common-env`**

Sửa `docker-compose.yml`, xóa các dòng:
```yaml
    AIRFLOW__CELERY__BROKER_URL: redis://:${REDIS_PASSWORD:?REDIS_PASSWORD required in .env}@redis:6379/0
    AIRFLOW__CELERY__RESULT_BACKEND: redis://:${REDIS_PASSWORD:?REDIS_PASSWORD required in .env}@redis:6379/1
    AIRFLOW__CELERY__WORKER_CONCURRENCY: '2'
```
và cập nhật phần comment mô tả kiến trúc gọn gàng (chỉ chạy `LocalExecutor`).

- [ ] **Step 2: Xóa bỏ service `redis` và service `airflow-worker`**

Xóa hoàn toàn khối `redis` (lines ~129-146) và khối `airflow-worker` (lines ~220-237).

- [ ] **Step 3: Cập nhật comment tại anchor `x-airflow-task-runtime`**

Làm rõ `x-airflow-task-runtime` phục vụ trực tiếp cho `airflow-scheduler` (nơi thực thi dlt và dbt dưới `LocalExecutor`).

- [ ] **Step 4: Kiểm tra tính hợp lệ của file Compose**

Run: `docker compose config`
Expected: Thoát mã 0 và in ra cấu hình hợp lệ mà không có cảnh báo thiếu `REDIS_PASSWORD`.

- [ ] **Step 5: Commit thay đổi Compose**

```bash
git add docker-compose.yml
git commit -m "refactor(infra): remove valkey service and celery configurations from compose"
```

---

### Task 2: Dọn dẹp biến môi trường `.env.example` và `.env`

**Files:**
- Modify: `.env.example:16-32`
- Modify: `.env` (xóa `REDIS_PASSWORD` nếu có)

**Interfaces:**
- Consumes: `.env.example`, `.env`.
- Produces: File cấu hình môi trường không còn `REDIS_PASSWORD` và các chú thích Celery.

- [ ] **Step 1: Xóa `REDIS_PASSWORD` và cập nhật comment trong `.env.example`**

Xóa mục `# --- Redis Password ---` và `REDIS_PASSWORD=...`. Rút gọn mục `# --- Airflow executor ---` khẳng định `LocalExecutor`.

- [ ] **Step 2: Xóa `REDIS_PASSWORD` trong `.env`**

Kiểm tra và xóa dòng `REDIS_PASSWORD=...` trong file `.env` cục bộ nếu tồn tại.

- [ ] **Step 3: Commit thay đổi `.env.example`**

```bash
git add .env.example
git commit -m "refactor(config): remove REDIS_PASSWORD from env template"
```

---

### Task 3: Cập nhật tài liệu kiến trúc `AGENTS.md` và `SECURITY.md`

**Files:**
- Modify: `AGENTS.md:12-16, 40`
- Modify: `SECURITY.md:5, 7, 8`

**Interfaces:**
- Consumes: `AGENTS.md`, `SECURITY.md`.
- Produces: Tài liệu chuẩn xác với kiến trúc tinh giản.

- [ ] **Step 1: Cập nhật `AGENTS.md`**

- Mục *1. Airflow 3 & Executor*: Bỏ dòng `CeleryExecutor nằm trong profile celery...`, khẳng định chỉ chạy `LocalExecutor`.
- Mục *Version Pin*: Đổi `postgres:18`, `valkey:8.1.9` (BSD-3), `apache/airflow:3.3.0` thành `postgres:18`, `apache/airflow:3.3.0`.

- [ ] **Step 2: Cập nhật `SECURITY.md`**

- Dòng 5: Bỏ `valkey:8.1.9`.
- Dòng 7-8: Xóa dòng `Redis không publish port` và bỏ `redis user` trong `Container non-root`.

- [ ] **Step 3: Commit cập nhật tài liệu**

```bash
git add AGENTS.md SECURITY.md
git commit -m "docs: remove valkey and celery references from architecture and security docs"
```

---

### Task 4: Khởi động lại Docker stack và Chạy toàn bộ Test Suite

**Files:**
- Test: `backend/platform/tests`

**Interfaces:**
- Consumes: Toàn bộ codebase sau khi dọn dẹp.
- Produces: Stack Docker chạy mượt mà không có orphan containers, 330+ backend tests pass.

- [ ] **Step 1: Khởi động lại Docker Compose với `--remove-orphans`**

Run: `docker compose up -d --remove-orphans`
Expected: Container `archetype-dp-redis-1` và `archetype-dp-airflow-worker-1` (nếu có trước đây) bị loại bỏ sạch sẽ. Các service `postgres`, `airflow-api-server`, `airflow-scheduler`, `airflow-dag-processor`, `platform-api`, `platform-web` ở trạng thái `Up (healthy)`.

- [ ] **Step 2: Xác nhận container status**

Run: `docker compose ps`
Expected: Chỉ hiển thị 6 core services, không có service celery nào.

- [ ] **Step 3: Chạy toàn bộ Backend Test Suite**

Run: `docker compose exec -T platform-api pytest backend/platform/tests`
Expected: 330+ tests pass 100%.

- [ ] **Step 4: Commit xác nhận hoàn thành**

```bash
git status
```
(Nếu có bất kỳ file điều chỉnh phụ nào thì commit).
