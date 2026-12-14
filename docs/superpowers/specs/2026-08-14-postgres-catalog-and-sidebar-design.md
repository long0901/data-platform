# Design: Sidebar Trái & Trang /postgres (Postgres Catalog Browser & Editor)

- **Ngày**: 2026-08-14
- **Trạng thái**: Chờ duyệt (Pending Review)
- **Mục tiêu**: Thay thế top header bằng Sidebar điều hướng toàn app (nhóm section có nhãn uppercase, active highlight) và xây dựng trang `/postgres` theo phong cách Data Hub (tree schema → table/view, panel chính có breadcrumb + 5 tabs: Preview | Overview | Schema | DDL | Import CSV disabled, hỗ trợ 4 thao tác ghi DDL/DML V1: tạo/xóa schema, tạo/xóa table, tạo/xóa view, insert row).

---

## 1. Bối cảnh & Yêu cầu

### 1.1. Hiện trạng
- Platform FE hiện dùng top header inline trong `frontend/src/app/layout.tsx` với 4 liên kết (`/dlt`, `/dbt`, `/pipelines`, `/workspace`). Toàn app chạy theo chuẩn Light-mode, riêng Monaco editor đang hiển thị `vs-dark`.
- Backend (`platform-api` FastAPI) chưa có Postgres driver, chưa cấu hình credentials cho Postgres, chưa có endpoint catalog nào.
- PostgreSQL 18 database `dwh` hiện có 6 schema: `raw`, `raw_staging`, `staging`, `intermediate`, `dwh`, `mart`.
- Toàn bộ hạ tầng đã được gom về file duy nhất `docker-compose.yml`.

### 1.2. Mục tiêu kỹ thuật
1. **Sidebar trái**: Thay thế top header cho toàn app, chia section có label uppercase (`WORKSPACE`, `INGESTION`, `TRANSFORMATION`, `ORCHESTRATION`, `DATA MANAGEMENT`), highlight route active, tuân thủ token WCAG 2.2 (`min-h-target-md`).
2. **Catalog Backend**: Tạo role `platform_user` đủ quyền DDL/DML phân tầng, module `catalog.py` pure logic an toàn (SQL identifier quoting, parameterized values, column type allowlist, view query guard chống stacking, statement timeout 10s), các API endpoints `/api/pg/*`.
3. **Trang `/postgres`**: Giao diện Data Hub với Tree Schema/Table/View bên trái, Panel chính bên phải hiển thị Breadcrumb và 5 tab chức năng, cùng hệ thống Dialog thao tác DDL/DML V1 và Drop an toàn.

---

## 2. Thiết kế Kiến trúc & Chi tiết Kỹ thuật

### 2.1. Backend: Phân quyền Role `platform_user` & Script Migration
- **Role mới `platform_user`**:
  - `backend/postgres/init/001_roles.sh`:
    ```bash
    CREATE ROLE platform_user LOGIN PASSWORD '${PLATFORM_DB_PASSWORD}';
    ```
  - `backend/postgres/init/003_platform_user.sql`:
    ```sql
    \connect dwh
    GRANT CREATE ON DATABASE dwh TO platform_user;
    GRANT dlt_user TO platform_user;   -- kế thừa quyền trên schema dlt (raw, raw_staging)
    GRANT dbt_user TO platform_user;   -- kế thừa quyền trên schema dbt (staging, intermediate, dwh, mart)

    -- Bảng do platform_user tạo qua UI vẫn phải theo đúng luồng quyền phân tầng:
    ALTER DEFAULT PRIVILEGES FOR ROLE platform_user IN SCHEMA raw GRANT SELECT ON TABLES TO dbt_user;
    ALTER DEFAULT PRIVILEGES FOR ROLE platform_user IN SCHEMA mart GRANT SELECT ON TABLES TO bi_user;
    ```
- **Script Migration cho Volume hiện có (`scripts/migrate_pg_platform_user.sh`)**:
  - Thực thi idempotent SQL qua `docker compose exec -T postgres psql -U postgres` với block `DO $$ ... $$` kiểm tra `IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='platform_user')`.
