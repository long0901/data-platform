# Kịch Bản Kiểm Thử Trực Quan File CSV Trên 3 Chế Độ (Merge, Append, Replace) & Bằng Chứng UI

## 1. Mục Tiêu

Thực hiện kiểm thử tương tác thực tế toàn diện trên giao diện Web UI (sử dụng Browser Automation Puppeteer mô phỏng người dùng thật) cho tất cả các chế độ nạp CSV:
- **Kịch bản A (Mode MERGE - Upsert & Deduplication)**: Cập nhật dòng cũ + chèn dòng mới cho chi nhánh Cần Thơ (`CT`).
- **Kịch bản B (Mode APPEND - Nạp Nối Tiếp)**: Nạp nối tiếp dữ liệu chi nhánh Hải Phòng (`HP`) vào bảng dùng chung.
- **Kịch bản C (Mode REPLACE - Truncate & Replace)**: Ghi đè toàn bộ dữ liệu bảng đích độc lập.
- **Kịch bản D (Schema Evolution)**: Tự động thêm cột mới (`discount_percent`, `customer_notes`) khi file nạp có cột mới.

Mỗi kịch bản đều có ảnh chụp màn hình UI thực tế (Modal, Form, Audit Trail, Postgres Table Viewer) làm bằng chứng.
