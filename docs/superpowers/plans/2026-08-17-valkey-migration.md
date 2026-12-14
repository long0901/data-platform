# Valkey Migration (Redis 7.4 Replacement) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Thay thế image `redis:7.4` bằng `valkey/valkey:8` (BSD-3-Clause) trong docker-compose.yml và cập nhật tài liệu để đảm bảo an toàn bản quyền thương mại khi phân phối sản phẩm.

**Architecture:** Giữ nguyên service name `redis`, hostname, biến môi trường `REDIS_PASSWORD` và cổng `6379`. Chỉ cập nhật image sang `valkey/valkey:8`, lệnh khởi chạy sang `valkey-server` và healthcheck sang `valkey-cli`. Airflow Celery giao tiếp với Valkey qua giao thức chuẩn Redis mà không cần thay đổi code.

**Tech Stack:** Docker Compose v2, `valkey/valkey:8` (BSD-3-Clause), Apache Airflow 3.3.0 (CeleryExecutor).

## Global Constraints

- Không đổi tên service `redis` hay connection URL `AIRFLOW__CELERY__BROKER_URL: redis://...` để tránh breaking network DNS và protocol driver.
- Giữ nguyên convention commit: `refactor(infra): ...` hoặc `docs(arch): ...`. KHÔNG git push.

---

### Task 1: Cập nhật cấu hình Docker Compose cho Service Redis / Valkey

**Files:**
- Modify: `docker-compose.yml:108-120`

**Interfaces:**
- Consumes: Biến môi trường `REDIS_PASSWORD` từ `.env`
- Produces: Service container `redis` chạy trên image `valkey/valkey:8`

- [ ] **Step 1: Cập nhật block service `redis` trong `docker-compose.yml`**

Thay thế `image: redis:7.4`, lệnh `redis-server` và healthcheck `redis-cli`:
```yaml
  redis:
    image: valkey/valkey:8
    <<: *default-logging
    command: ["sh", "-c", 'exec valkey-server --requirepass "$$REDIS_PASSWORD"']
    environment:
      REDIS_PASSWORD: ${REDIS_PASSWORD:?REDIS_PASSWORD required in .env}
    healthcheck:
      test: ["CMD-SHELL", 'VALKEYCLI_AUTH="$$REDIS_PASSWORD" valkey-cli ping | grep -q PONG || valkey-cli -a "$$REDIS_PASSWORD" ping | grep -q PONG']
      interval: 10s
      timeout: 5s
      retries: 10
    networks:
      - airflow-net
    restart: unless-stopped
```

- [ ] **Step 2: Khởi động lại service redis bằng Docker Compose**

Chạy lệnh: `docker compose up -d redis`
Kết quả mong đợi: Docker pull image `valkey/valkey:8`, recreate container `archetype-dp-redis-1` và chuyển trạng thái `healthy`.

- [ ] **Step 3: Kiểm tra trạng thái container và healthcheck**

Chạy lệnh: `docker ps --filter "name=redis" --format "table {{.Names}}\t{{.Status}}\t{{.Image}}"`
Kết quả mong đợi: `archetype-dp-redis-1` với image `valkey/valkey:8` ở trạng thái `Up (healthy)`.

- [ ] **Step 4: Commit task 1**

```bash
git add docker-compose.yml
git commit -m "refactor(infra): replace redis 7.4 with valkey 8 for commercial license compliance"
```

---

### Task 2: Cập nhật tài liệu Version Pin & Security Compliance

**Files:**
- Modify: `AGENTS.md:21`
- Modify: `SECURITY.md:5`

**Interfaces:**
- Consumes: Thông tin phiên bản `valkey:8` (BSD-3-Clause)
- Produces: Cập nhật bảng version pin trong tài liệu dự án

- [ ] **Step 1: Cập nhật AGENTS.md**

Đổi `redis:7.4` thành `valkey:8 (BSD-3)`.

- [ ] **Step 2: Cập nhật SECURITY.md**

Đổi `redis:7.4` thành `valkey:8`.

- [ ] **Step 3: Commit task 2**

```bash
git add AGENTS.md SECURITY.md
git commit -m "docs(compliance): update version pin reference to valkey 8"
```

---

### Task 3: Kiểm tra tích hợp Airflow Celery & Test Suite

**Files:**
- Test: `backend/platform/tests/`

- [ ] **Step 1: Khởi động lại airflow-worker và kiểm tra kết nối tới Celery Broker qua Valkey**

Chạy lệnh:
```bash
docker compose restart airflow-worker
docker exec archetype-dp-airflow-worker-1 airflow celery list-workers
```
Kết quả mong đợi: Airflow Worker hiển thị danh sách active workers thành công không có lỗi kết nối.

- [ ] **Step 2: Chạy toàn bộ backend test suite**

Chạy lệnh:
```bash
PYTHONPATH=backend/platform backend/platform/.venv/bin/pytest backend/platform/tests/
```
Kết quả mong đợi: Toàn bộ test suite pass 100%.
