# Strict Version Pinning for Valkey (8.1.9) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ghim chính xác tag phiên bản `valkey/valkey:8.1.9` trong docker-compose.yml và tài liệu dự án để loại bỏ tag trôi nổi (floating tag).

**Architecture:** Cập nhật image tag của service `redis` thành `valkey/valkey:8.1.9`, đồng bộ với `AGENTS.md` và `SECURITY.md`.

**Tech Stack:** Docker Compose v2, `valkey/valkey:8.1.9` (BSD-3-Clause).

## Global Constraints

- Tuân thủ nguyên tắc mục 7 trong `AGENTS.md`: "không dùng wildcard, không tự nâng".
- Giữ nguyên convention commit: `refactor(infra): ...` hoặc `docs(arch): ...`. KHÔNG git push.

---

### Task 1: Ghim tag `valkey/valkey:8.1.9` trong `docker-compose.yml`, `AGENTS.md` và `SECURITY.md`

**Files:**
- Modify: `docker-compose.yml:109`
- Modify: `AGENTS.md:21`
- Modify: `SECURITY.md:5`

**Interfaces:**
- Consumes: Tag version `valkey/valkey:8.1.9`
- Produces: Cấu hình image chính xác và tài liệu đồng bộ

- [ ] **Step 1: Cập nhật `docker-compose.yml`**

Thay `image: valkey/valkey:8` thành `image: valkey/valkey:8.1.9`.

- [ ] **Step 2: Cập nhật `AGENTS.md`**

Thay `valkey:8` thành `valkey:8.1.9`.

- [ ] **Step 3: Cập nhật `SECURITY.md`**

Thay `valkey:8` thành `valkey:8.1.9`.

- [ ] **Step 4: Commit task 1**

```bash
git add docker-compose.yml AGENTS.md SECURITY.md
git commit -m "refactor(infra): pin strict valkey version 8.1.9 across compose and docs"
```

---

### Task 2: Recreate container và kiểm tra tính toàn vẹn

**Files:**
- Verify: `docker-compose.yml`

- [ ] **Step 1: Khởi động lại service redis với tag mới**

Chạy lệnh:
```bash
docker compose up -d redis
```
Kết quả mong đợi: Container `archetype-dp-redis-1` chạy image `valkey/valkey:8.1.9` và chuyển sang trạng thái `healthy`.

- [ ] **Step 2: Kiểm tra trạng thái và image của container**

Chạy lệnh:
```bash
docker ps --filter "name=redis" --format "table {{.Names}}\t{{.Status}}\t{{.Image}}"
```
Kết quả mong đợi: `archetype-dp-redis-1` với image `valkey/valkey:8.1.9`.

- [ ] **Step 3: Kiểm tra Airflow Worker và test suite**

Chạy lệnh:
```bash
docker exec archetype-dp-airflow-worker-1 airflow celery list-workers
PYTHONPATH=backend/platform backend/platform/.venv/bin/pytest backend/platform/tests/
```
Kết quả mong đợi: Worker kết nối bình thường, test suite 100% passed.
