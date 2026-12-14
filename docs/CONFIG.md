# Tài liệu Kiến trúc Cấu hình (Configuration & Secrets Matrix)

Tài liệu này là **Single Source of Truth** tra cứu toàn bộ các biến môi trường, tham số cấu hình tĩnh, cơ chế bí mật (Secrets), và quy tắc phân bổ ngữ cảnh trong hệ thống **archetype Data Platform**.

---

## 1. Triết lý Quản trị Cấu hình (Architecture Rationale)

Hệ thống tuân thủ mô hình vận hành **Single-VM Docker Compose** với 3 cấp độ phân tách rõ ràng:

1. **`docker-compose.yml` (Single Source of Truth cho Cấu hình)**:
   - Chứa toàn bộ tham số tĩnh, tuning hiệu năng, endpoint nội bộ giữa các container (`postgres:5432`, `redis:6379`).
   - Mọi biến không nhạy cảm đều có giá trị mặc định dạng `${VAR:-default}`.
2. **`.env` (gitignored — Secrets & Per-Deployment Overrides)**:
   - Chứa 11 biến nhạy cảm (mật khẩu DB, Redis, Fernet key, Secret key, API token).
   - Chứa cấu hình điều chỉnh theo máy chủ triển khai (`HOST_BIND`, các cổng port mapping trên host).
   - Tất cả biến secrets đều có guard fail-fast `${VAR:?VAR required in .env}` để ngăn container khởi động khi thiếu biến.
3. **`platform-connections.env` (gitignored — Secret-by-Reference)**:
   - Chứa SQLAlchemy URLs thật của các nguồn dữ liệu bên ngoài (`PLATFORM_CONN_<NAME>`).
   - Chỉ nạp duy nhất vào `airflow-worker` qua `env_file`. `platform-api` hoàn toàn không tiếp cận credentials này.

> **Tại sao KHÔNG tách thêm file `config.env` riêng?**
> - Cơ chế `env_file:` của Docker Compose **không hỗ trợ nội suy biến** (variable interpolation).
> - Tránh ma trận ưu tiên 3 tầng (`environment:` > `env_file:` > `.env` > image default) gây khó khăn cho việc đối soát cấu hình.
> - Đồng nhất với cách phân phối chính thức của dự án Apache Airflow upstream.

---

## 2. Ma trận Toàn diện các Biến Môi trường

### 2.1. Nhóm Bí mật (Secrets — Khai báo tại `.env`)

| Tên biến | Bắt buộc? | Vị trí khai báo | Giá trị mẫu / Lệnh sinh | Dịch vụ tiêu thụ | Mục đích & Ghi chú |
| :--- | :---: | :--- | :--- | :--- | :--- |
| `POSTGRES_PASSWORD` | **Có** | `.env` | `openssl rand -hex 16` | `postgres` | Mật khẩu superuser `postgres`. Chỉ dùng bootstrap nội bộ. |
| `AIRFLOW_DB_PASSWORD` | **Có** | `.env` | `openssl rand -hex 16` | `postgres`, Airflow (all) | Mật khẩu `airflow_user` kết nối metadata DB `airflow`. |
| `DLT_DB_PASSWORD` | **Có** | `.env` | `openssl rand -hex 16` | `postgres`, `airflow-worker` | Mật khẩu `dlt_user` ghi dữ liệu vào schema `raw`. |
| `DBT_DB_PASSWORD` | **Có** | `.env` | `openssl rand -hex 16` | `postgres`, `airflow-worker` | Mật khẩu `dbt_user` đọc `raw`, ghi `staging/intermediate/dwh/mart`. |
| `BI_DB_PASSWORD` | **Có** | `.env` | `openssl rand -hex 16` | `postgres` | Mật khẩu `bi_user` dành cho Power BI / Analysts (chỉ đọc `mart`). Không có consumer nội bộ stack. |
| `PLATFORM_DB_PASSWORD`| **Có** | `.env` | `openssl rand -hex 16` | `postgres`, `platform-api` | Mật khẩu `platform_user` (catalog browser DDL/DML). |
| `REDIS_PASSWORD` | **Có** | `.env` | `openssl rand -hex 16` | `redis`, Airflow (all) | Mật khẩu Celery broker & result backend. |
| `AIRFLOW_FERNET_KEY` | **Có** | `.env` | `python3 -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"` | Airflow (all) | Khóa mã hóa 32-byte Fernet cho Airflow connection passwords. |
| `AIRFLOW_SECRET_KEY` | **Có** | `.env` | `openssl rand -base64 32` | Airflow (all) | Khóa ký JWT session cho Web UI và API Server. |
| `AIRFLOW_ADMIN_PASSWORD`| **Có** | `.env` | `openssl rand -hex 16` | `airflow-init`, `platform-api` | Mật khẩu tài khoản `admin` Airflow Web UI / API. |
| `PLATFORM_API_TOKEN` | Tùy chọn | `.env` | `openssl rand -hex 24` | `platform-api`, `platform-web` | Token xác thực API qua header `X-API-Token`. Để trống `""` = dev mode không auth. |

---

### 2.2. Nhóm Cấu hình Triển khai (Deployment Overrides — Khai báo tại `.env`)

