# Specification: BI & Metabase Security, Lifecycle & Integration Hardening

## 1. Bối Cảnh & Mục Tiêu
Qua đợt rà soát an ninh và đối chiếu kiến trúc thực tế với tài liệu Metabase (v0.63.15.3), trang `/dashboards` hiện tại hoạt động theo mô hình **BI Hub + Signed Static Guest Embed**. Để đưa module này lên chuẩn production an toàn, hệ thống cần khắc phục triệt để các lỗ hổng P0 (IDOR, Hardcoded Secret fallback), hoàn thiện vòng đời token ngắn hạn P1, chuẩn hóa danh mục Dashboard và đính chính các thông điệp UI/UX gây hiểu nhầm.

---

## 2. Chi Tiết Các Hạng Mục Xử Lý

### 2.1 P0: Loại Bỏ Hardcoded Secret Fallback & Fail-Safe Startup
- **Vấn đề**: `router.py` và `docker-compose.yml` chứa chuỗi secret hardcoded mặc định `9f8c12a73e4b...`. Nếu deploy production mà không đổi biến môi trường, kẻ tấn công có thể tự sinh token hợp lệ.
- **Giải pháp**:
  - `backend/platform/app/bi/router.py`: Đọc `METABASE_EMBEDDING_SECRET_KEY = os.environ.get("METABASE_EMBEDDING_SECRET_KEY", "").strip()`.
  - Nếu secret rỗng hoặc chưa cấu hình: Endpoint `/api/bi/embed-url/*` từ chối ký và trả về HTTP `503 Service Unavailable` với thông báo lỗi rõ ràng `"METABASE_EMBEDDING_SECRET_KEY is not configured"`. Tuyệt đối không fallback về chuỗi mặc định.
  - `docker-compose.yml`:
    - Inject `METABASE_EMBEDDING_SECRET_KEY: ${METABASE_EMBEDDING_SECRET_KEY:-}` vào cả 2 service `platform-api` và `metabase`.
  - `.env.example`: Thêm mục khai báo bắt buộc `METABASE_EMBEDDING_SECRET_KEY` kèm lệnh sinh ngẫu nhiên (`openssl rand -hex 32`).

### 2.2 P0: Khắc Phục Lỗ Hổng IDOR Trên `/embed-url/{dashboard_id}`
- **Vấn đề**: Hiện tại người dùng gửi bất kỳ số `dashboard_id` nào (kể cả ID rác `999999` hoặc ID nội bộ chưa được duyệt), backend vẫn ký token thành công (HTTP 200).
- **Giải pháp**:
  - Xây dựng cơ chế **Dashboard Allow-list**:
    - Backend cấu hình danh sách dashboard được phép nhúng qua biến `METABASE_ALLOWED_DASHBOARDS` (JSON hoặc danh sách cấu hình, mặc định khởi tạo dashboard mẫu ID `1`).
    - Khi nhận request `GET /api/bi/embed-url/{dashboard_id}`:
      - Kiểm tra xem `dashboard_id` có nằm trong allow-list đã phê duyệt hay không.
      - Nếu không tồn tại: Trả về HTTP `404 Not Found` (`Dashboard {dashboard_id} is not in the allowed published embed list`).
  - Bổ sung endpoint `GET /api/bi/dashboards` trả về danh sách các dashboard được phép nhúng (gồm `id`, `name`, `description`, `category`) để frontend hiển thị dropdown/card chọn.

### 2.3 P1: Rút Ngắn Thời Hạn Token (10 Phút) & Cơ Chế Auto-Refresh
- **Vấn đề**: Token hiện tại sống 24 giờ (`60 * 60 * 24`), vi phạm khuyến nghị bảo mật của Metabase.
- **Giải pháp**:
  - Cập nhật thời gian sống token thành **10 phút** (`exp = int(time.time()) + 600`), đúng chuẩn Metabase Security Best Practices.
  - Response API trả về thêm trường `expires_at` và `expires_in_seconds`.
  - Frontend tự động kích hoạt refresh token sau mỗi 8 phút (hoặc khi người dùng đổi dashboard) để giữ phiên xem liên tục mà không bao giờ bị gián đoạn.
  - Hỗ trợ truyền server-signed locked parameters (`params`) cho phép lọc an toàn theo tenant/pháp nhân.

### 2.4 P1: Thay Thế Nhập ID Thủ Công Bằng Dashboard Catalog Picker
- **Vấn đề**: Người dùng phải gõ thủ công `Dashboard ID: [ 1 ]` vào ô input.
- **Giải pháp**:
  - Frontend gọi `GET /api/bi/dashboards` để lấy danh sách các dashboard khả dụng.
  - Hiển thị thanh chọn trực quan (Dropdown / Tab Selector) với tên dashboard rõ ràng (ví dụ: *"E-commerce Insights (ID 1)"*), có mô tả tóm tắt.

### 2.5 P1: Đính Chính Toàn Bộ Copy & Trạng Thái UI/UX
- **Vấn đề**: Các text "Interactive Dashboards", "Read-Only (RLS)" gây hiểu lầm cho người dùng về khả năng của Metabase Open Source Guest Embed.
- **Giải pháp**:
  - Đổi `"Interactive Dashboards"` $\to$ `"Published Dashboards (Guest Embed)"`.
  - Đổi `"Read-Only (RLS)"` $\to$ `"Database Role Isolation (bi_user)"`.
  - Thêm chú thích minh bạch:
    - *"Chế độ nhúng xem báo cáo đã phát hành (Guest View). Để tự thiết kế câu hỏi, kéo thả biểu đồ (Report Builder) hoặc quản trị phân quyền, vui lòng mở Metabase Studio (port 3020)."*
  - Badge trạng thái: Phản ánh trung thực tính hợp lệ của token và trạng thái kết nối tới Metabase.

### 2.6 P2: Tối Ưu Hóa & Chuẩn Hóa Hạ Tầng
- Cấu hình `METABASE_PUBLIC_URL` canonical (thay vì hardcode `http://localhost:3020`).
- Tối ưu hóa API `GET /api/bi/marts`: Sử dụng `pg_class.reltuples` để ước tính nhanh số dòng $O(1)$ cho các bảng lớn, tránh quét `COUNT(*)` tuần tự gây nghẽn database.

---

## 3. Kế Hoạch Kiểm Thử (Verification Plan)
1. **Unit & API Tests (`pytest`)**:
   - Test thiếu secret key $\to$ trả về HTTP 503.
   - Test IDOR với ID không hợp lệ (`999999`) $\to$ trả về HTTP 404.
   - Test ID hợp lệ trong allow-list $\to$ trả về HTTP 200, JWT giải mã có `exp - iat = 600s`.
   - Test endpoint `GET /api/bi/dashboards` trả về đúng danh sách cho phép.
2. **Build Verification**:
   - `npm --prefix frontend run build` đạt 0 lỗi.
3. **Playwright E2E Verification**:
   - Kiểm tra UI với dashboard picker mới.
   - Kiểm tra thông điệp chính xác, không còn RLS/interactive gây hiểu nhầm.
   - Chụp ảnh bằng chứng trực quan lưu vào artifact directory.
