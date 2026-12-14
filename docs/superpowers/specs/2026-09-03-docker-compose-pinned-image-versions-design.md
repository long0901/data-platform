# Specification: Ghim Cố Định Phiên Bản Image Cho Docker Compose (Loại Bỏ :latest)

## 1. Mục Tiêu
Loại bỏ hoàn toàn các image tag không xác định (`:latest` hoặc tag không có số phiên bản cụ thể) trong [docker-compose.yml](file:///home/cthuy/archetype/architype/docker-compose.yml), đảm bảo tính tái lập (reproducibility), ổn định trong môi trường production, và ngăn ngừa tình trạng trôi phiên bản ngoài ý muốn.

## 2. Danh Sách Image Cần Ghim Phiên Bản (Phương Án 1)

1. **`metabase`**:
   - Hiện tại: `metabase/metabase:latest`
   - Ghim mới: `metabase/metabase:v0.63.15.3` (phiên bản đang chạy ổn định trong container stack, tương thích với PostgreSQL 18).

2. **`platform-api`**:
   - Hiện tại: `archetype/platform-api:latest`
   - Ghim mới: `archetype/platform-api:0.2.0` (khớp với phiên bản phát hành hiện tại của Archetype Control Plane).

3. **`platform-web`**:
   - Hiện tại: `archetype/platform-web:latest`
   - Ghim mới: `archetype/platform-web:0.2.0` (khớp với phiên bản `0.2.0` trong `frontend/package.json`).

4. **`airflow:worker`**:
   - Hiện tại: `archetype/airflow:worker`
   - Ghim mới: `archetype/airflow:3.3.0-worker` (khẳng định rõ ràng worker chạy trên nền tảng Apache Airflow 3.3.0).

---

## 3. Các Image Đã Chuẩn Không Cần Chỉnh Sửa
- `apache/airflow:3.3.0` (đã ghim `3.3.0`).
- `archetype-postgres:18` (đã ghim `18`).

---

## 4. Kế Hoạch Xác Thực (Verification Plan)
1. Cập nhật `docker-compose.yml`.
2. Kiểm tra cú pháp Compose bằng `docker compose config`.
3. Tag lại hoặc build lại các local image với version mới để đảm bảo `docker compose ps` / `docker compose up -d` hoạt động trơn tru.
4. Kiểm tra sức khỏe toàn bộ các container (`docker compose ps`).