| Tên biến | Bắt buộc? | Default Compose | Dịch vụ tiêu thụ | Mục đích & Ngữ cảnh |
| :--- | :---: | :--- | :--- | :--- |
| `HOST_BIND` | Không | `0.0.0.0` | `platform-web`, `platform-api`, `airflow-api-server` | Địa chỉ IP máy host để bind các cổng public. |
| `AIRFLOW_UI_PORT` | Không | `8080` | `airflow-api-server` | Cổng host truy cập giao diện Airflow Web UI. |
| `PLATFORM_API_PORT` | Không | `8010` | `platform-api` | Cổng host truy cập Platform FastAPI (`/docs`). |
| `PLATFORM_WEB_PORT` | Không | `3010` | `platform-web` | Cổng host truy cập giao diện Next.js Web UI. |
| `POSTGRES_DEV_PORT` | Không | `15432` | `postgres` | Cổng host loopback (chỉ bind `127.0.0.1`) cho DBeaver/tests/venv. |
| `AIRFLOW_ADMIN_USER` | Không | `admin` | `airflow-init`, `platform-api` | Tên đăng nhập Admin Airflow. |
| `PLATFORM_CONNECTION_NAMES`| Không | `navision_prod,mysql_orders` | `platform-api` | Danh sách tên kết nối hợp lệ để validator kiểm tra bundle. |

---

### 2.3. Nhóm Kết nối Secret-by-Reference (`platform-connections.env`)

| Tên biến | Vị trí | Định dạng URL | Dịch vụ tiêu thụ |
| :--- | :--- | :--- | :--- |
| `PLATFORM_CONN_<TÊN>` | `platform-connections.env` | `postgresql+psycopg2://user:pass@host/db`<br>`mysql+pymysql://user:pass@host/db`<br>`mssql+pymssql://user:pass@host/db` | Duy nhất `airflow-worker` |

---

### 2.4. Nhóm Cấu hình Tĩnh Nội bộ (Hardcoded trong `docker-compose.yml`)

Các biến này được cố định trong `docker-compose.yml` để đảm bảo hệ thống vận hành đúng kiến trúc:

- **Postgres Endpoint cho Ingestion/Transform**:
  - `DESTINATION__POSTGRES__CREDENTIALS__HOST: postgres`
  - `DESTINATION__POSTGRES__CREDENTIALS__PORT: '5432'`
  - `DESTINATION__POSTGRES__CREDENTIALS__DATABASE: dwh`
  - `DESTINATION__POSTGRES__CREDENTIALS__USERNAME: dlt_user`
  - `DBT_PG_HOST: postgres`
  - `DBT_PG_PORT: '5432'`
  - `DBT_PG_DATABASE: dwh`
  - `DBT_PG_USER: dbt_user`
  - `DBT_PROFILES_DIR: /opt/dbt`
- **Airflow Core Tuning**:
  - `AIRFLOW__CORE__EXECUTOR: CeleryExecutor`
  - `AIRFLOW__CORE__AUTH_MANAGER: ...FabAuthManager`
  - `AIRFLOW__CORE__DAGS_ARE_PAUSED_AT_CREATION: 'true'`
  - `AIRFLOW__CORE__LOAD_EXAMPLES: 'false'`
  - `AIRFLOW__DAG_PROCESSOR__MIN_FILE_PROCESS_INTERVAL: '10'`
- **Platform API Internal Settings**:
  - `PLATFORM_WORKSPACE_DIR: /opt/platform/workspace`
  - `PLATFORM_AIRFLOW_API_URL: http://airflow-api-server:8080`
  - `PLATFORM_PG_HOST: postgres`, `PORT: 5432`, `DATABASE: dwh`, `USERNAME: platform_user` *(Lưu ý: Defaults trong `backend/platform/app/config.py` được pin bởi unit test `test_config_pg.py`, không tự ý đổi)*.
- **Platform Web Internal Proxy**:
  - `PLATFORM_API_URL: http://platform-api:8000` (dùng nội bộ container Next.js proxy route `/api/[...path]`).

---

## 3. Kiến trúc "2 Họ Default" (Host-venv vs Container)

Hệ thống duy trì 2 ngữ cảnh thực thi với 2 bộ default tọa độ database:

```
┌────────────────────────────────────────────────────────┐
│ Ngữ cảnh 1: MÁY HOST (Local venv / DBeaver / Scripts) │
│ - Host: localhost                                      │
│ - Port: 15432 (POSTGRES_DEV_PORT loopback)             │
│ - File áp dụng: backend/dbt/profiles.yml (tracked)     │
│                 backend/dlt/.dlt/secrets.toml (untracked)
└────────────────────────────────────────────────────────┘

┌────────────────────────────────────────────────────────┐
│ Ngữ cảnh 2: DOCKER CONTAINER (Worker / Airflow / Prod) │
│ - Host: postgres                                       │
│ - Port: 5432                                           │
│ - File áp dụng: docker-compose.yml                     │
│                 backend/dbt/profiles.yml.example       │
└────────────────────────────────────────────────────────┘
```

---

## 4. Quy định Bảo mật File & Quyền Hạn (File Permissions)

Trên máy chủ Linux production, bắt buộc thiết lập quyền chỉ đọc/ghi cho chủ sở hữu:

```bash
chmod 600 .env platform-connections.env
chmod 700 .
```

---

## 5. Hạng mục Hoãn lại (Deferred Items)

- **Dedicated Airflow Service Account**: Hiện `platform-api` dùng fallback tài khoản Admin Airflow. Hook `${PLATFORM_AIRFLOW_USERNAME:-...}` đã sẵn sàng để cấu hình tài khoản riêng khi cần.
- **Docker Swarm / Kubernetes `/run/secrets`**: Tạm thời hoãn lại cho tới khi nâng cấp lên cụm multi-node. Mô hình `.env` + `platform-connections.env` với `chmod 600` là tối ưu cho Single-VM.
