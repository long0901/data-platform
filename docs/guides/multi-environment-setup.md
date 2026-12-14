# Hướng Dẫn Quản Trị Đa Môi Trường (Dev / UAT / Prod)

Tài liệu chuẩn hóa quy trình vận hành và quản trị cấu hình cho **Archetype Data Platform** qua các môi trường: **Dev (Cá nhân / WSL2)**, **UAT (Staging Server)** và **Prod (Production)**.

> **Quality gate chỉ dành cho phát triển/CI:** các scanner và test trong `.quality/` chạy ngoài host khi được gọi tường minh
> (`make quality`, pre-push hook hoặc lệnh tương đương). Chúng không được khởi động cùng runtime và không được triển khai
> lên UAT/Prod. Mọi môi trường chỉ dùng file `docker-compose.yml` ở thư mục gốc; tuyệt đối không ghép
> `.quality/compose.dataflow.yml` vào lệnh deploy.

---

## 1. Nguyên Tắc Phân Tách Cấu Hình (Separation of Concerns)

Hệ thống tách biệt hoàn toàn giữa **Danh tính/Bảo mật (`.env`)** và **Tài nguyên phần cứng (`.env.resources`)**:

```text
┌────────────────────────────────────────────────────────────────────────┐
│ 1. FILE .env (Danh tính, Mật khẩu, Cổng kết nối)                       │
│ • DEV:  Toàn bộ mật khẩu mặc định là admin/admin để dev siêu tốc.      │
│ • UAT:  Tài khoản kiểm thử độc lập, tách biệt dữ liệu thật.           │
│ • PROD: Mật khẩu bảo mật cao (Vault / AWS Secrets Manager).            │
└────────────────────────────────────────────────────────────────────────┘

┌────────────────────────────────────────────────────────────────────────┐
│ 2. FILE .env.resources (Quản trị RAM/CPU của TOÀN BỘ 13 Container)     │
│ • PRESET 1 (DEV):  RAM ~5.0 GB tổng (chạy nhẹ trên Laptop/WSL2).       │
│ • PRESET 2 (UAT):  RAM ~16.0 GB tổng (chạy test tích hợp tải thực tế). │
│ • PRESET 3 (PROD): RAM ~32.0 - 64.0 GB tổng (scale tối đa cho tải lớn).│
└────────────────────────────────────────────────────────────────────────┘
```

> [!IMPORTANT]
> **Quy tắc vàng:** Không bao giờ sửa mã nguồn hoặc file `docker-compose.yml` khi chuyển đổi môi trường. Mọi sự khác biệt giữa các server chỉ nằm ở hai file `.env` và `.env.resources`.

---

## 2. So Sánh Chi Tiết 3 Môi Trường

| Tiêu Chí | DEV (Local WSL2) | UAT (Staging / QA) | PROD (Production) |
| :--- | :--- | :--- | :--- |
| **Mục đích** | Phát triển & sửa lỗi | Kiểm thử luồng dữ liệu E2E | Phục vụ báo cáo kinh doanh 24/7 |
| **Mật khẩu service** | `admin` / `admin` | Khởi tạo qua CI/CD test | Quản lý bằng KMS / Vault |
| **Dung lượng RAM stack** | ~5.0 GB | ~16.0 GB | 32 GB – 64 GB+ |
| **Airflow Scheduler RAM** | `2048m` | `4096m` | `8192m` |
| **PostgreSQL RAM** | `1024m` | `3072m` | `8192m` |
| **Network Binding** | `HOST_BIND=127.0.0.1` | `HOST_BIND=0.0.0.0` | `HOST_BIND=0.0.0.0` (sau WAF/Proxy) |
| **Cơ chế DAG Airflow** | Pause on create, test smoke | Chạy tự động trên data sandbox | Chạy tự động 24/7 theo lịch cron |

---

## 3. Hướng Dẫn Thao Tác Theo Từng Môi Trường

### 🛠️ Môi trường 1: DEV (Máy phát triển / WSL2 hiện tại)
1. Tạo file cấu hình:
   ```bash
   cp .env.example .env
   cp resources.env.example .env.resources
   ```
2. Khởi động stack (chạy Core + Monitoring):
   ```bash
   docker compose --env-file .env --env-file .env.resources --profile monitoring up -d
   ```
3. Truy cập các service:
   - **Archetype Web UI**: `http://localhost:3010` (Token: `admin`)
   - **Airflow Orchestrator**: `http://localhost:8080` (`admin` / `admin`)
   - **Metabase BI**: `http://localhost:3020`
   - **Grafana Observability**: `http://localhost:3030` (`admin` / `admin`)
   - **PostgreSQL 18**: `localhost:15432` (`postgres` / `admin`)

---

### 🧪 Môi trường 2: UAT (Server Staging)
1. Mở file `.env.resources`, uncomment phần **`[PRESET 2: UAT / STAGING SERVER]`**.
2. Điền các connection string thật của staging vào `.env`.
3. Khởi động áp dụng quota mới:
   ```bash
   docker compose --env-file .env --env-file .env.resources --profile monitoring up -d --force-recreate
   ```

---

### 🚀 Môi trường 3: PROD (Server Sản Xuất)
1. Mở file `.env.resources`, uncomment phần **`[PRESET 3: PRODUCTION ENTERPRISE]`**.
2. Inject các mật khẩu mạnh từ CI/CD hoặc Secret Store vào `.env`.
3. Đặt `HOST_BIND=0.0.0.0` và trỏ domain qua Nginx Reverse Proxy với HTTPS.
4. Khởi động stack sản xuất:
   ```bash
   docker compose --env-file .env --env-file .env.resources --profile monitoring up -d --force-recreate
   ```

---

## 4. Lệnh Kiểm Tra Sức Khỏe & Quota

Kiểm tra dung lượng RAM thực tế của tất cả các container:
```bash
docker stats --no-stream
```

Kiểm tra log của toàn bộ hệ thống:
- Mở Grafana: `http://localhost:3030/d/archetype-logs-explorer/logs-explorer`
- Hoặc dòng lệnh:
  ```bash
  docker compose logs -f --tail 50 platform-api
  ```
