# Design Spec: Security Critical Pack (B1 - B5)

**Tài liệu thiết kế**: Vá các lỗ hổng bảo mật trọng yếu và tăng cường an toàn hệ thống (Gói 1: B1 → B5).

---

## 1. Bối cảnh & Mục Tiêu

Hệ thống Archetype Data Platform có kiến trúc móng vững chắc (Plan/Apply/Rollback, PG18 5-schema isolation, CeleryExecutor), tuy nhiên đang tồn tại một số điểm hở về bảo mật và an toàn dữ liệu cần được triệt tiêu ngay:
1. **B1 (CRITICAL)**: SQL Injection trong `catalog.py` khi thêm hoặc sửa cột có giá trị `DEFAULT`.
2. **B2 (CRITICAL)**: Phơi các port 8010, 3010, 8080 ra ngoài mạng công cộng (`HOST_BIND=0.0.0.0`) và thiếu token mẫu trong cấu hình `.env.example`.
3. **B3 (HIGH)**: SQL Injection bậc 2 qua `dest_table` / `table` trong `ingestion_status.py` do thiếu kiểm tra `NAME_RE` trong `validator.py`.
4. **B4 (HIGH)**: RCE chain qua `notify_command` khi nạp trực tiếp chuỗi thô vào `BashOperator` của Airflow.
5. **B5 (HIGH)**: Thao tác xóa Source ở `/dlt` và `/dlt/[source]` luôn ép buộc `force=true`, xuyên qua khóa 423 (Active Run) mà không có xác nhận cấp 2 từ người dùng.

---

## 2. Thiết Kế Chi Tiết Từng Hạng Mục

### 2.1. B1: Tham số hóa & Whitelist an toàn cho DEFAULT Expression (`catalog.py`)
- **File**: `backend/platform/app/catalog.py`
- **Cơ chế**:
  - Viết hàm `_format_safe_default(default: Any) -> sql.Composable`:
    - Nếu `isinstance(default, (int, float, bool))`: trả về `sql.Literal(default)`.
    - Nếu là chuỗi số (`str` chỉ chứa chữ số/dấu chấm): ép kiểu và trả về `sql.Literal(...)`.
    - Nếu là chuỗi literal (ví dụ: `'active'`, `'pending'`): bọc bằng `sql.Literal(...)`.
    - Nếu là SQL keyword/hàm an toàn đã được whitelist (`now()`, `current_timestamp`, `current_date`, `gen_random_uuid()`, `null`, `true`, `false` - case-insensitive): trả về `sql.SQL(keyword.upper())`.
    - Nếu chứa ký tự độc hại (chấm phẩy `;`, comment `--`, subquery `select`, stacked commands): ném lỗi `ValueError("Giá trị default không hợp lệ hoặc không an toàn")`.
  - Thay thế các đoạn code cũ:
    - Trong `add_column`: `parts.append(sql.SQL("DEFAULT {}").format(_format_safe_default(default)))`.
    - Trong `alter_column`: `cur.execute(sql.SQL("ALTER TABLE {}.{} ALTER COLUMN {} SET DEFAULT {}").format(..., _format_safe_default(default_val)))`.
- **Unit Tests**:
  - Test trong `tests/test_catalog.py`: thử nghiệm payload độc hại như `'0; DROP SCHEMA mart CASCADE; --'` và `'now() UNION SELECT ...'` đảm bảo bị chặn `ValueError`.
  - Test các giá trị default hợp lệ: số `0`, boolean `true`, string `'active'`, hàm `NOW()`, `gen_random_uuid()`.

---

### 2.2. B2: Khóa Rìa Mạng & Kích hoạt Mẫu API Token
- **Files**: `docker-compose.yml`, `.env.example`
- **Cơ chế**:
  - Đổi default port binding trong `docker-compose.yml`:
    - `${HOST_BIND:-127.0.0.1}:${PLATFORM_API_PORT:-8010}:8000`
    - `${HOST_BIND:-127.0.0.1}:${PLATFORM_WEB_PORT:-3010}:3000`
    - `${HOST_BIND:-127.0.0.1}:${AIRFLOW_PORT:-8080}:8080`
    - `${HOST_BIND:-127.0.0.1}:${AIRFLOW_API_PORT:-8000}:8000`
  - Cập nhật `.env.example`:
    - `HOST_BIND=127.0.0.1`
    - `PLATFORM_API_TOKEN=archetype_secret_token_change_in_prod`
- **Xác minh**: Chạy `docker compose config` và kiểm tra port bindings chỉ trỏ về `127.0.0.1`.

---

