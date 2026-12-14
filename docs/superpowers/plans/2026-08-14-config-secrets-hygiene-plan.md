# Production Config & Secrets Hygiene Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Tổ chức lại Config vs Secrets theo chuẩn production: gỡ tracking `secrets.toml`, rotate password `dlt_user`, bổ sung fail-fast guards `:?`, bảo mật Redis arguments, tái cấu trúc `.env.example`, tạo tài liệu `docs/CONFIG.md`.

**Architecture:** Docker Compose làm Single Source of Truth cho configs; `.env` cho secrets và deployment overrides; `platform-connections.env` cho worker connection secrets; bảo đảm fail-fast và least-privilege.

**Tech Stack:** Docker Compose v2, PostgreSQL 18, Redis 7.4, Apache Airflow 3.3.0, dlt, dbt-postgres.

## Global Constraints

- KHÔNG đổi defaults trong `backend/platform/app/config.py` (tránh phá vỡ unit tests đã pin).
- KHÔNG đổi tên biến môi trường hiện có (bảo đảm `e2e_elt.sh` và `test_integration_load.py` tiếp tục hoạt động).
- Giữ nguyên cơ chế Secret-by-Reference của `platform-connections.env`.
- Giữ nguyên `PLATFORM_API_TOKEN: ${PLATFORM_API_TOKEN:-}` không guard (để hỗ trợ dev mode).
- Trả lời bằng tiếng Việt.
- Commit local sau mỗi task (không push).

---

### Task 1: Untrack `backend/dlt/.dlt/secrets.toml` & Rotate `dlt_user` Password

**Files:**
- Untrack: `backend/dlt/.dlt/secrets.toml`
- Modify: `.env` (local host file)
- Modify: `backend/dlt/.dlt/secrets.toml` (local disk file)
- Modify: `SECURITY.md`

**Interfaces:**
- Consumes: PostgreSQL `dwh` database
- Produces: Untracked `secrets.toml` with new rotated password in `.env` and host venv

- [ ] **Step 1: Untrack `secrets.toml` from git index**

Run:
```bash
git rm --cached backend/dlt/.dlt/secrets.toml
```

- [ ] **Step 2: Rotate `dlt_user` password in PostgreSQL database**

Sinh mật khẩu ngẫu nhiên mới và thực thi:
```bash
NEW_DLT_PASS=$(openssl rand -hex 16)
docker compose exec -T postgres psql -U postgres -d dwh -c "ALTER ROLE dlt_user WITH PASSWORD '$NEW_DLT_PASS';"
```

- [ ] **Step 3: Update `.env` and local `secrets.toml` on disk**

Cập nhật `DLT_DB_PASSWORD=$NEW_DLT_PASS` trong `.env` và `password = "$NEW_DLT_PASS"` trong `backend/dlt/.dlt/secrets.toml`.

- [ ] **Step 4: Recreate worker with new password & test dlt ingestion**

Run:
```bash
docker compose up -d --force-recreate airflow-worker
bash scripts/e2e_elt.sh
```
Expected: `e2e_elt.sh` chạy qua 3 bước và in `E2E ELT OK`.

- [ ] **Step 5: Document password rotation in `SECURITY.md`**

Ghi nhận mục mật khẩu `dlt123` cũ đã bị lộ trong git history và đã được rotate.

- [ ] **Step 6: Commit**

```bash
git add .gitignore SECURITY.md
git commit -m "fix(security): untrack dlt secrets.toml and rotate dlt_user password"
```

---

### Task 2: Hardening `docker-compose.yml` (Fail-Fast Guards, Redis Arg Obfuscation, Service Account Fallback)

**Files:**
- Modify: `docker-compose.yml`

**Interfaces:**
- Consumes: `.env` secrets
- Produces: Fail-fast validated environment & secure process args in Docker

- [ ] **Step 1: Add fail-fast `:?` guards to all secret interpolations**

Cập nhật các biến trong `docker-compose.yml`:
- `POSTGRES_PASSWORD: ${POSTGRES_PASSWORD:?POSTGRES_PASSWORD required in .env}`
- `AIRFLOW_DB_PASSWORD: ${AIRFLOW_DB_PASSWORD:?AIRFLOW_DB_PASSWORD required in .env}`
- `REDIS_PASSWORD: ${REDIS_PASSWORD:?REDIS_PASSWORD required in .env}`
- `AIRFLOW_FERNET_KEY: ${AIRFLOW_FERNET_KEY:?AIRFLOW_FERNET_KEY required in .env}`
- `AIRFLOW_SECRET_KEY: ${AIRFLOW_SECRET_KEY:?AIRFLOW_SECRET_KEY required in .env}`
- `DLT_DB_PASSWORD: ${DLT_DB_PASSWORD:?DLT_DB_PASSWORD required in .env}`
- `DBT_DB_PASSWORD: ${DBT_DB_PASSWORD:?DBT_DB_PASSWORD required in .env}`
- `BI_DB_PASSWORD: ${BI_DB_PASSWORD:?BI_DB_PASSWORD required in .env}`
- `PLATFORM_DB_PASSWORD: ${PLATFORM_DB_PASSWORD:?PLATFORM_DB_PASSWORD required in .env}`

- [ ] **Step 2: Obfuscate Redis `--requirepass` argument**