- **Script kiểm thử (`scripts/verify_pg_init.sh`)**:
  - Bổ sung assertion kiểm tra role `platform_user`, membership `pg_has_role('platform_user', 'dbt_user', 'member')` và check `pg_default_acl` cho `platform_user` trên `raw` và `mart`.

### 2.2. Backend: Cấu hình, Dependencies & Settings
- **`docker-compose.yml`**:
  - Service `postgres`: thêm biến môi trường `PLATFORM_DB_PASSWORD: ${PLATFORM_DB_PASSWORD}`.
  - Service `platform-api`: thêm:
    ```yaml
    PLATFORM_PG_HOST: postgres
    PLATFORM_PG_PORT: "5432"
    PLATFORM_PG_DATABASE: dwh
    PLATFORM_PG_USERNAME: platform_user
    PLATFORM_PG_PASSWORD: ${PLATFORM_DB_PASSWORD}
    ```
- **`.env.example`**: Bổ sung `PLATFORM_DB_PASSWORD=CHANGE_ME_platform_user`.
- **`backend/platform/requirements.txt`**: Thêm `psycopg2-binary==2.9.10`.
- **`backend/platform/app/config.py`**:
  - Bổ sung fields: `pg_host="postgres"`, `pg_port=5432`, `pg_database="dwh"`, `pg_username: str | None = None`, `pg_password: str | None = None`.
  - Hàm `require_pg_creds(settings: Settings) -> tuple[str, str]` (lazy validation tại nơi dùng, không fail lúc import config).

### 2.3. Backend: Logic Module `app/catalog.py` (Pure Logic)
Pure logic, không import FastAPI / HTTP types.
- **Hằng số an toàn**:
  - `IDENT_RE = re.compile(r"^[a-z_][a-z0-9_]{0,62}$")` (lowercase-only, giới hạn 63 bytes của PG).
  - `FORBIDDEN_SCHEMAS = {"pg_catalog", "information_schema", "pg_toast"}` và mọi schema có tiền tố `pg_`.
  - `PROTECTED_SCHEMAS = {"raw", "raw_staging", "staging", "intermediate", "dwh", "mart"}` (chặn DROP SCHEMA).
  - `ALLOWED_COLUMN_TYPES = ["text", "varchar", "integer", "bigint", "numeric", "double precision", "boolean", "date", "timestamp", "timestamptz", "jsonb", "uuid"]`.
  - `MAX_PREVIEW_LIMIT = 500`.
- **Kết nối DB (`get_connection`)**:
  - `psycopg2.connect(connect_timeout=5, options="-c statement_timeout=10000")` với `autocommit = True`.
- **Đọc dữ liệu (Read Operations)**:
  - `list_schemas()`: Lấy schemas từ `pg_namespace`, lọc bỏ system schemas, gắn cờ `is_protected`.
  - `list_relations(schema)`: Truy vấn `pg_class` + `pg_namespace` (`relkind IN ('r', 'p', 'v', 'm')` map thành `"table"` | `"view"`).
  - `list_columns(schema, table)`: Truy vấn `pg_attribute` (`attnum > 0 AND NOT attisdropped`), format data type, nhận diện PK qua `pg_index`.
  - `preview(schema, table, limit=100)`: Truy vấn `SELECT * FROM schema.table LIMIT min(limit, 500)`, format value qua helper `_json_safe(v)` (`datetime`/`date` $\rightarrow$ ISO, `Decimal` $\rightarrow$ str, `UUID` $\rightarrow$ str, `bytes` $\rightarrow$ `"<binary>"`).
  - `overview(schema, table)`: Lấy `type`, `owner`. Nếu là table/matview: lấy `pg_total_relation_size()`, `reltuples` (estimate), `count(*)` chính xác (timeout trả `None`). Nếu là regular view (`relkind='v'`): `total_size_bytes = None`, không đếm dòng.
  - `build_ddl(schema, table)`: View dùng `pg_get_viewdef(c.oid, true)`; Table dựng câu `CREATE TABLE` từ cột, kiểu, nullable, default và constraint (`pg_get_constraintdef`).
