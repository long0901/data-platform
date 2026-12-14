# Thiết kế Kỹ thuật: Giao diện Terminal Light Mode & Bộ Phân tích Mã Màu ANSI

- **Mã tính năng**: `light-mode-terminal`
- **Mục tiêu**: Đồng bộ trải nghiệm hiển thị Terminal log sang giao diện **Light Mode** theo phong cách Modern Light Console (tương tự GitHub Actions / Vercel), đồng thời xử lý triệt để các ký tự escape ANSI (`\x1b[...]`) để mang lại trải nghiệm xem log chuyên nghiệp, sắc nét, không bị rác ký tự.

---

## 1. Yêu cầu Thiết kế (Requirements & Specifications)

### 1.1. Bảng màu & Phong cách Giao diện (Design Tokens)
- **Màu nền Terminal**: `--color-terminal-bg: #f8fafc` (Slate-50) với viền bo góc mượt mà `border border-border`.
- **Màu chữ mặc định**: `--color-terminal-fg: #0f172a` (Slate-900), font chữ Mono chuyên dụng cho lập trình (`font-mono text-xs`).
- **Thanh Header Terminal**: Nền `bg-surface-light/80 border-b border-border`, hiển thị:
  - Run ID & Task name.
  - Trạng thái Run (`running`, `success`, `failed`) kèm chấm trạng thái sinh động.
  - Nút **Copy Logs** tiện dụng để copy toàn bộ log chỉ với 1 click.

### 1.2. Bộ Xử lý & Tô màu Mã ANSI (ANSI Parser Utility)
- Tạo tiện ích `frontend/src/lib/ansi.ts`:
  - Phân tích và tách chuỗi chứa mã màu ANSI (ví dụ `\x1b[32m`, `\x1b[33m`, `\x1b[31m`, `\x1b[36m`, `\x1b[0m`).
  - Chuyển đổi mã ANSI sang class Tailwind / CSS tương ứng trong Light Mode:
    - Xanh lá (`\x1b[32m`): `text-success` (`#16a34a`, font đậm).
    - Vàng cam (`\x1b[33m`): `text-warning` (`#d97706`, font đậm).
    - Đỏ (`\x1b[31m`): `text-danger` (`#dc2626`, font đậm).
    - Xanh lam (`\x1b[36m` / `\x1b[34m`): `text-primary` (`#2563eb`).
    - Reset (`\x1b[0m`): trở về màu chữ mặc định.
  - Tự động nhận diện và làm nổi bật các tag đặc trưng của Airflow / dbt:
    - `[info]`: màu xanh lam nhạt / xám đậm.
    - `[warning]`: màu cam hổ phách.
    - `[error]`: màu đỏ.
    - `::group::` / `::endgroup::`: màu xám nhạt chú thích nhóm lệnh.

### 1.3. Tính năng & Tương tác (Interactions)
- **Auto-scroll to Bottom**: Tự động cuộn xuống cuối log khi có dòng log mới streaming từ worker.
- **Copy to Clipboard**: Nút "Copy Logs" trên header thanh công cụ với icon đổi sang dấu tích ✓ sau khi copy.
- **Không vỡ layout**: Tương thích hoàn hảo với thuộc tính `fillHeight` trong Slide-Over Drawer hoặc khung cố định trên trang.

---

## 2. Kế hoạch Kiểm thử (Verification Plan)
- **TypeScript & ESLint**: Không có lỗi lint hoặc ép kiểu.
- **E2E Playwright Automation**: Chụp ảnh màn hình kiểm thử trực quan trên trang `/pipelines/[dag]` và `/dlt/[source]`, kiểm tra:
  - Khung log có nền sáng `#f8fafc`, viền xám hài hòa với toàn trang.
  - Không còn xuất hiện ký tự rác `[32m`, `[33m`.
  - Nút Copy Logs hoạt động mượt mà.
