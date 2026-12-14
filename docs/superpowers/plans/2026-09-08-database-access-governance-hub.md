# Database Access & Governance Hub Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Xây dựng trang quản trị truy cập cơ sở dữ liệu `Database Access` (`/postgres/access`) và bộ API hoàn chỉnh hỗ trợ quản lý Database Users/Roles, ma trận phân quyền 4 layers (`raw`, `staging`, `dwh`, `mart`), quản lý RLS Entity Access (`dwh.dim_user_entity_access`), và giám sát Active Sessions (`pg_stat_activity`).

**Architecture:** Mở rộng FastAPI Backend với module `access_governance.py` kết nối PostgreSQL qua `platform_user` (được cấp quyền `CREATEROLE`, `ADMIN OPTION` trên `bi_user`, và `pg_signal_backend`). Trên Frontend Next.js 16, bổ sung route `/postgres/access` với 4 tab chuyên sâu (*Users & Roles*, *Permissions Matrix*, *RLS Entity Access*, *Active Sessions*), kết nối chặt chẽ với hệ thống design system hiện tại.

**Tech Stack:** Python 3.12, FastAPI, PostgreSQL 18, psycopg2-binary, Next.js 16 (App Router), TypeScript, Tailwind CSS, Lucide React, Playwright E2E.

**Spec:** `docs/superpowers/specs/2026-09-08-database-access-governance-design.md`

## Global Constraints

- Backend tests chạy với pytest trong container hoặc môi trường python của platform backend.
- Tuyệt đối không cấp quyền `SUPERUSER` cho `platform_user`; tuân thủ Principle of Least Privilege.
- Danh sách role hệ thống được bảo vệ cứng (Hard-deny list): `postgres`, `platform_user`, `airflow_user`, `dlt_user`, `dbt_user`, `bi_user`.
- DCL / DDL queries phải sanitize qua `psycopg2.sql.Identifier` và `psycopg2.sql.Literal` để ngăn chặn hoàn toàn SQL Injection.
- Mandatory Gate: Bắt buộc chạy Playwright browser automation và lưu ảnh chụp màn hình sau khi hoàn thành giao diện Frontend trước khi nghiệm thu.
- Local git commit sau mỗi task hoàn thành, không force, không push.

---

### Task 1: Database Privilege Hardening for `platform_user`

**Files:**
- Create: `backend/postgres/init/004_access_governance.sql`
- Create: `scripts/migrate_pg_access_governance.sh`

**Interfaces:**
- Consumes: Database `dwh`, role `platform_user`, role `bi_user` từ `003_platform_user.sql`.
- Produces: `platform_user` sở hữu `CREATEROLE`, `GRANT bi_user WITH ADMIN OPTION`, và quyền `pg_signal_backend`.

- [ ] **Step 1: Tạo file SQL khởi tạo `backend/postgres/init/004_access_governance.sql`**

```sql
-- 004_access_governance.sql
-- Cấp quyền quản trị roles an toàn cho platform_user mà không cần superuser

-- 1. Cho phép platform_user tạo/sửa/khoá roles
ALTER ROLE platform_user CREATEROLE;

-- 2. Cho phép platform_user gán bi_user (Read-only Mart) cho người dùng mới
GRANT bi_user TO platform_user WITH ADMIN OPTION;

-- 3. Cho phép platform_user huỷ session/query của các user khác qua pg_terminate_backend
GRANT pg_signal_backend TO platform_user;
```

- [ ] **Step 2: Tạo script migration lũy thừa `scripts/migrate_pg_access_governance.sh`**

```bash
#!/usr/bin/env bash
set -euo pipefail

echo "== Migrating platform_user access governance permissions =="

docker exec archetype-dp-postgres-1 psql -U postgres -d dwh -c "
  ALTER ROLE platform_user CREATEROLE;
  GRANT bi_user TO platform_user WITH ADMIN OPTION;
  GRANT pg_signal_backend TO platform_user;
"

echo "== Verifying permissions =="
docker exec archetype-dp-postgres-1 psql -U postgres -d dwh -c "
  SELECT rolname, rolcreaterole FROM pg_roles WHERE rolname = 'platform_user';
"

echo "PASS: access governance permissions applied successfully"
```

