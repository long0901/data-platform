# E2E Live Verification Plan: Declarative BI Dashboard & Reorganized Retail Bundle

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Chạy kiểm thử thực tế End-to-End toàn diện: đóng gói bundle zip `examples/retail_analytics_bundle`, gửi Plan/Apply qua Live API `http://127.0.0.1:8010`, kiểm tra artifacts trên volume thật `workspace/current/build/` và xác minh trên giao diện Metabase/Web UI.

**Architecture:** Tương tác trực tiếp với cụm Docker service đang chạy (`archetype-dp-platform-api-1`, `archetype-dp-metabase-1`, `archetype-dp-postgres-1`) bằng HTTP requests kèm token xác thực `X-API-Token: admin`; kiểm chứng cấu trúc mount đĩa thực tế; chụp ảnh bằng chứng Playwright.

**Tech Stack:** Docker Compose, FastAPI, Next.js 16, Airflow 3, Metabase REST API, Playwright Chromium.

## Global Constraints

- Mọi lệnh chạy trên môi trường Linux WSL: `/home/cthuy/archetype/architype`.
- Sử dụng đúng cổng mạng đã cấu hình trong `.env`:
  - `PLATFORM_API`: `127.0.0.1:8010`
  - `PLATFORM_WEB`: `127.0.0.1:3010`
  - `METABASE`: `127.0.0.1:3020`
  - `POSTGRES`: `127.0.0.1:15432`
- Xác thực API sử dụng header `X-API-Token: admin`.
- Lưu giữ bằng chứng trực quan sau kiểm thử UI vào `docs/e2e-evidence/` và thư mục artifacts.

---

### Task 1: Restart & Nạp Mã Nguồn Mới Cho `platform-api` Container

- [ ] **Step 1.1**: Restart container `archetype-dp-platform-api-1` để nạp mã nguồn Python mới nhất (`schema.py`, `validator.py`, `bi_compiler.py`, `api.py`).
- [ ] **Step 1.2**: Kiểm tra healthcheck của container sau khi restart: `curl -s -H "X-API-Token: admin" http://127.0.0.1:8010/api/health`.
- [ ] **Step 1.3**: Đảm bảo container phản hồi HTTP 200 OK.

---

### Task 2: Đóng Gói Bundle Zip `retail_analytics_bundle` Cấu Trúc Mới

- [ ] **Step 2.1**: Viết script đóng gói file `retail_analytics_bundle.zip` từ `examples/retail_analytics_bundle/` vào thư mục tạm hoặc artifacts.
- [ ] **Step 2.2**: Kiểm tra danh sách file bên trong file ZIP: phải đủ 37 files với các tiền tố `ingestion/`, `transformation/`, `pipelines/`, `dashboards/` và `system.yaml`. Tuyệt đối không còn file nào ở `sources/`, `models/`, `dags/`.

---

### Task 3: Thực Thi `POST /api/plan` Trên Live Platform API

- [ ] **Step 3.1**: Gửi request `POST /api/plan` tải file zip lên API server `http://127.0.0.1:8010/api/plan` kèm header `X-API-Token: admin`.
- [ ] **Step 3.2**: Phân tích kết quả trả về từ Plan:
  - `errors` phải rỗng `[]`.
  - Kiểm tra `summary`: số lượng insert/update/delete tương ứng với việc thay thế cấu trúc cũ bằng cấu trúc mới.
  - Kiểm tra `details`: có mục ghi nhận `bi_dashboard: retail_executive_studio`.
  - Trích xuất `plan_id` chuẩn bị cho bước Apply.

---

### Task 4: Thực Thi `POST /api/apply` & Kiểm Chứng Runtime Artifacts Thật

- [ ] **Step 4.1**: Gửi request `POST /api/apply` với `plan_id` vừa tạo lên `http://127.0.0.1:8010/api/apply`.
- [ ] **Step 4.2**: Xác nhận trạng thái phản hồi: `{"status": "applied", "apply_id": "apply_..."}`.
- [ ] **Step 4.3**: Kiểm tra trực tiếp trên hệ thống file mount `./workspace/current/`:
  - Kiểm tra file bundle gốc: `./workspace/current/bundle/dashboards/retail_executive_studio.yaml` có tồn tại.
  - Kiểm tra compiled BI artifact: `./workspace/current/build/bi/dashboards/retail_executive_studio.json` được sinh ra, kiểm tra nội dung JSON chứa 3 tabs, 18 cards và 4 curated models.
  - Kiểm tra compiled DAGs: `./workspace/current/build/dags/` chứa đủ 7 DAG files.
  - Kiểm tra compiled dbt models: `./workspace/current/build/dbt/models/` chứa đầy đủ các models staging, dwh, mart.

---

### Task 5: Kiểm Thử Đồng Bộ & Trực Quan Hóa Trên Metabase Live

- [ ] **Step 5.1**: Chạy script áp dụng khai báo từ `workspace/current/build/bi/dashboards/retail_executive_studio.json` lên Metabase `http://127.0.0.1:3020`.
- [ ] **Step 5.2**: Chạy kiểm thử Playwright tự động truy cập Metabase `http://127.0.0.1:3020/dashboard/2` hoặc dashboard tương ứng, chụp ảnh màn hình các tabs "Tổng Quan Điều Hành", "Hiệu Quả Kinh Doanh & Khu Vực", "Lợi Nhuận Sản Phẩm & Khách Hàng".
- [ ] **Step 5.3**: Kiểm tra trang Workspace Studio trên Web UI `http://127.0.0.1:3010/workspace` để xác nhận Stat Card "BI Dashboards" hiển thị số lượng dashboard > 0 thật sự.
- [ ] **Step 5.4**: Lưu ảnh bằng chứng và cập nhật báo cáo nghiệm thu [walkthrough.md].
