# Design Spec: Valkey Migration (Redis 7.4 Replacement for Commercial License Compliance)

## 1. Context & Motivation

Dự án Data Platform được định hướng phân phối và triển khai thương mại (on-premise / hybrid cloud) cho khách hàng doanh nghiệp. 

Phiên bản `redis:7.4` áp dụng chính sách dual-license **RSALv2 / SSPLv1** (không còn là mã nguồn mở chuẩn OSI), tiềm ẩn rủi ro về mặt pháp lý và tuân thủ bản quyền khi đóng gói sản phẩm thương mại. 

Trong kiến trúc hệ thống hiện tại, Redis chỉ phục vụ mục đích duy nhất:
- Làm Celery Broker (Message Queue) cho Apache Airflow (CeleryExecutor).
- Làm Celery Result Backend.

Giải pháp: Thay thế `redis:7.4` bằng **Valkey** (`valkey/valkey:8`), một dự án do Linux Foundation bảo trợ, được fork từ Redis với giấy phép **BSD-3-Clause** hoàn toàn tự do và tương thích 100% với giao thức RESP (`redis://`).

---

## 2. Detailed Technical Design

### 2.1. File `docker-compose.yml`

Thay đổi cấu hình của service `redis` (giữ nguyên service name `redis` để không làm đứt gãy DNS network trong Docker):

```yaml
  redis:
    image: valkey/valkey:8
    <<: *default-logging
    command: ["sh", "-c", 'exec valkey-server --requirepass "$$REDIS_PASSWORD"']
    environment:
      REDIS_PASSWORD: ${REDIS_PASSWORD:?REDIS_PASSWORD required in .env}
    healthcheck:
      test: ["CMD-SHELL", 'VALKEYCLI_AUTH="$$REDIS_PASSWORD" valkey-cli ping | grep -q PONG || valkey-cli -a "$$REDIS_PASSWORD" ping | grep -q PONG']
      interval: 10s
      timeout: 5s
      retries: 10
    networks:
      - airflow-net
    restart: unless-stopped
```

### 2.2. Các thành phần giữ nguyên (Zero Breaking Changes)

1. **Service Name & Hostname**: Giữ nguyên tên `redis`.
2. **Biến môi trường**: Giữ nguyên `REDIS_PASSWORD`.
3. **Cấu hình Airflow Celery**:
   - `AIRFLOW__CELERY__BROKER_URL: redis://:${REDIS_PASSWORD}@redis:6379/0`
   - `AIRFLOW__CELERY__RESULT_BACKEND: redis://:${REDIS_PASSWORD}@redis:6379/1`
   - Celery giao tiếp qua giao thức chuẩn Redis mà Valkey hỗ trợ hoàn toàn.
4. **Ports**: Giữ nguyên cổng nội bộ `6379`.

### 2.3. Cập nhật Tài liệu & Version Pin

- Cập nhật [AGENTS.md](AGENTS.md) và [SECURITY.md](SECURITY.md):
  - Thay thế `redis:7.4` thành `valkey:8 (BSD-3-Clause)`.

---

## 3. Verification & Testing Plan

1. **Khởi động lại service Redis/Valkey**:
   ```bash
   docker compose up -d redis
   ```
2. **Kiểm tra trạng thái Container**:
   - Xác nhận container `archetype-dp-redis-1` chuyển sang trạng thái `healthy`.
   - Kiểm tra log container (`docker compose logs redis`) không có lỗi.
3. **Kiểm tra kết nối từ Airflow Worker**:
   ```bash
   docker exec archetype-dp-airflow-worker-1 airflow celery list-workers
   ```
   - Xác nhận Airflow Celery Worker nhận diện broker Valkey bình thường.
4. **Kiểm tra toàn bộ test suite backend**:
   ```bash
   PYTHONPATH=backend/platform backend/platform/.venv/bin/pytest backend/platform/tests/
   ```