- [ ] **Step 3: Chạy script migration và cấp quyền thực thi**

Run: `chmod +x scripts/migrate_pg_access_governance.sh && ./scripts/migrate_pg_access_governance.sh`
Expected: `rolcreaterole: t` và `PASS: access governance permissions applied successfully`

- [ ] **Step 4: Commit task 1**

```bash
git add backend/postgres/init/004_access_governance.sql scripts/migrate_pg_access_governance.sh
git commit -m "feat(db): add access governance privileges migration for platform_user"
```

---

### Task 2: Backend Access Governance Service & Models

**Files:**
- Create: `backend/platform/app/access_governance.py`
- Create: `backend/platform/tests/test_access_governance.py`

**Interfaces:**
- Consumes: `app.catalog.get_pg_connection` từ `backend/platform/app/catalog.py`.
- Produces: `AccessGovernanceService` với các methods:
  - `list_roles() -> list[RoleSummary]`
  - `create_user(data: CreateUserRequest) -> RoleSummary`
  - `update_user(role_name: str, data: UpdateUserRequest) -> RoleSummary`
  - `delete_user(role_name: str) -> None`
  - `get_permissions_matrix() -> PermissionsMatrixResponse`
  - `list_active_sessions() -> list[ActiveSession]`
  - `terminate_session(pid: int) -> bool`
  - `list_rls_mappings() -> list[RlsMapping]`
  - `grant_rls_mapping(username: str, entity_code: str, notes: str | None) -> RlsMapping`
  - `revoke_rls_mapping(username: str, entity_code: str) -> bool`

- [ ] **Step 1: Viết test failing cho `AccessGovernanceService`**

Tạo `backend/platform/tests/test_access_governance.py` với các case:
- `test_system_roles_protected`: Không được xoá hoặc khoá `postgres`, `platform_user`, `bi_user`.
- `test_validate_username_regex`: Reject username chứa ký tự đặc biệt hoặc SQL Injection syntax.
- `test_role_summary_mapping`: Đọc dữ liệu từ `pg_roles` thành `RoleSummary`.
- `test_permissions_matrix_structure`: Trả về đúng 4 schemas (`raw`, `staging`, `dwh`, `mart`).

- [ ] **Step 2: Chạy pytest để xác nhận test fails**

Run: `pytest backend/platform/tests/test_access_governance.py -v`
Expected: FAIL with `ModuleNotFoundError: No module named 'app.access_governance'`

- [ ] **Step 3: Cài đặt code `backend/platform/app/access_governance.py`**

Triển khai Pydantic models:
`RoleSummary`, `CreateUserRequest`, `UpdateUserRequest`, `SchemaPrivilege`, `PermissionsMatrixResponse`, `ActiveSession`, `RlsMapping`.
Triển khai class `AccessGovernanceService` sử dụng `psycopg2.sql.Identifier` và `psycopg2.sql.Literal`, kết nối với `pg_roles`, `information_schema.role_table_grants`, `pg_stat_activity`, và `dwh.dim_user_entity_access`.

- [ ] **Step 4: Chạy lại pytest xác nhận test pass**

Run: `pytest backend/platform/tests/test_access_governance.py -v`
Expected: ALL PASS

- [ ] **Step 5: Commit task 2**

```bash
git add backend/platform/app/access_governance.py backend/platform/tests/test_access_governance.py
git commit -m "feat(backend): implement access governance service and domain logic"
```

---

### Task 3: Backend API Endpoints Integration

**Files:**
- Modify: `backend/platform/app/api.py`
- Create: `backend/platform/tests/test_api_access_governance.py`

