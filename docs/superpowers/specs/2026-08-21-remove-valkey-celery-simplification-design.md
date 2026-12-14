# Design Spec: Loại bỏ hoàn toàn Valkey & Celery (Tối giản kiến trúc với LocalExecutor)

## 1. Bối cảnh & Mục tiêu
- **Bối cảnh**: Hệ thống Archetype Data Platform hiện tại sử dụng **`LocalExecutor`** làm bộ thực thi mặc định (toàn bộ task dlt ingestion, dbt transformation được thực thi trực tiếp trong container `airflow-scheduler`). Service `redis` (Valkey 8.1.9) và `airflow-worker` được đặt trong profile `celery` và không hoạt động trong môi trường mặc định, nhưng vẫn gây phức tạp về mặt cấu hình (`docker-compose.yml`, `.env`, `AGENTS.md`, `SECURITY.md`).
- **Mục tiêu**: Loại bỏ hoàn toàn Valkey/Redis và Celery worker để tối giản codebase 100%, tinh gọn file Compose, loại bỏ các biến môi trường thừa (`REDIS_PASSWORD`), tập trung duy nhất vào kiến trúc single-node `LocalExecutor`.

## 2. Phạm vi thay đổi chi tiết

### 2.1. `docker-compose.yml`
- **Xóa bỏ các biến môi trường Celery** trong `x-airflow-common-env`:
  - `AIRFLOW__CELERY__BROKER_URL`
  - `AIRFLOW__CELERY__RESULT_BACKEND`
  - `AIRFLOW__CELERY__WORKER_CONCURRENCY`
- **Xóa bỏ service `redis`** (Valkey image `valkey/valkey:8.1.9`).
- **Xóa bỏ service `airflow-worker`** (`profiles: ["celery"]`).
- **Cập nhật ghi chú kiến trúc**: Làm rõ kiến trúc `LocalExecutor` chạy trực tiếp trong container `airflow-scheduler` với anchor `x-airflow-task-runtime`.

### 2.2. Biến môi trường (`.env.example` và `.env`)
- Xóa bỏ khai báo và mô tả cho biến `REDIS_PASSWORD`.

### 2.3. Cập nhật Tài liệu & Version Pin
- **`AGENTS.md`**:
  - Cập nhật mục *1. Airflow 3 & Executor*: Ghi nhận hệ thống chạy duy nhất `LocalExecutor`, loại bỏ profile Celery.
  - Cập nhật mục *Version Pin*: Loại bỏ `valkey:8.1.9`.
- **`SECURITY.md`**:
  - Xóa bỏ các dòng checklist và quy định liên quan đến Redis/Valkey.

## 3. Kế hoạch Xác minh & Kiểm thử (Verification Plan)
1. **Kiểm tra cú pháp Compose**:
   ```bash
   docker compose config
   ```
2. **Khởi động và kiểm tra trạng thái Container**:
   ```bash
   docker compose up -d --remove-orphans
   docker compose ps
   ```
   - Xác nhận các container cốt lõi (`postgres`, `airflow-api-server`, `airflow-scheduler`, `airflow-dag-processor`, `platform-api`, `platform-web`) đều ở trạng thái `Up (healthy)`.
3. **Chạy toàn bộ Backend Test Suite**:
   ```bash
   docker compose exec -T platform-api pytest backend/platform/tests
   ```
   - Đảm bảo 330+ tests đều pass 100%.