Sửa service `redis` trong `docker-compose.yml`:
```yaml
  redis:
    image: redis:7.4
    container_name: archetype-dp-redis
    command: ["sh", "-c", 'exec redis-server --requirepass "$$REDIS_PASSWORD"']
    environment:
      REDIS_PASSWORD: ${REDIS_PASSWORD:?REDIS_PASSWORD required in .env}
    healthcheck:
      test: ["CMD-SHELL", 'REDISCLI_AUTH="$$REDIS_PASSWORD" redis-cli ping | grep -q PONG']
      interval: 10s
      timeout: 5s
      retries: 5
      start_period: 5s
    networks:
      - airflow-net
    restart: unless-stopped
```

- [ ] **Step 3: Standardize Platform Airflow Service Account with Nested Fallback**

Sửa service `platform-api`:
```yaml
      PLATFORM_AIRFLOW_USERNAME: ${PLATFORM_AIRFLOW_USERNAME:-${AIRFLOW_ADMIN_USER:-admin}}
      PLATFORM_AIRFLOW_PASSWORD: ${PLATFORM_AIRFLOW_PASSWORD:-${AIRFLOW_ADMIN_PASSWORD:?AIRFLOW_ADMIN_PASSWORD required in .env}}
```

- [ ] **Step 4: Verify compose config & Redis inspect**

Run:
```bash
docker compose config > /dev/null
docker compose up -d redis
docker inspect archetype-dp-redis-1 --format '{{json .Config.Cmd}}'
```
Expected: `Cmd` chỉ hiển thị `["sh","-c","exec redis-server --requirepass \"$REDIS_PASSWORD\""]`.

- [ ] **Step 5: Commit**

```bash
git add docker-compose.yml
git commit -m "fix(infra): add fail-fast secret guards, obfuscate redis password args, and nested service account fallback"
```

---

### Task 3: Restructure `.env.example` into 2 Explicit Sections

**Files:**
- Modify: `.env.example`

**Interfaces:**
- Consumes: System environment requirements
- Produces: Clear production setup guide template

- [ ] **Step 1: Rewrite `.env.example`**

Chia thành 2 sections:
1. `# =========================================================================`
   `# 1. SECRETS (BẮT BUỘC - KHÔNG ĐƯỢC ĐỂ TRỐNG KHI CHẠY THẬT)`
   `# =========================================================================`
   (Kèm lệnh sinh `Fernet.generate_key()`, `openssl rand -hex 16`, `openssl rand -base64 32`).
2. `# =========================================================================`
   `# 2. DEPLOYMENT CONFIG (TÙY CHỌN - ĐÃ CÓ DEFAULT TRONG COMPOSE)`
   `# =========================================================================`
   (HOST_BIND, PORTs, PLATFORM_CONNECTION_NAMES, comment-out optional overrides).

- [ ] **Step 2: Verify `.env.example` completeness**

Kiểm tra tất cả 18 biến môi trường đều có mặt trong template.

- [ ] **Step 3: Commit**

```bash
git add .env.example
git commit -m "docs(env): restructure .env.example into secrets and deployment config sections"
```

---

### Task 4: Create `docs/CONFIG.md` & Add Context Headers to Profiles

**Files:**
- Create: `docs/CONFIG.md`
- Modify: `backend/dbt/profiles.yml`
- Modify: `backend/dbt/profiles.yml.example`
- Modify: `README.md`

**Interfaces:**
- Consumes: Full repo configuration metadata
- Produces: Comprehensive reference matrix for all configuration & secrets

- [ ] **Step 1: Create `docs/CONFIG.md`**

Soạn bảng ma trận toàn diện: Tên | Secret? | Vị trí khai báo | Giá trị Mặc định | Dịch vụ Tiêu thụ | Ghi chú & Ngữ cảnh.
Tài liệu hóa chi tiết:
- 2 họ default (Host `localhost:15432` vs Container `postgres:5432`).
- Rationale không tách `config.env`.
- Mô hình Secret-by-Reference cho connections.
- Hướng dẫn bảo mật quyền file `chmod 600`.

- [ ] **Step 2: Add context headers to dbt profiles**

- `backend/dbt/profiles.yml`: Thêm comment giải thích ngữ cảnh **HOST**.
- `backend/dbt/profiles.yml.example`: Thêm comment giải thích ngữ cảnh **CONTAINER**.

- [ ] **Step 3: Update `README.md`**

Thêm link trỏ tới `docs/CONFIG.md` và hướng dẫn `chmod 600 .env platform-connections.env`.

- [ ] **Step 4: Commit**

```bash
git add docs/CONFIG.md backend/dbt/profiles.yml backend/dbt/profiles.yml.example README.md
git commit -m "docs(config): add comprehensive configuration reference matrix and context headers"
```

---

### Task 5: End-to-End System Verification & Hygiene Check

**Files:**
- None (Verification & test execution)

**Interfaces:**
- Consumes: Running Docker stack & test scripts
- Produces: Complete verification report

- [ ] **Step 1: Run full unit & integration test suites**

Run:
```bash
bash scripts/verify_pg_init.sh
bash scripts/e2e_elt.sh
cd backend/platform && pytest tests/
docker compose ps
```
Expected: Toàn bộ tests pass, tất cả 8 containers Up & Healthy.

- [ ] **Step 2: Verify git hygiene**

Run:
```bash
git ls-files | grep secrets.toml
git check-ignore backend/dlt/.dlt/secrets.toml
git status
```
Expected: `secrets.toml` không còn bị tracked, working tree sạch.
