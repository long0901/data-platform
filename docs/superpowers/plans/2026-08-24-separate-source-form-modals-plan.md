# Kế hoạch Thực thi: Tách Biệt Form Modal Cho Database Sources và Import File

## User Review Required
> [!IMPORTANT]
> - Chỉ loại bỏ thanh chọn tab `Source Type` ở đầu modal và chuẩn hoá tiêu đề theo đúng ngữ cảnh.
> - **KHÔNG thay đổi** bất kỳ trường cấu hình, validation hay logic xử lý plan/apply/run nào bên trong.

## Chi tiết Triển Khai
1. **`frontend/src/components/ui/SourceFormModal.tsx`**:
   - Cập nhật tiêu đề động dựa trên `sourceType`:
     - Nếu `sourceType === "filesystem"`: `"Import File into Data Warehouse"` hoặc `"Edit File Ingestion Configuration"`.
     - Nếu `sourceType === "database"`: `"Add Database Ingestion Source"` hoặc `"Edit Database Source"` hoặc `"Clone Database Source"`.
   - Bỏ khối `div` chứa 2 thẻ chọn Source Type (`SQL Database` vs `CSV / Parquet Landing`).
   - Giữ nguyên 100% các trường cấu hình của Database và File.

2. **Build & Triển khai Docker**:
   ```bash
   npm --prefix frontend run build
   docker compose build platform-web && docker compose up -d --no-deps platform-web
   ```

3. **Kiểm thử Trực quan (MANDATORY GATE)**:
   - Chụp ảnh modal khi mở từ trang `/dlt` (Database Source) $\to$ `modal_database_source_clean.png`.
   - Chụp ảnh modal khi mở từ trang `/dlt/files` (Import File) $\to$ `modal_import_file_clean.png`.