**Interfaces:**
- Consumes: `AccessGovernanceService` từ `app.access_governance`.
- Produces: FastAPI routes:
  - `GET /api/postgres/roles`
  - `POST /api/postgres/roles`
  - `PATCH /api/postgres/roles/{role_name}`
  - `DELETE /api/postgres/roles/{role_name}`
  - `GET /api/postgres/permissions-matrix`
  - `GET /api/postgres/activity`
  - `POST /api/postgres/activity/{pid}/terminate`
  - `GET /api/postgres/rls-mappings`
  - `POST /api/postgres/rls-mappings`
  - `DELETE /api/postgres/rls-mappings/{username}/{entity_code}`

- [ ] **Step 1: Viết test failing cho API routes**

Tạo `backend/platform/tests/test_api_access_governance.py` sử dụng `TestClient(app)`:
- `test_api_list_roles`: Trả về HTTP 200 và danh sách role.
- `test_api_create_and_delete_user`: Tạo `qa_temp_user`, kiểm tra 201/200, sau đó gọi DELETE 200.
- `test_api_delete_system_role_forbidden`: Gọi DELETE `/api/postgres/roles/postgres` trả về 400.
- `test_api_permissions_matrix`: Trả về HTTP 200 và schemas `raw`, `staging`, `dwh`, `mart`.
- `test_api_active_sessions`: Trả về HTTP 200 và danh sách sessions.

- [ ] **Step 2: Chạy pytest xác nhận test fails**

Run: `pytest backend/platform/tests/test_api_access_governance.py -v`
Expected: FAIL with 404 Not Found

- [ ] **Step 3: Thêm các endpoint vào `backend/platform/app/api.py`**

Tích hợp các endpoint vào `router` trong `backend/platform/app/api.py` gọi sang `AccessGovernanceService`.

- [ ] **Step 4: Chạy lại pytest xác nhận test pass**

Run: `pytest backend/platform/tests/test_api_access_governance.py -v`
Expected: ALL PASS

- [ ] **Step 5: Commit task 3**

```bash
git add backend/platform/app/api.py backend/platform/tests/test_api_access_governance.py
git commit -m "feat(api): expose postgres access governance endpoints"
```

---

### Task 4: Frontend Navigation & API Client

**Files:**
- Modify: `frontend/src/components/SidebarNav.tsx`
- Create: `frontend/src/lib/accessGovernanceApi.ts`

**Interfaces:**
- Consumes: Backend API routes `/api/postgres/*`.
- Produces:
  - Sidebar item `Database Access` trỏ đến `/postgres/access` với icon `ShieldCheck`.
  - TypeScript client functions: `fetchPgRoles`, `createPgUser`, `updatePgUser`, `deletePgUser`, `fetchPermissionsMatrix`, `fetchActiveSessions`, `terminateSession`, `fetchRlsMappings`, `grantRlsMapping`, `revokeRlsMapping`.

- [ ] **Step 1: Cài đặt `frontend/src/lib/accessGovernanceApi.ts`**

Khai báo types chuẩn TypeScript: `PgRole`, `PermissionsMatrix`, `ActiveSession`, `RlsMapping`.
Viết các async fetch helper với `NEXT_PUBLIC_PLATFORM_API_URL` và xử lý error toast chuẩn.

- [ ] **Step 2: Cập nhật `frontend/src/components/SidebarNav.tsx`**

Thêm icon `ShieldCheck` từ `lucide-react` và thêm link `{ href: "/postgres/access", label: "Database Access", icon: ShieldCheck }` trong mục `DATA MANAGEMENT`.

- [ ] **Step 3: Kiểm tra biên dịch TypeScript**

Run: `npm --prefix frontend run typecheck` (hoặc `npm --prefix frontend run build`)
Expected: PASS không lỗi syntax / type.

- [ ] **Step 4: Commit task 4**

```bash
git add frontend/src/components/SidebarNav.tsx frontend/src/lib/accessGovernanceApi.ts
git commit -m "feat(frontend): add database access navigation link and api client"
```

---

### Task 5: Frontend UI Page & Tab Components