- **Ghi dữ liệu (Write Operations)**:
  - `create_schema(name)`: validate tên qua `IDENT_RE`, thực thi `CREATE SCHEMA {name}`.
  - `drop_schema(name, cascade=False)`: chặn `PROTECTED_SCHEMAS`, thực thi `DROP SCHEMA {name} [CASCADE]`.
  - `create_table(schema, name, columns)`: validate tên, allowlist data types, build `CREATE TABLE {schema}.{name} (...)`.
  - `drop_table(schema, name)`: thực thi `DROP TABLE {schema}.{name}`.
  - `create_view(schema, name, select_sql)`: sanitize loại bỏ 1 dấu `;` ở cuối; nếu chuỗi vẫn còn dấu `;` $\rightarrow$ reject (chống SQL query stacking); kiểm tra SQL bắt đầu bằng `select` hoặc `with`; thực thi `CREATE VIEW {schema}.{name} AS {select_sql}`.
  - `drop_view(schema, name)`: thực thi `DROP VIEW {schema}.{name}`.
  - `insert_row(schema, table, values)`: lấy danh sách cột thực tế từ DB để reject key lạ; dựng `INSERT INTO {schema}.{table} (cols...) VALUES (%s...)`.

### 2.4. Backend: API Endpoints & Error Mapping (`app/api.py`)
- Router có dependency `check_token` tự động bảo vệ mọi endpoint mới.
- **Endpoints Catalog**:
  | Method | Path | Mô tả |
  |---|---|---|
  | `GET` | `/api/pg/schemas` | Danh sách schema `{schemas: [{name, owner, is_protected}]}` |
  | `GET` | `/api/pg/schemas/{s}/tables` | Danh sách relation `{tables: [{name, type: "table"\|"view", owner}]}` |
  | `GET` | `/api/pg/schemas/{s}/tables/{t}/columns` | Cột `{columns: [{ordinal, name, data_type, nullable, default, is_primary_key}]}` |
  | `GET` | `/api/pg/schemas/{s}/tables/{t}/preview?limit=100` | Dữ liệu mẫu `{columns, rows, truncated}` |
  | `GET` | `/api/pg/schemas/{s}/tables/{t}/overview` | Tổng quan `{row_estimate, exact_row_count, total_size_bytes, type, owner}` |
  | `GET` | `/api/pg/schemas/{s}/tables/{t}/ddl` | DDL `{ddl: str}` |
  | `POST` | `/api/pg/schemas` | Tạo schema (body: `{name}`) |
  | `DELETE` | `/api/pg/schemas/{s}?cascade=false` | Xóa schema (403 nếu protected) |
  | `POST` | `/api/pg/schemas/{s}/tables` | Tạo table (body: `{name, columns: [...]}`) |
  | `DELETE` | `/api/pg/schemas/{s}/tables/{t}` | Xóa table |
  | `POST` | `/api/pg/schemas/{s}/views` | Tạo view (body: `{name, sql}`) |
  | `DELETE` | `/api/pg/schemas/{s}/views/{v}` | Xóa view |
  | `POST` | `/api/pg/schemas/{s}/tables/{t}/rows` | Insert row (body: `{values: dict}`) |
- **Helper `_map_pg_error`**:
  - `ValueError` $\rightarrow$ 400 hoặc 403 (schema protected).
  - `OperationalError` $\rightarrow$ 502 generic (log server-side, không lộ thông tin host/connection ra client).
  - `InsufficientPrivilege` $\rightarrow$ 403.
  - `DuplicateSchema` / `DuplicateTable` $\rightarrow$ 409 Conflict.
  - `UndefinedTable` / `InvalidSchemaName` $\rightarrow$ 404 Not Found.
  - Các lỗi `psycopg2.Error` khác $\rightarrow$ 400 kèm dòng đầu lỗi từ Postgres.

---

### 2.5. Frontend: Sidebar Trái & Layout
- **Design Tokens**:
  - `frontend/src/app/globals.css`: `--size-sidebar: 240px;`.
  - `frontend/tailwind.config.ts`: `width: { sidebar: "var(--size-sidebar)" }`.
