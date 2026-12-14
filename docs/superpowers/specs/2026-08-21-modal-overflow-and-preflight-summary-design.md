# Design Spec: Khắc phục Tràn Màn hình Modal & Tối ưu UX Preflight Test

## 1. Bối cảnh & Mục tiêu
- **Bối cảnh**: Component `Modal.tsx` hiện tại không giới hạn chiều cao tối đa (`max-h`) và chưa hỗ trợ cuộn nội bộ (`overflow-y-auto`). Khi mở các form có nội dung dài như `SourceFormModal` hoặc khi chạy `Test Source` (Preflight Check) bung toàn bộ log terminal, modal bị đẩy tràn xuống dưới màn hình khiến các nút hành động ("Cancel", "Preview Changes", "Confirm & Apply") bị khuất tầm mắt.
- **Mục tiêu**:
  1. Tối ưu kiến trúc `Modal.tsx` với `max-h-[90vh] flex flex-col overflow-hidden`, cố định header và cho phép cuộn nội bộ ở body (`flex-1 overflow-y-auto`).
  2. Tối ưu UX cho phần Preflight Check trên `SourceFormModal`: Mặc định ẩn log terminal thô, thay bằng thẻ tóm tắt kết quả (Summary Badge/Card) trực quan và nút bấm tùy chọn mở/đóng log chi tiết.

## 2. Thiết kế Kỹ thuật Chi tiết

### 2.1. Cải tiến `Modal.tsx`
- Giới hạn chiều cao: `max-h-[90vh]` (hoặc `max-h-[calc(100vh-3rem)]`).
- Cấu trúc Flexbox:
  - Container chính: `z-modal w-full ${sizeClass} max-h-[90vh] flex flex-col overflow-hidden rounded-xl border border-border bg-surface shadow-2xl transition-all`.
  - Header: `flex-shrink-0 flex items-center justify-between border-b border-border px-6 py-4 bg-surface`.
  - Body: `flex-1 overflow-y-auto px-6 py-5 overscroll-contain`.
- Đảm bảo tất cả modal trong hệ thống đều tự động được hưởng lợi từ cơ chế này mà không làm vỡ các dialog nhỏ.

### 2.2. Tối ưu UX Preflight Check trong `SourceFormModal.tsx`
- Khi người dùng nhấn **Test Source**:
  - Trạng thái đang chạy: Hiển thị thanh tiến trình/spinner với thông báo `"Đang kiểm tra kết nối và cấu trúc bảng..."`.
  - Trạng thái hoàn thành (Success):
    - Hiển thị thẻ kết quả màu xanh (`bg-emerald-500/10 border-emerald-500/30 text-emerald-600 dark:text-emerald-400`).
    - Icon Checkmark `CheckCircle2` kèm thông điệp: `"Xác thực kết nối & cấu trúc bảng thành công (5/5 checks passed)."`
  - Trạng thái thất bại (Failed/Error):
    - Hiển thị thẻ kết quả màu đỏ (`bg-rose-500/10 border-rose-500/30 text-rose-600 dark:text-rose-400`).
    - Icon Cảnh báo `AlertCircle` kèm thông điệp lỗi ngắn gọn.
  - Log Terminal: Mặc định ẩn, chỉ hiển thị nút bấm `[👁 Xem chi tiết log / View Raw Logs]` (mở rộng khi click) để tránh choán diện tích giao diện.

## 3. Kế hoạch Kiểm thử & Xác minh (Verification Plan)
1. **Build Frontend**:
   ```bash
   npm --prefix frontend run build
   ```
2. **Browser Automation Testing (Playwright / CDP) - Mandatory Gate**:
   - Mở trình duyệt CDP tới `http://127.0.0.1:3010/sources`.
   - Nhấn **New Ingestion** hoặc **Clone Source** để mở modal.
   - Nhấn **Test Source** và xác nhận thẻ tóm tắt hiển thị gọn gàng, không bị bung log thô.
   - Xác nhận footer (**Cancel**, **Preview Changes**) luôn hiển thị rõ ràng, cố định và click được bình thường.
   - Chụp ảnh màn hình làm bằng chứng trực quan.