**Files:**
- Create: `frontend/src/app/postgres/access/page.tsx`
- Create: `frontend/src/components/postgres/access/UsersTab.tsx`
- Create: `frontend/src/components/postgres/access/CreateUserDialog.tsx`
- Create: `frontend/src/components/postgres/access/MatrixTab.tsx`
- Create: `frontend/src/components/postgres/access/RlsTab.tsx`
- Create: `frontend/src/components/postgres/access/GrantEntityDialog.tsx`
- Create: `frontend/src/components/postgres/access/SessionsTab.tsx`

**Interfaces:**
- Consumes: `accessGovernanceApi.ts`, UI design system components (`Button`, `Tooltip`, `ConfirmDangerDialog`, `Toast`).
- Produces: Giao diện hoàn chỉnh `/postgres/access` với 4 tab:
  - `UsersTab`: 4 stat cards, filter, table roles, action dropdown, `CreateUserDialog`.
  - `MatrixTab`: Grid ma trận 4 layers, badge màu sắc theo loại quyền.
  - `RlsTab`: Quản lý mapping `dwh.dim_user_entity_access`, modal gán entity.
  - `SessionsTab`: Danh sách kết nối live, tự động refresh, modal ngắt query.

- [ ] **Step 1: Tạo `CreateUserDialog.tsx` và `UsersTab.tsx`**
- [ ] **Step 2: Tạo `MatrixTab.tsx`**
- [ ] **Step 3: Tạo `GrantEntityDialog.tsx` và `RlsTab.tsx`**
- [ ] **Step 4: Tạo `SessionsTab.tsx`**
- [ ] **Step 5: Tạo trang `frontend/src/app/postgres/access/page.tsx` kết nối 4 tabs**
- [ ] **Step 6: Kiểm tra build Frontend**

Run: `npm --prefix frontend run build`
Expected: Next.js build thành công (exit code 0).

- [ ] **Step 7: Commit task 5**

```bash
git add frontend/src/app/postgres/access/ frontend/src/components/postgres/access/
git commit -m "feat(frontend): implement database access hub page with 4 governance tabs"
```

---

### Task 6: E2E Playwright Automation & Visual Verification (MANDATORY GATE)

**Files:**
- Create: `frontend/scripts/verify_database_access_page.mjs`

**Interfaces:**
- Consumes: Running Frontend (http://localhost:3000) và Backend Platform API.
- Produces: Test report và visual screenshots:
  - `frontend/artifacts/screenshots/access_users_tab.png`
  - `frontend/artifacts/screenshots/access_create_user_modal.png`
  - `frontend/artifacts/screenshots/access_matrix_tab.png`
  - `frontend/artifacts/screenshots/access_rls_tab.png`
  - `frontend/artifacts/screenshots/access_sessions_tab.png`

- [ ] **Step 1: Tạo kịch bản Playwright `frontend/scripts/verify_database_access_page.mjs`**

Kịch bản thực hiện:
1. Mở trang `/postgres/access`.
2. Kiểm tra tab `Users & Roles` hiển thị danh sách roles hệ thống (`postgres`, `dlt_user`, `dbt_user`, `bi_user`). Chụp ảnh.
3. Nhấn "+ Create User", điền form user `test_analyst_playwright`, chọn role `bi_user`, nhấn Create. Chụp ảnh modal.
4. Kiểm tra user mới xuất hiện trên bảng.
5. Chuyển sang tab `Permissions Matrix`, xác nhận 4 schemas (`raw`, `staging`, `dwh`, `mart`). Chụp ảnh.
6. Chuyển sang tab `RLS Entity Access`. Chụp ảnh.
7. Chuyển sang tab `Active Sessions`. Chụp ảnh.
8. Dọn dẹp xoá user `test_analyst_playwright`.

- [ ] **Step 2: Chạy script Playwright**

Run: `node frontend/scripts/verify_database_access_page.mjs`
Expected: Tất cả assertions pass và 5 screenshots được tạo thành công.

- [ ] **Step 3: Commit task 6**

```bash
git add frontend/scripts/verify_database_access_page.mjs
git commit -m "test(e2e): add automated playwright verification for database access page"
```