- **Component `SidebarNav.tsx`**:
  - "use client" với `usePathname()`.
  - Section chia nhóm có tiêu đề uppercase: `WORKSPACE` (`/workspace`), `INGESTION` (`/dlt`), `TRANSFORMATION` (`/dbt`), `ORCHESTRATION` (`/pipelines`), `DATA MANAGEMENT` (`/postgres`).
  - Active style: `pathname === href || pathname.startsWith(href + "/")` $\rightarrow$ `bg-blue-50 text-primary font-medium`.
  - Tuân thủ WCAG 2.2 target size: `min-h-target-md` (40px).
- **Layout `frontend/src/app/layout.tsx`**:
  - Chuyển thành 2 cột: `<aside className="sticky top-0 z-sticky-header h-screen w-sidebar shrink-0 overflow-y-auto border-r border-border bg-surface">` và `<main className="min-w-0 flex-1">{children}</main>`.
  - Các trang cũ dùng `PageContainer` sẽ tự căn giữa bên trong `<main>`.

---

### 2.6. Frontend: Data Layer & Tiện ích
- **`frontend/src/lib/pgApi.ts`**:
  - Định nghĩa TypeScript types (`PgSchema`, `PgRelation`, `PgColumn`, `PgPreview`, `PgOverview`).
  - Hàm gọi API (`pgListSchemas`, `pgListTables`, `pgColumns`, `pgPreview`, `pgOverview`, `pgDdl`, `pgCreateSchema`, `pgDropSchema`, `pgCreateTable`, `pgDropTable`, `pgCreateView`, `pgDropView`, `pgInsertRow`).
  - `describePgError(e)`: ánh xạ status 502/403/409/404/400 sang thông báo tiếng Việt rõ ràng.
- **`frontend/src/lib/format.ts`**:
  - Thêm `formatBytes(bytes: number): string` chuẩn hóa tiếng Việt (B, KB, MB, GB, TB).
- **`frontend/src/components/MonacoYaml.tsx`**:
  - Đổi `theme="vs-dark"` sang `theme="vs"` (Light mode đồng bộ toàn app).
  - Thêm prop `height?: number | string` (mặc định `400`).
- **`frontend/src/components/ui/Modal.tsx`**:
  - Thêm prop `size?: "md" | "lg"` (`max-w-lg` | `max-w-3xl`).

---

### 2.7. Frontend: Trang `/postgres` & Sub-components
- **Cấu trúc màn hình (`frontend/src/app/postgres/page.tsx`)**:
  - Layout 2 cột: Tree schema bên trái (`w-72 border-r bg-surface h-screen sticky top-0 overflow-y-auto`) + Main Content bên phải (`min-w-0 flex-1 px-6 py-6`).
  - State quản lý: `selected: { schema: string, table?: string, type?: "table" | "view" }`, `activeTab: "preview" | "overview" | "schema" | "ddl" | "import"`, `treeVersion: number` (reload tree sau khi ghi), các trạng thái dialog.