### 2.3. B3: Chặn SQL Injection Bậc 2 qua `dest_table` & `table`
- **Files**: `backend/platform/app/ingestion_status.py`, `backend/platform/app/bundle/validator.py`
- **Cơ chế**:
  - **`ingestion_status.py`**: Thay thế toàn bộ f-string bằng `psycopg2.sql`:
    ```python
    cur.execute(
        sql.SQL("SELECT count(*) AS cnt FROM raw.{}").format(sql.Identifier(dest_table))
    )
    cur.execute(
        sql.SQL("SELECT _dlt_load_id, count(*) AS cnt FROM raw.{} GROUP BY 1").format(sql.Identifier(dest_table))
    )
    cur.execute(
        sql.SQL("SELECT _file_name, count(*) AS rows FROM raw.{} GROUP BY 1 ORDER BY 2 DESC").format(sql.Identifier(dest_table))
    )
    ```
  - **`validator.py`**: Trong khối validate `dlt_source`:
    ```python
    dest_table = spec.get("dest_table")
    if dest_table is not None and (not isinstance(dest_table, str) or not NAME_RE.match(dest_table)):
        errors.append(f"{r.path}: dest_table '{dest_table}' không hợp lệ — chỉ [a-z_][a-z0-9_]*")

    tbl = spec.get("table")
    if tbl is not None and (not isinstance(tbl, str) or not NAME_RE.match(tbl)):
        errors.append(f"{r.path}: table '{tbl}' không hợp lệ — chỉ [a-z_][a-z0-9_]*")
    ```
- **Unit Tests**: Thêm test kiểm tra bundle có `dest_table: 'orders"; DROP TABLE...'` bị validator chặn và trả về lỗi rõ ràng.

---

### 2.4. B4: Chặn Shell Injection / RCE qua `notify_command`
- **File**: `backend/platform/app/bundle/validator.py`
- **Cơ chế**:
  - Bổ sung quy tắc kiểm tra nghiêm ngặt cho `notify_command` trong `validator.py`:
    - Giới hạn độ dài $\le 500$ ký tự.
    - Cấm các ký tự đặc biệt và chuỗi shell command injection:
      `` ` ``, `$()`, `;`, `|`, `&&`, `||`, `>`, `<`, `\n`, `\r`, `rm `, `sudo`, `eval`, `python `, `bash `, `sh `, `mkfifo`, `nc `.
    - Cho phép các lệnh an toàn cơ bản: `echo '...'`, `curl -X POST http://...`.
- **Unit Tests**: Viết test trong `tests/test_validator_warnings.py` kiểm tra các payload như `echo 'ok' ; rm -rf /` hoặc `curl http://... $(cat /etc/passwd)` bị reject ngay ở khâu Plan.

---

### 2.5. B5: Sửa Delete Source ở `/dlt` và `/dlt/[source]` (An Toàn & Xử lý 423)
- **Files**: `frontend/src/app/dlt/page.tsx`, `frontend/src/app/dlt/[source]/page.tsx`
- **Cơ chế**:
  - Thay đổi flow xóa source:
    1. Gọi `apiDeleteSourcePlan(sourceName)` để lấy `plan_id`.
    2. Gọi `apiApply(plan_id, false)` (không dùng `force = true` mặc định).
    3. Nếu backend trả về lỗi `ApiError` có `status === 423` (Locked — có DAG liên quan đang chạy trên Airflow):
       - Mở dialog xác nhận cấp 2: "Airflow is currently running executions involving this source. Do you want to Force Delete?".
       - Nếu người dùng xác nhận: gọi `apiApply(plan_id, true)`.
  - Đảm bảo dialog xóa trên cả 2 trang đều yêu cầu người dùng gõ đúng tên source (`expectedInput={sourceName}`).
- **Xác minh**: Chạy Playwright E2E mô phỏng luồng xóa source với xác nhận an toàn.

---

## 3. Kế Hoạch Xác Minh (Verification)

1. **Unit Tests Backend**:
   - `PYTHONPATH=backend/platform pytest backend/platform/tests` (toàn bộ test catalog, validator, injection tests phải pass 100%).
2. **Frontend TypeCheck & Build**:
   - `npm --prefix frontend run build` (0 TypeScript / ESLint errors).
3. **Docker Compose Ports**:
   - Kiểm tra `docker compose config | grep -i 127.0.0.1` xác nhận tất cả ports đều bind an toàn.
4. **Browser Automation (Playwright CDP)**:
   - Chạy test giao diện xác nhận modal xóa source an toàn ở `/dlt` và `/dlt/[source]`.
