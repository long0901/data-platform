# Tài liệu Thiết Kế: Tách Biệt Form Modal Cho Database Sources và Import File

Tài liệu đặc tả việc phân tách hiển thị modal cấu hình giữa **Database Sources** và **Import File**, loại bỏ thanh chọn tab `Source Type` ở đầu modal, giữ nguyên 100% toàn bộ logic và các trường cấu hình hiện có.

---

## 1. Mục Tiêu
- **Trang Database Sources (`/dlt`, `/dlt/[source]`)**:
  - Tiêu đề modal: `Add Database Ingestion Source` (khi tạo mới) / `Edit Database Source: {name}` (khi chỉnh sửa).
  - Không hiển thị 2 thẻ chọn Source Type (`SQL Database` vs `CSV / Parquet Landing`).
  - Giữ nguyên 100% các bước và trường dữ liệu của Database Source.

- **Trang Import File (`/dlt/files`, `/dlt/files/[file]`)**:
  - Tiêu đề modal: `Import File into Data Warehouse` (khi tạo mới) / `Edit File Ingestion: {name}` (khi chỉnh sửa).
  - Không hiển thị 2 thẻ chọn Source Type.
  - Giữ nguyên 100% 5 bước cấu hình file (Kéo thả Landing Zone, Format, Bảng đích, Ánh xạ cột, Entity Tagging).

---

## 2. Thiết Kế Chi Tiết

### A. Title theo ngữ cảnh `sourceType`
- Khi `sourceType === "filesystem"`:
  - Tạo mới: `"Import File into Data Warehouse"`
  - Sửa: `"Edit File Ingestion Configuration"`
- Khi `sourceType === "database"`:
  - Tạo mới: `"Add Database Ingestion Source"`
  - Sửa: `"Edit Database Source"`
  - Clone: `"Clone Database Source"`

### B. Ẩn khối Source Type Selector
- Loại bỏ khối `div` chứa 2 thẻ chọn `SQL Database` và `CSV / Parquet Landing`.
- Modal tự động xác định `sourceType` dựa vào prop `defaultType` hoặc `presetFromFile` hoặc `initialData?.spec?.source_type`.

### C. Logic xử lý, validation và API
- **100% Giữ nguyên**:
  - `apiCreateSourcePlan`
  - `apiApply`
  - `apiInspectUploadLandingFile`
  - `apiRecordFileImportLog`
  - `apiRunSource`
  - Review Zipper Diff Step & Downstream dbt model execution

---

## 3. Kế Hoạch Triển Khai
1. Cập nhật `frontend/src/components/ui/SourceFormModal.tsx`.
2. Kiểm tra type check: `npm --prefix frontend run build`.
3. Rebuild Docker container `platform-web`.
4. Browser automation Playwright/Puppeteer kiểm tra mở modal từ cả 2 trang (`/dlt` và `/dlt/files`) và chụp ảnh nghiệm thu.
