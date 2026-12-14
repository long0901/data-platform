# Design Spec: Database Access & Governance Hub (PostgreSQL Roles, Permissions, RLS & Sessions)

- **Date:** 2026-09-08
- **Status:** Approved by User (Brainstorming Phase Completed)
- **Path:** `docs/superpowers/specs/2026-09-08-database-access-governance-design.md`
- **Component:** Data Management (`frontend/src/app/postgres/access`, `backend/platform/app/api.py`, `backend/platform/app/access_governance.py`)

---

## 1. Executive Summary & Goals

Architype hiện đã hoàn thiện Data Catalog (`/postgres`) để duyệt schemas, tables, columns, preview và DDL. Tuy nhiên, tầng **Data Access Governance** (quản trị người dùng database, phân quyền ma trận 4 layers, cấp phát tài khoản phân tích an toàn, quản lý RLS entity access và giám sát active connections) chưa có giao diện trực quan và API chuyên biệt.

Tài liệu thiết kế này định hình trang **Database Access** mới nằm trong nhóm `DATA MANAGEMENT` trên Sidebar, cung cấp 4 module quản trị cốt lõi:
1. **Users & Roles Management**: Tạo, cấp phát mật khẩu, khoá/mở khoá (`LOGIN`/`NOLOGIN`), gia hạn (`VALID UNTIL`), gán role mẫu (`bi_user` - chỉ đọc `mart`), và xoá database users an toàn.
2. **4-Layer Permissions Matrix**: Trực quan hoá quyền hạn (`USAGE`, `SELECT`, `INSERT`, `UPDATE`, `DELETE`) trên 4 schemas (`raw`, `staging`, `dwh`, `mart`) của mọi role. Cảnh báo đỏ nếu phát hiện role thường có quyền ghi vào `raw`/`staging`.
3. **RLS Multi-Entity Access Mapping**: Giao diện CRUD trực tiếp trên bảng `dwh.dim_user_entity_access` để thực thi phân quyền PostgreSQL Native RLS theo chi nhánh/pháp nhân (`app.current_user`).
4. **Live Sessions Monitor (`pg_stat_activity`)**: Giám sát kết nối theo thời gian thực (PID, user, client IP, application name, query runtime) và cho phép ngắt kết nối (`pg_terminate_backend`) đối với các query bị treo hoặc chạy quá lâu.

---

## 2. Architecture & Data Flow

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                           Next.js 16 Web UI                                 │
│                   (/postgres/access - Database Access)                      │
│                                                                             │
│   [Tab 1: Roles & Users]  [Tab 2: Matrix]  [Tab 3: RLS]  [Tab 4: Sessions] │
└───────────────────────┬───────────────────────────────┬─────────────────────┘
                        │ HTTP REST (JSON)              │
                        ▼                               ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│                         FastAPI Platform API                                │
│                     (backend/platform/app/api.py)                           │
│           Role Service / Access Governance Engine / Activity Monitor        │
└───────────────────────┬─────────────────────────────────────────────────────┘
                        │ SQL / DCL (via platform_user with CREATEROLE)
                        ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│                         PostgreSQL 18 DWH (dwh)                             │
