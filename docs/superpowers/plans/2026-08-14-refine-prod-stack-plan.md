# Refine Production Stack Configuration & Secrets Hygiene Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Tinh chỉnh 4 điểm nhỏ: Airflow-init upstream entrypoint env secret, least privilege CI permissions, đồng bộ .gitignore và comment bảo mật profiles.yml, dọn dẹp Docker images rác.

**Architecture:** Sử dụng cơ chế chính thức của Upstream Airflow 3.x cho container initialization; loại bỏ quyền thừa GitHub Actions; làm sạch file git và image layer.

**Tech Stack:** Docker Compose v2, Apache Airflow 3.3.0, GitHub Actions, dbt-postgres.

## Global Constraints

- Không dùng wildcard version.
- Giữ nguyên project name anchor `name: archetype-dp`.
- Trả lời bằng tiếng Việt.
- Commit local sau mỗi task (không push).

---

### Task 1: Secure `airflow-init` via Upstream Airflow 3.x Entrypoint Environment Variables

**Files:**
- Modify: `docker-compose.yml:99-115`

**Interfaces:**
- Consumes: `${AIRFLOW_ADMIN_USER:-admin}`, `${AIRFLOW_ADMIN_PASSWORD}`
- Produces: Secret-free container command args in `docker inspect`

- [ ] **Step 1: Update `airflow-init` service in `docker-compose.yml`**

Thay thế khối `airflow-init` cũ bằng:
```yaml
  airflow-init:
    <<: *airflow-common
    command: version
    environment:
      <<: *airflow-common-env
      _AIRFLOW_DB_MIGRATE: 'true'
      _AIRFLOW_WWW_USER_CREATE: 'true'
      _AIRFLOW_WWW_USER_USERNAME: "${AIRFLOW_ADMIN_USER:-admin}"
      _AIRFLOW_WWW_USER_PASSWORD: "${AIRFLOW_ADMIN_PASSWORD:?AIRFLOW_ADMIN_PASSWORD required}"
      _AIRFLOW_WWW_USER_FIRSTNAME: Admin
      _AIRFLOW_WWW_USER_LASTNAME: User
      _AIRFLOW_WWW_USER_EMAIL: admin@example.com
    depends_on:
      postgres:
        condition: service_healthy
    volumes: []
    restart: "no"
```

- [ ] **Step 2: Verify `airflow-init` execution and inspect secrets**

Run:
```bash
docker compose up -d airflow-init
docker compose logs airflow-init
docker inspect archetype-dp-airflow-init | grep -i password
```
Expected: `airflow-init` chạy migrate, tạo user thành công và thoát với code 0. `docker inspect` KHÔNG chứa password trong `Config.Cmd` hoặc `Config.Args`.

- [ ] **Step 3: Commit**

```bash
git add docker-compose.yml
git commit -m "fix(security): pass airflow-init admin credentials via upstream entrypoint env vars"
```

---

### Task 2: Enforce Least Privilege on GitHub Actions CI Job `build-worker`

**Files:**
- Modify: `.github/workflows/ci.yml:46-51`

**Interfaces:**
- Consumes: None
- Produces: Read-only CI token permissions for worker build and scan

- [ ] **Step 1: Update `.github/workflows/ci.yml`**

Xóa dòng `packages: write` trong job `build-worker`:
```yaml
  build-worker:
    runs-on: ubuntu-24.04
    permissions:
      contents: read
```

- [ ] **Step 2: Verify CI workflow syntax**

Run:
```bash
python3 -c 'import yaml; yaml.safe_load(open(".github/workflows/ci.yml"))'
```
Expected: Cú pháp YAML hợp lệ không lỗi.

- [ ] **Step 3: Commit**

```bash
git add .github/workflows/ci.yml
git commit -m "ci(security): drop packages write permission in build-worker job"
```

---

### Task 3: Reconcile `.gitignore` and Add Security Notice to `backend/dbt/profiles.yml`

**Files:**
- Modify: `.gitignore:19-25`
- Modify: `backend/dbt/profiles.yml:1-5`

**Interfaces:**
- Consumes: `backend/dbt/profiles.yml`
- Produces: Clean git status without ignoring tracked template file

- [ ] **Step 1: Remove `backend/dbt/profiles.yml` from `.gitignore`**

Xóa dòng `backend/dbt/profiles.yml` khỏi `.gitignore`.

- [ ] **Step 2: Add security warning header to `backend/dbt/profiles.yml`**

Thêm vào đầu file:
```yaml
# CHÚ Ý: Template cấu hình kết nối dbt sử dụng env_var().
# TUYỆT ĐỐI KHÔNG hardcode mật khẩu, token hoặc thông tin nhạy cảm vào file này.
```

- [ ] **Step 3: Verify git ignore and status**

Run:
```bash
git check-ignore backend/dbt/profiles.yml || echo "OK: not ignored"
cd backend/dbt && .venv/bin/python -m dbt.cli.main parse --profiles-dir .
```
Expected: `git check-ignore` trả về không ignore; `dbt parse` chạy thành công.

- [ ] **Step 4: Commit**

```bash
git add .gitignore backend/dbt/profiles.yml
git commit -m "fix(dbt): stop ignoring tracked profiles.yml and add security warning comment"
```

---

### Task 4: Prune Stale Legacy Docker Images & Final Verification

**Files:**
- None (Host docker system)

**Interfaces:**
- Consumes: Docker host engine
- Produces: Clean container & image storage

- [ ] **Step 1: Prune legacy overlay images**

Run:
```bash
docker rmi archetype-dp-platform-api:latest archetype-dp-platform-web:latest 2>/dev/null || true
docker image prune -f
```

- [ ] **Step 2: Run End-to-End Verification**

Run:
```bash
bash scripts/verify_pg_init.sh
bash scripts/e2e_elt.sh
docker compose ps
```
Expected: Tất cả 8 production containers đều Healthy / Up, 18/18 dbt tests pass.

- [ ] **Step 3: Commit**

```bash
git add -A
git status
```
