# Design: Tổ chức lại Cấu hình (Config) vs Bí mật (Secrets) Chuẩn Production

- **Ngày**: 2026-08-14
- **Trạng thái**: Chờ duyệt (Pending Review)
- **Mục tiêu**: Tái tổ chức cấu trúc quản lý biến môi trường, bảo mật thông tin nhạy cảm, loại bỏ secret leaks trong git history, và tài liệu hóa toàn diện hệ thống cấu hình.

---

## 1. Triết lý Thiết kế (Config vs Secrets)

Đối với hệ thống Data Platform chạy trên **1 VM với Docker Compose**:
1. **File `docker-compose.yml` là Single Source of Truth cho Configuration**:
   - Toàn bộ tham số cấu hình tĩnh hoặc không nhạy cảm (tên host/port nội bộ `postgres:5432`, `redis:6379`, Airflow concurrency, executor tuning, DAG processing intervals) được định nghĩa trực tiếp trong Compose dưới dạng literal hoặc `${VAR:-default}`.
   - **Không tạo thêm file `config.env` riêng**: Tránh ma trận độ ưu tiên phức tạp (`environment` > `env_file` > `.env` > image default) và tránh lỗi không thể nội suy biến trong `env_file:`.
2. **File `.env` (gitignored) dành riêng cho Secrets & Per-Deployment Overrides**:
   - Chứa mật khẩu database, token bí mật, JWT secret, Fernet encryption key.
   - Chứa các biến cấu hình ràng buộc theo từng deployment (`HOST_BIND`, các cổng host port, danh sách connection names).
3. **File `platform-connections.env` (gitignored) dành riêng cho Worker Database URLs**:
   - Áp dụng mô hình *Secret-by-Reference*: Worker nạp credentials thực tế qua `env_file:`, Platform API chỉ nhận danh sách tên để validate bundle.

---

## 2. Các điểm kỹ thuật cần xử lý

### 2.1. Phase A — Vệ sinh & Gia cố Bảo mật (Security Hardening)
1. **A1. Gỡ tracking `secrets.toml` & Rotate password `dlt_user`**:
   - Thực hiện `git rm --cached backend/dlt/.dlt/secrets.toml` để ngừng theo dõi file trên git nhưng giữ lại file trên đĩa cho venv host.
   - Rotate mật khẩu: Sinh mật khẩu ngẫu nhiên mới $\rightarrow$ Chạy lệnh `ALTER ROLE dlt_user PASSWORD '...'` trong container Postgres $\rightarrow$ Cập nhật `DLT_DB_PASSWORD` trong `.env` và `password` trong `backend/dlt/.dlt/secrets.toml`.
   - Đảm bảo `backend/dlt/.dlt/secrets.toml.example` chỉ chứa placeholder `CHANGE_ME`.
   - Ghi nhận trong `SECURITY.md`: Mật khẩu cũ `dlt123` đã bị lộ trong git history và đã được rotate ngay lập tức.

2. **A2. Bổ sung Guard `:?` (Fail-Fast) cho mọi Secret Interpolation trong `docker-compose.yml`**:
   - Chuyển tất cả `${SECRET_VAR}` trần sang dạng `${SECRET_VAR:?SECRET_VAR required in .env}`:
     - `POSTGRES_PASSWORD`
     - `AIRFLOW_DB_PASSWORD`
     - `REDIS_PASSWORD`
     - `AIRFLOW_FERNET_KEY`
     - `AIRFLOW_SECRET_KEY`
     - `DLT_DB_PASSWORD`
     - `DBT_DB_PASSWORD`
     - `BI_DB_PASSWORD`
     - `PLATFORM_DB_PASSWORD`
     - `AIRFLOW_ADMIN_PASSWORD`
   - *Ngoại lệ*: Giữ nguyên `PLATFORM_API_TOKEN: ${PLATFORM_API_TOKEN:-}` vì chuỗi rỗng biểu thị chế độ dev-mode có chủ đích.

