# Design: Tinh chỉnh cấu hình & Vệ sinh Stack Production

- **Ngày**: 2026-08-14
- **Trạng thái**: Chờ duyệt (Pending Review)
- **Mục tiêu**: Xử lý 4 điểm cải tiến nhỏ nhằm hoàn thiện tính bảo mật, tinh gọn CI, đồng bộ git và dọn dẹp Docker images.

---

## 1. Bối cảnh & Vấn đề

Sau khi hợp nhất về 1 file `docker-compose.yml` duy nhất, hệ thống còn 4 điểm nhỏ cần hoàn thiện:
1. **Lộ secret qua args ở `airflow-init`**: `docker-compose.yml` đang nội suy `${AIRFLOW_ADMIN_PASSWORD}` trực tiếp vào chuỗi lệnh `bash -c "airflow users create ... --password ${AIRFLOW_ADMIN_PASSWORD}"`. Điều này khiến mật khẩu hiển thị trong `docker inspect` (trường `Config.Cmd` / `Args`).
2. **Thừa quyền trong GitHub Actions CI**: Job `build-worker` trong `.github/workflows/ci.yml` vẫn giữ `permissions: packages: write` dù bước push image lên GitHub Packages đã được gỡ bỏ (vi phạm nguyên tắc Least Privilege).
3. **Mâu thuẫn giữa `.gitignore` và git status đối với `profiles.yml`**: `.gitignore` có dòng `backend/dbt/profiles.yml` nhưng file này thực tế đang được git theo dõi (tracked) và CI `dbt parse` bắt buộc cần file này. Cấu hình này vô tác dụng và gây hiểu lầm.
4. **Image rác từ giai đoạn compose overlay**: Máy host còn lưu các image cũ như `archetype-dp-platform-api:latest` và `archetype-dp-platform-web:latest`.

---

## 2. Giải pháp kỹ thuật chi tiết

### 2.1. Chuẩn hóa `airflow-init` theo cơ chế Upstream Airflow 3.x
- **File**: `docker-compose.yml`
- **Thay đổi**:
  - Gỡ bỏ `entrypoint: /bin/bash` và command script thủ công.
  - Sử dụng `command: version` (chạy qua entrypoint `/entrypoint` mặc định của image `apache/airflow:3.3.0`).
  - Truyền các biến môi trường chuẩn của Airflow entrypoint:
    - `_AIRFLOW_DB_MIGRATE: 'true'`
    - `_AIRFLOW_WWW_USER_CREATE: 'true'`
    - `_AIRFLOW_WWW_USER_USERNAME: "${AIRFLOW_ADMIN_USER:-admin}"`
    - `_AIRFLOW_WWW_USER_PASSWORD: "${AIRFLOW_ADMIN_PASSWORD:?AIRFLOW_ADMIN_PASSWORD required}"`
    - `_AIRFLOW_WWW_USER_FIRSTNAME: Admin`
    - `_AIRFLOW_WWW_USER_LASTNAME: User`
    - `_AIRFLOW_WWW_USER_EMAIL: admin@example.com`
- **Kết quả**: Entrypoint của Airflow tự động migrate DB, tạo admin user và gọi `unset _AIRFLOW_WWW_USER_PASSWORD` ngay sau khi tạo xong; `docker inspect` trên container chỉ thấy `command: ["version"]`.

### 2.2. Áp dụng Least Privilege cho GitHub Actions CI
- **File**: `.github/workflows/ci.yml`
- **Thay đổi**:
  - Xóa bỏ `packages: write` trong job `build-worker`.
  - Chỉ giữ lại `permissions: contents: read`.

### 2.3. Đồng bộ `.gitignore` & Gắn cảnh báo bảo mật cho `backend/dbt/profiles.yml`
- **Files**: `.gitignore`, `backend/dbt/profiles.yml`
- **Thay đổi**:
  - Xóa dòng `backend/dbt/profiles.yml` khỏi `.gitignore`.
  - Thêm header comment vào đầu file `backend/dbt/profiles.yml`:
    ```yaml
    # CHÚ Ý: Template cấu hình kết nối dbt sử dụng env_var().
    # TUYỆT ĐỐI KHÔNG hardcode mật khẩu, token hoặc thông tin nhạy cảm vào file này.
    ```

### 2.4. Dọn dẹp Docker Images thừa
- **Thao tác**:
  - Xóa image overlay cũ: `docker rmi archetype-dp-platform-api:latest archetype-dp-platform-web:latest 2>/dev/null || true`
  - Dọn dẹp layer dangling: `docker image prune -f`

---

## 3. Kế hoạch xác minh (Verification Plan)

1. **Kiểm tra `airflow-init`**:
   - Chạy `docker compose up -d airflow-init`.
   - Kiểm tra `docker compose logs airflow-init` (xác nhận migrate và user create thành công).
   - Kiểm tra `docker inspect archetype-dp-airflow-init | grep -i password` (xác nhận KHÔNG xuất hiện mật khẩu trong Cmd/Args).
2. **Kiểm tra CI & Git**:
   - `git check-ignore backend/dbt/profiles.yml` (trả về rỗng, file tracked bình thường).
   - Kiểm tra syntax `.github/workflows/ci.yml`.
3. **Kiểm tra Docker Images**:
   - `docker images | grep archetype-dp-` (xác nhận không còn image rác).
4. **Kiểm tra End-to-End**:
   - Chạy `bash scripts/verify_pg_init.sh` và `bash scripts/e2e_elt.sh`.