│  - System Catalogs: pg_roles, pg_auth_members, pg_stat_activity             │
│  - Information Schema: role_table_grants, role_usage_grants                 │
│  - Governance Tables: dwh.dim_user_entity_access, dwh.dim_entity            │
│  - Layer Schemas: raw, staging, dwh, mart                                   │
└─────────────────────────────────────────────────────────────────────────────┘
```

---

## 3. Backend Architecture & Security Model

### 3.1. Database Privilege Hardening (`platform_user`)
Để thực thi các lệnh DCL (`CREATE ROLE`, `ALTER ROLE`, `DROP ROLE`) mà **không cần quyền SUPERUSER**:
1. Role `platform_user` được cấp thuộc tính: `ALTER ROLE platform_user CREATEROLE;`
2. Cấp quyền cấp phát role `bi_user`: `GRANT bi_user TO platform_user WITH ADMIN OPTION;`
3. Cấp quyền huỷ tiến trình của người dùng khác: `GRANT pg_signal_backend TO platform_user;`
4. Migration script: `scripts/migrate_pg_access_governance.sh` và `backend/postgres/init/004_access_governance.sql` đảm bảo tính lũy thừa (idempotency) khi khởi tạo.

### 3.2. Chống SQL Injection & System Roles Protection
1. **Identifier Validation**:
   - `username` bắt buộc khớp regex: `^[a-zA-Z][a-zA-Z0-9_]{2,62}$`.
   - Tất cả câu lệnh DCL động sử dụng `psycopg2.sql.Identifier` và `psycopg2.sql.Literal` để đóng gói an toàn.
2. **Protected Roles Whitelist**:
   - Danh sách cấm sửa đổi/xoá: `['postgres', 'platform_user', 'airflow_user', 'dlt_user', 'dbt_user', 'bi_user']`.
   - Nếu bất kỳ request nào nhắm vào role trong danh sách trên $\implies$ Trả về HTTP `400 Bad Request` với thông báo `"Protected system role cannot be modified or dropped"`.
3. **Safe Drop Validation**:
   - Trước khi `DROP ROLE <username>`, backend kiểm tra `pg_stat_activity`. Nếu user đang có kết nối mở, yêu cầu đóng hoặc chủ động terminate trước khi drop.

### 3.3. Chi tiết API Specifications (`/api/postgres/*`)

| Endpoint | Method | Mô tả | Request Body / Query Params | Response |
|---|---|---|---|---|
| `/api/postgres/roles` | `GET` | Danh sách roles & users | None | `list[RoleSummary]` |
| `/api/postgres/roles` | `POST` | Tạo database user mới | `{ username, password, valid_until?, base_role }` | `RoleSummary` |
| `/api/postgres/roles/{role_name}` | `PATCH` | Khoá/mở khoá, đổi pass | `{ can_login?, password?, valid_until? }` | `RoleSummary` |
| `/api/postgres/roles/{role_name}` | `DELETE` | Xoá database user | None | `{ success: bool, message: str }` |
| `/api/postgres/permissions-matrix` | `GET` | Ma trận quyền 4 layers | None | `PermissionsMatrixResponse` |
| `/api/postgres/activity` | `GET` | Danh sách session đang active | None | `list[ActiveSession]` |
| `/api/postgres/activity/{pid}/terminate` | `POST` | Huỷ session/query | None | `{ success: bool, message: str }` |
| `/api/postgres/rls-mappings` | `GET` | Danh sách RLS Entity mappings | None | `list[RlsMapping]` |
| `/api/postgres/rls-mappings` | `POST` | Gán user vào entity | `{ username, entity_code, notes? }` | `RlsMapping` |
| `/api/postgres/rls-mappings/{username}/{entity_code}` | `DELETE` | Thu hồi quyền entity | None | `{ success: bool, message: str }` |

---

## 4. Frontend UI & Interaction Design

### 4.1. Navigation & Layout
- Tệp: `frontend/src/components/SidebarNav.tsx`
  - Thêm mục `Database Access` vào section `DATA MANAGEMENT`:
    - `href: "/postgres/access"`
    - `label: "Database Access"`
    - `icon: ShieldCheck`
- Trang chính: `frontend/src/app/postgres/access/page.tsx`
  - Header: Breadcrumb `Data Management / Database Access`, nút refresh, thông tin phiên bản Postgres 18.
  - Sub-navigation với 4 tabs:
    1. `Users & Roles` (Key: `users`)
    2. `Permissions Matrix` (Key: `matrix`)
    3. `RLS Entity Access` (Key: `rls`)
    4. `Active Sessions` (Key: `sessions`)

### 4.2. Tab Chi tiết & Components
1. **Tab 1: Users & Roles (`components/postgres/access/UsersTab.tsx`)**:
   - 4 Stat Cards: Total Roles, Active Users (`can_login = True`), Locked Accounts (`can_login = False`), Active Connections.
   - Nút `+ Create User` mở modal `CreateUserDialog`:
     - Tên đăng nhập (Validate regex).
     - Mật khẩu (Nút "Generate Password" 16 ký tự an toàn + nút show/hide).
     - Hạn sử dụng: Date picker hoặc checkbox "Never expire".
     - Gán role mẫu: `bi_user` (Read-only Mart) hoặc custom role.
   - Data Table: Cột Role, Type (Badge System / Custom), Login Status (Active / Locked), Expiry, Active Connections, Actions Menu (Đổi mật khẩu, Lock/Unlock, Delete).
2. **Tab 2: Permissions Matrix (`components/postgres/access/MatrixTab.tsx`)**:
   - Ma trận dạng lưới (Grid / Table):
     - Dòng: Các Roles.
     - Cột: 4 Schemas (`raw`, `staging`, `dwh`, `mart`).
     - Nội dung ô: Badges cho `USAGE`, `SELECT`, `INSERT`, `UPDATE`, `DELETE`.
     - Phân tầng màu sắc: Xanh lá cây cho Read-only Mart hợp lệ, Xanh dương cho ETL roles (`dbt_user`, `dlt_user`), Cảnh báo cam/đỏ nếu tài khoản thông thường có quyền ghi vào `raw`/`staging`.
3. **Tab 3: RLS Entity Access (`components/postgres/access/RlsTab.tsx`)**:
   - Quản trị bảng `dwh.dim_user_entity_access`.
   - Nút `+ Grant Entity Access` mở modal: Chọn Database User $\to$ Chọn Entity (`VN_CORP`, `SG_CORP` từ `dwh.dim_entity`) $\to$ Ghi chú (Notes).
   - Data Table: Username, Entity Code, Entity Name, Granted At, Notes, Action: Revoke.
4. **Tab 4: Active Sessions (`components/postgres/access/SessionsTab.tsx`)**:
   - Auto-refresh interval (5s / 10s / Pause).
   - Data Table: PID, Username, Client IP, Application Name, Duration (Seconds, format `mm:ss`, cảnh báo đỏ nếu query > 60s), State, SQL Query (Hiển thị rút gọn kèm modal xem full query).
   - Action: Nút "Kill Query" gọi modal `ConfirmDangerDialog` trước khi thực thi `terminate`.

---

## 5. Verification & Testing Strategy

### 5.1. Automated Backend Tests (Pytest)
- File kiểm thử: `backend/platform/tests/test_access_governance.py`
  - `test_list_roles`: Trả về đầy đủ roles và attributes.
  - `test_create_user_and_lifecycle`: Tạo user mới, khoá tài khoản, mở khoá, đổi password, xoá user.
  - `test_protected_system_roles`: Cố tình xoá `postgres`, `dlt_user`, `bi_user` $\to$ Nhận lỗi 400.
  - `test_sql_injection_defense`: Gửi username chứa ký tự đặc biệt hoặc SQL payload $\to$ Nhận lỗi 422/400.
  - `test_permissions_matrix`: Ma trận quyền hiển thị chính xác các schemas `raw`, `staging`, `dwh`, `mart`.
  - `test_rls_mapping_crud`: Gán entity cho user, đọc danh sách, và thu hồi quyền.
  - `test_active_sessions`: Lấy danh sách kết nối hiện tại.

### 5.2. Mandatory UI Verification (Playwright E2E & Visual Evidence)
- Biên dịch: `npm run build` trong `frontend/` đạt 100% không lỗi.
- Script Playwright: `frontend/scripts/verify_database_access_page.mjs`
  - Truy cập URL `http://localhost:3000/postgres/access`.
  - Tương tác click duyệt qua cả 4 tabs (*Users & Roles*, *Permissions Matrix*, *RLS Entity Access*, *Active Sessions*).
  - Thử mở form tạo user `analyst_test_e2e`, điền thông tin, gán `bi_user` và submit.
  - Xác nhận user mới hiển thị trên bảng, test khoá user, sau đó xoá sạch user test.
  - Chụp ảnh màn hình lưu lại làm bằng chứng trực quan nghiệm thu bắt buộc.