3. **A3. Che giấu mật khẩu Redis khỏi `docker inspect` Process Args**:
   - Chuyển `command: redis-server --requirepass ${REDIS_PASSWORD}` sang:
     ```yaml
     command: ["sh", "-c", 'exec redis-server --requirepass "$$REDIS_PASSWORD"']
     environment:
       REDIS_PASSWORD: ${REDIS_PASSWORD:?REDIS_PASSWORD required in .env}
     healthcheck:
       test: ["CMD-SHELL", 'REDISCLI_AUTH="$$REDIS_PASSWORD" redis-cli ping | grep -q PONG']
     ```
   - Tránh lộ mật khẩu trong trường `Config.Cmd` / `Args` khi ai đó chạy `docker inspect`.

4. **A4. Chuẩn hóa Service Account Platform $\rightarrow$ Airflow**:
   - Cấu hình nested fallback trong `platform-api`:
     ```yaml
     PLATFORM_AIRFLOW_USERNAME: ${PLATFORM_AIRFLOW_USERNAME:-${AIRFLOW_ADMIN_USER:-admin}}
     PLATFORM_AIRFLOW_PASSWORD: ${PLATFORM_AIRFLOW_PASSWORD:-${AIRFLOW_ADMIN_PASSWORD:?AIRFLOW_ADMIN_PASSWORD required in .env}}
     ```

5. **A5. Khuyến nghị Quyền File**:
   - Hướng dẫn và thực thi `chmod 600 .env platform-connections.env`.

---

### 2.2. Phase B — Tái cấu trúc Tài liệu & Ma trận Cấu hình (Documentation & Standards)
1. **B1. Viết lại `.env.example` thành 2 Section rõ ràng**:
   - **Section 1: SECRETS (Bắt buộc)**: 11 biến nhạy cảm kèm hướng dẫn lệnh sinh giá trị chuẩn (Fernet key qua python cryptography, secret key qua openssl).
   - **Section 2: DEPLOYMENT CONFIG (Tùy chọn)**: Các port bind, IP bind, connection names, backup dir.
2. **B2. Tạo tài liệu Ma trận Cấu hình [`docs/CONFIG.md`](docs/CONFIG.md)**:
   - Bảng tra cứu toàn diện: `Tên biến | Bắt buộc/Secret? | Khai báo ở đâu | Giá trị Default | Dịch vụ sử dụng | Mô tả / Ngữ cảnh`.
   - Ghi lại kiến trúc 2 họ default (Host vs Container) và lý do từ chối tách `config.env`.
3. **B3. Gắn Header Ngữ cảnh cho `profiles.yml` và `profiles.yml.example`**:
   - `backend/dbt/profiles.yml`: Ghi chú ngữ cảnh **HOST** (`localhost:15432` cho venv dev máy host).
   - `backend/dbt/profiles.yml.example`: Ghi chú ngữ cảnh **CONTAINER** (`postgres:5432` bake vào worker image).

---

## 3. Kế hoạch Kiểm thử & Xác minh (Verification Plan)

1. **Kiểm tra Git Untrack & Secrets**:
   - `git ls-files | grep secrets.toml` chỉ ra `secrets.toml.example`.
   - `git check-ignore backend/dlt/.dlt/secrets.toml` trả về matched ignore.
2. **Kiểm tra Guard Fail-Fast**:
   - Test boot với `.env` thiếu biến $\rightarrow$ Docker Compose phải báo lỗi `... required in .env` và dừng ngay lập tức.
3. **Kiểm tra Redis Secret Obfuscation**:
   - `docker inspect archetype-dp-redis-1 --format '{{json .Config.Cmd}}'` chỉ thấy chuỗi `$$REDIS_PASSWORD`.
4. **Kiểm tra Integration & End-to-End**:
   - `bash scripts/verify_pg_init.sh` $\rightarrow$ PASS.
   - `bash scripts/e2e_elt.sh` $\rightarrow$ PASS (18/18 dbt models/tests với password dlt_user mới).
   - `pytest backend/platform/tests` $\rightarrow$ PASS.