- **Components thư mục `frontend/src/components/postgres/`**:
  1. `SchemaTree.tsx`: Danh sách schema, lazy-load tables/views khi expand, nút refresh, nút "+ Schema", dropdown menu ⋮ từng node.
  2. `NodeMenu.tsx`: Dropdown menu tùy biến (z-dropdown, đóng khi outside click / Escape). Thao tác:
     - Schema: Tạo bảng, Tạo view, Xóa schema.
     - Table: Thêm dữ liệu (Insert row), Xóa bảng.
     - View: Xóa view.
  3. `CatalogTabs.tsx`: Render 5 tabs. Tab `Import CSV` ở trạng thái disabled (`text-text-disabled`, tooltip "Sắp ra mắt").
  4. `PreviewTab.tsx`: Bảng dữ liệu 100 dòng, header cell hiển thị tên cột + kiểu dữ liệu nhỏ bên dưới, giá trị `NULL` mờ, toolbar có nút Refresh + "Thêm dữ liệu".
  5. `OverviewTab.tsx`: Hiển thị số dòng (`formatNumber`, chú thích "(ước lượng)" nếu dùng estimate), dung lượng (`formatBytes`), loại relation, schema, owner.
  6. `SchemaTab.tsx`: Bảng danh sách cột: ordinal (#), tên, kiểu dữ liệu, nullable, default value, badge Primary Key.
  7. `DdlTab.tsx`: `MonacoYaml` ở chế độ read-only, `language="sql"`.
  8. `CreateSchemaDialog.tsx`: Modal tạo schema, validate regex `^[a-z_][a-z0-9_]*$`.
  9. `CreateTableDialog.tsx`: Modal tạo bảng kèm dynamic column builder (tên cột, type `<select>` từ allowlist, nullable checkbox, PK checkbox, nút xóa dòng, nút "+ Thêm cột").
  10. `CreateViewDialog.tsx`: Modal `size="lg"`, nhập tên view + `MonacoYaml` editable SQL.
  11. `InsertRowDialog.tsx`: Modal dynamic form theo danh sách cột của bảng (field nullable có checkbox NULL, boolean dùng select true/false, field rỗng bỏ qua để nhận DEFAULT DB).
  12. `DropSchemaDialog.tsx`: Modal xóa schema yêu cầu gõ lại đúng tên schema + checkbox xác nhận `CASCADE` kèm cảnh báo.
  - Drop table / drop view sử dụng component có sẵn `ConfirmDangerDialog` với `expectedInput` = tên table/view.

---

## 3. Kế hoạch Kiểm thử & Xác minh (Verification Plan)

### 3.1. Automated Unit & Integration Tests (Backend)
- **`tests/test_catalog.py`**:
  - Test validation regex identifier, cấm `pg_*` / protected schema, allowlist kiểu dữ liệu.
  - Test SQL view query guard (reject nếu còn `;`, reject nếu không bắt đầu bằng SELECT/WITH).
  - Test DDL builder với mock DB cursor.
- **`tests/test_catalog_api.py`**:
  - Sử dụng `TestClient` với monkeypatch `catalog.get_connection`.
  - Verify error status mapping: 409 (Conflict), 403 (Protected/Forbidden), 502 (DB down), 401 (Auth token missing/invalid), 404 (Not found).
- **`tests/test_catalog_integration.py`**:
  - Chạy round-trip live DB khi có biến môi trường `PLATFORM_TEST_PG_DSN`.

### 3.2. Static Analysis & Frontend Typecheck
- Frontend: `npm run lint` && `npm run typecheck` (không vi phạm arbitrary Tailwind values hay TypeScript errors).
- Backend: `pytest backend/platform/tests`.

### 3.3. Xác minh Hệ thống (Manual & E2E)
1. Chạy `bash scripts/migrate_pg_platform_user.sh` trên volume Postgres hiện tại $\rightarrow$ Chạy `bash scripts/verify_pg_init.sh` để xác nhận role và default acl.
2. Khởi động stack: `docker compose up -d --build platform-api platform-web`.
3. Kiểm tra API bằng `curl` có token:
   - `GET /api/pg/schemas` $\rightarrow$ 200 OK.
   - Thử nghiệm vòng đời: Tạo schema tạm `test_tmp` $\rightarrow$ Tạo table $\rightarrow$ Insert row $\rightarrow$ Preview $\rightarrow$ Xóa schema.
   - Negative test: `DELETE /api/pg/schemas/raw` $\rightarrow$ 403 Forbidden; `GET /api/pg/schemas/pg_catalog/tables` $\rightarrow$ 400 Bad Request.
4. Kiểm tra Web UI trên trình duyệt (`http://localhost:3010`):
   - Sidebar hiển thị đầy đủ 5 sections, active state highlight chính xác khi chuyển qua lại giữa các route.
   - 4 trang cũ (`/workspace`, `/dlt`, `/dbt`, `/pipelines`) hiển thị chuẩn xác trong khung layout mới.
   - Trang `/postgres`: Duyệt tree, xem 4 tabs hoạt động chuẩn trên schema `raw`/`mart`, thực hiện đủ 4 thao tác ghi qua Dialogs, tab Import CSV hiển thị disabled đúng yêu cầu.
