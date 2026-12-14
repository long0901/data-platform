# Kế hoạch Thực thi: Trang Chi Tiết Nạp File (`/dlt/files/[file]`)

Xây dựng trang chi tiết chuyên biệt **File Import Detail (`/dlt/files/[file]`)** hỗ trợ đầy đủ các tính năng:
- **Header Actions**: `[▶ Run / Rerun]`, `[✏ Edit Configuration]`, `[⬇ Download Raw File]`, `[🗑 Delete File]`.
- **4 Tabs**:
  1. `Data Preview (50 Rows)`: Bảng xem trước 50 dòng có kiểu dữ liệu + tìm kiếm.
  2. `Column Mapping`: Bảng đối chiếu ánh xạ cột + Entity Tagging preview.
  3. `Ingestion Configuration`: Cấu hình bảng đích, write mode, PK, downstream dbt models.
  4. `Load History & Logs`: Nhật ký các đợt nạp và Live Run execution logs.

---

## User Review Required

> [!IMPORTANT]
> 1. **URL Route**: `http://localhost:3010/dlt/files/[file]` (Ví dụ: `/dlt/files/sales_orders_hcm.csv`).
> 2. **Điều hướng từ bảng**: Bấm vào bất kỳ file nào trên trang `/dlt/files` sẽ mở ngay trang Detail này.
> 3. **Edit Action**: Bấm `[✏ Edit]` mở modal cho phép chỉnh sửa lại destination table, primary key, column mapping và entity code.

---

## Chi tiết Các File Triển Khai

### 1. `frontend/src/app/dlt/files/[file]/page.tsx` [NEW]
- Server/Client component trang chi tiết nạp file.
- Đọc thông tin file từ `apiGetFileImportLogs()`, `apiGetLandingFilePreview()`, `apiGetIngestionStatus()`.
- Render Header, 4 Stat/Meta Badges, Action bar và 4 Tabs.

### 2. `frontend/src/app/dlt/files/page.tsx` [MODIFY]
- Cập nhật sự kiện click vào dòng file để điều hướng: `router.push('/dlt/files/' + encodeURIComponent(log.file_path || log.filename))`.

---

## Kế hoạch Kiểm thử & Bằng chứng Trực quan
1. Build frontend & container:
   ```bash
   npm --prefix frontend run build
   docker compose build platform-web && docker compose up -d --no-deps platform-web
   ```
2. Chạy kịch bản Browser Automation Playwright/Puppeteer:
   - Truy cập `/dlt/files` $\to$ click vào file `sales_orders_hcm.csv`.
   - Kiểm tra mở trang `/dlt/files/sales_orders_hcm.csv`.
   - Kiểm tra Tab 1 (Data Preview 50 rows), Tab 2 (Column Mapping), Tab 3 (Configuration), Tab 4 (Load History).
   - Kiểm tra bấm nút `[✏ Edit]` mở modal cấu hình.
   - Chụp ảnh màn hình làm bằng chứng trực quan cho từng tab.
