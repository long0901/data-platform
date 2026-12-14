# Specification: Tái Cấu Trúc /dashboards Thành BI & Analytics Portal Mỏng (Decoupled Metabase Studio)

## 1. Bối Cảnh & Mục Tiêu Kiến Trúc
Trang `/dashboards` hiện tại đang cố gắng gánh cả hai vai trò: vừa là hub thông tin, vừa cố gắng nhúng Iframe tĩnh với mã hóa JWT token tự do. Điều này tạo ra:
- Rủi ro bảo mật P0 (IDOR ký token tùy tiện cho mọi ID, secret hardcoded fallback).
- Trải nghiệm người dùng tù túng (Iframe guest view bị khóa chặt, không có report builder, hai thanh cuộn lồng nhau).
- Gây hiểu nhầm về quyền hạn RLS và tính tương tác của Metabase Open Source.

**Giải pháp kiến trúc chuẩn**:
Phân định rõ ranh giới trách nhiệm:
- **Archetype Control Plane (`/dashboards`)**: Là **BI & Analytics Portal mỏng** — quản trị danh mục Data Marts, kiểm soát data readiness & freshness, giám sát kết nối Metabase gateway.
- **Metabase Serving Plane (Port 3020)**: Là **BI Studio độc lập toàn năng** — nơi Data Analyst tự do kéo thả, tạo câu hỏi SQL, thiết kế dashboard, phân quyền và lên lịch alert.
- Archetype đóng vai trò là bệ phóng (Launcher & Deep-links) và cổng quản trị dữ liệu đầu vào.

---

## 2. Thiết Kế Chi Tiết Giao Diện & Tính Năng

### 2.1 Header & Action Toolbar
- **Breadcrumb**: `platform / bi / portal`
- **Tiêu đề**: `BI & Analytics Portal`
- **Mô tả**: `Explore business-ready data marts, monitor data readiness, and launch Metabase Studio.`
- **Toolbar**:
  - `[Refresh]`: Tải lại trạng thái kết nối và danh mục mart.
  - `[Open Metabase Studio ↗]`: Nút Primary màu xanh nổi bật, mở trực tiếp Metabase (`METABASE_PUBLIC_URL` hoặc `http://localhost:3020`) trên tab mới.

### 2.2 Hệ Thống Tab 1-Tier Chuẩn Archetype
Đặt ngay dưới Header, gồm 3 Tab:

#### **Tab 1: Data Mart Readiness & Catalog (Mặc định)**
- Trọng tâm là dữ liệu tầng `mart` phục vụ kinh doanh:
  - Bảng danh mục toàn bộ model/table trong schema `mart`.
  - Cột: Tên Mart, Loại (Table / View), Mô tả nghiệp vụ, Số cột, Số dòng (ước tính nhanh qua PostgreSQL catalog), Tác vụ.
  - Tác vụ trên từng dòng:
    - **`[Explore in Metabase ↗]`**: Deep-link mở bảng đó trên Metabase Studio để bắt đầu query ngay lập tức.
    - **`[Query with AI ↗]`**: Điều hướng sang Archetype AI Assistant (`/assistant`) để hỏi đáp tự nhiên trên bảng này.

#### **Tab 2: Curated Dashboards & Reports**
- Danh mục các Dashboard nghiệp vụ chính thức đã được xuất bản trên Metabase (ví dụ: *E-commerce Overview*, *Executive KPI*, *Sales Analytics*):
  - Hiển thị dạng Card hiện đại: Tên dashboard, mô tả tóm tắt, thẻ phân loại (Operations, Sales, Executive), ID Metabase.
  - Nút **`[Open Dashboard in Metabase ↗]`**: Mở thẳng dashboard cụ thể trên Metabase Studio.
  - Thẻ thông tin hướng dẫn: *"Dashboards được thiết kế và quản trị tập trung trong Metabase Studio. Click vào bất kỳ báo cáo nào để mở toàn màn hình với đầy đủ bộ lọc và tính năng phân tích chuyên sâu."*

#### **Tab 3: BI Gateway & Architecture**
- Giám sát hạ tầng và cổng kết nối BI:
  - Card 1: **Metabase Service Health** (Trạng thái Healthy/Initializing, Port 3020, URL Canonical).
  - Card 2: **PostgreSQL 18 Connection Guide** (Host `postgres`, DB `dwh`, Schema `mart`, User `bi_user` - Read-only role an toàn, không có quyền ghi hay đụng vào schema `raw`).
  - Card 3: **External BI Integration Guide** (Hướng dẫn kết nối PowerBI, Tableau, DBeaver trực tiếp vào cổng Postgres port 15432 với tài khoản `bi_user`).

---

## 3. Cải Tiến Backend API (`backend/platform/app/bi/router.py`)
1. **Loại bỏ nguy cơ IDOR**:
   - Xóa bỏ endpoint ký JWT tự do cho bất kỳ ID người dùng gửi lên.
   - Thay thế bằng endpoint danh mục: `GET /api/bi/dashboards` trả về danh sách các dashboard được phê duyệt kèm deep-link.
2. **Loại bỏ Secret Fallback**:
   - Đọc `METABASE_PUBLIC_URL = os.environ.get("METABASE_PUBLIC_URL", "").strip() or f"http://localhost:{metabase_port}"`.
3. **Tối Ưu Hóa Query Marts**:
   - Trong `GET /api/bi/marts`: Dùng `pg_class.reltuples` để lấy số dòng $O(1)$ thay vì chạy `SELECT COUNT(*)` quét toàn bảng, ngăn ngừa nghẽn I/O khi dữ liệu lớn.

---

## 4. Kế Hoạch Xác Thực (Verification Plan)
1. **Pytest**: Cập nhật và chạy bộ test backend `backend/platform/tests/test_bi_router.py` (đảm bảo 100% test pass).
2. **TypeScript & Next.js Build**: `npm --prefix frontend run build` hoàn thành với 0 lỗi.
3. **Playwright E2E Verification**:
   - Cập nhật kịch bản Playwright để kiểm thử cả 3 tab của BI Portal.
   - Chụp ảnh màn hình bằng chứng trực quan lưu vào `docs/e2e-evidence/` và cập nhật `walkthrough.md`.
