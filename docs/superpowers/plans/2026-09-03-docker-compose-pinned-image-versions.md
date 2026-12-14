# Implementation Plan: Ghim Cố Định Phiên Bản Image Trong Docker Compose

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Thay thế toàn bộ tag `:latest` và các tag chưa xác định phiên bản cụ thể trong `docker-compose.yml` bằng các phiên bản cố định (`0.2.0`, `v0.63.15.3`, `3.3.0-worker`), đảm bảo tính tái lập 100% cho hệ thống.

**Architecture:**
- Chỉnh sửa `docker-compose.yml` để ghim các tag phiên bản.
- Gắn thẻ (tag) các image cục bộ hiện có khớp với tag mới để không làm gián đoạn các container đang chạy.
- Xác thực cú pháp và trạng thái hoạt động của toàn bộ dịch vụ.

**Tech Stack:** Docker Compose v2, Docker Engine, Linux bash.

---

### Task 1: Cập Nhật Tag Image Trong `docker-compose.yml`

**Files:**
- Modify: `docker-compose.yml`

- [ ] **Step 1: Thay thế các image tag trong `docker-compose.yml`**
  - Line 61: `image: archetype/airflow:worker` $\to$ `image: archetype/airflow:3.3.0-worker`
  - Line 211: `image: archetype/platform-api:latest` $\to$ `image: archetype/platform-api:0.2.0`
  - Line 257: `image: archetype/platform-web:latest` $\to$ `image: archetype/platform-web:0.2.0`
  - Line 284: `image: metabase/metabase:latest` $\to$ `image: metabase/metabase:v0.63.15.3`

- [ ] **Step 2: Kiểm tra cú pháp Compose**
Run: `docker compose config --quiet`
Expected: Return code 0, không có lỗi cú pháp.

- [ ] **Step 3: Commit thay đổi vào git**
```bash
git add docker-compose.yml
git commit -m "chore(compose): pin explicit image versions and eliminate :latest tags"
```

---

### Task 2: Gắn Tag Cho Các Local Docker Image & Đồng Bộ Container

**Files:**
- N/A (Docker runtime operations)

- [ ] **Step 1: Gắn tag mới cho các image hiện có**
```bash
docker tag archetype/airflow:worker archetype/airflow:3.3.0-worker
docker tag archetype/platform-api:latest archetype/platform-api:0.2.0
docker tag archetype/platform-web:latest archetype/platform-web:0.2.0
docker tag metabase/metabase:latest metabase/metabase:v0.63.15.3
```

- [ ] **Step 2: Khởi động lại stack với các image tag mới**
Run: `docker compose up -d`
Expected: Tất cả các container giữ nguyên trạng thái hoặc chuyển sang image mới mà không gặp lỗi "image not found".

- [ ] **Step 3: Kiểm tra trạng thái sức khỏe toàn bộ dịch vụ**
Run: `docker compose ps`
Expected: Tất cả dịch vụ (`postgres`, `airflow-scheduler`, `platform-api`, `platform-web`, `metabase`) đều ở trạng thái `Up (healthy)`.
