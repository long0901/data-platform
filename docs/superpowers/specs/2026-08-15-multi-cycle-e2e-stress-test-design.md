# Multi-Cycle E2E Stress & Verification Test Suite Design

## 1. Mục tiêu & Bối cảnh

Hệ thống Data Platform đã hỗ trợ đầy đủ luồng declarative Ingestion từ giao diện người dùng (UI) $\rightarrow$ Backend Bundle Diff/Apply $\rightarrow$ Airflow DAG Compiler $\rightarrow$ Airflow Worker (dlt engine) $\rightarrow$ PostgreSQL DWH (`raw.*`, `_dlt_loads`, `_dlt_version`, `_dlt_pipeline_state`) $\rightarrow$ Trang chi tiết Ingestion Source riêng (`/dlt/[source]`).

Tài liệu này đặc tả bộ kiểm thử tự động nhiều vòng (Multi-Cycle E2E Stress & Verification Test Suite) sử dụng CDP Real-User Simulation với Playwright, nhằm kiểm tra độ bền vững, tính đúng đắn và độ chính xác 100% của toàn bộ luồng dữ liệu và giao diện, bao gồm cả Full Load, Incremental Sync, Schema Evolution, và Vòng đời Source (Tạo, Sửa, Xóa).

---

## 2. Kiến trúc Bộ Kiểm thử & Trình điều khiển

### 2.1 Thành phần tham gia kiểm thử
- **MySQL Container (`source-mysql:5.7`)**: Đóng vai trò Source Database thật (`orders_db.app_events`).
- **PostgreSQL 18 DWH (`postgres:18`)**: Đích nạp dữ liệu thật (`raw.*` và các bảng metadata `_dlt_*`).
- **Airflow 3.3.0 (`CeleryExecutor` trên Redis)**: Chạy task dlt trên `airflow-worker`.
- **Platform API (`FastAPI`)**: Backend quản lý workspace bundle, compilers, và status aggregator.
- **Platform Web (`Next.js 15`)**: Giao diện Ingestion Hub (`/dlt`) và trang chi tiết (`/dlt/[source]`).
- **Playwright CDP Driver (`scratch/cdp_multi_round_stress_test.mjs`)**: Mô phỏng hành vi người dùng thật (mouse movement, click, gõ phím, chụp ảnh bằng chứng).

---

## 3. Kịch bản 4 Vòng Kiểm thử & 16 Checkpoints Chụp ảnh

### Vòng 1: Tạo mới Source & Full Load Ban đầu (55 Rows)
1. **Checkpoint 01**: Mở `/dlt`, bấm `+ Tạo Source Mới` $\rightarrow$ Lưu `01_v1_create_modal_opened.png`.
2. **Checkpoint 02**: Điền form tạo Source MySQL (`name: e2e_stress_mysql`, `connection: mysql_orders`, `table: app_events`, `dest_table: stress_events_raw`, `cursor: occurred_at`, `pk: event_id`) $\rightarrow$ Lưu `02_v1_form_filled.png`.
3. **Checkpoint 03**: Bấm `Xem trước kế hoạch` $\rightarrow$ Xem diff yaml bundle $\rightarrow$ Lưu `03_v1_plan_diff_review.png`.
4. **Checkpoint 04**: Bấm `Áp dụng vào Workspace` $\rightarrow$ Xác nhận Source xuất hiện trên Ingestion Hub $\rightarrow$ Lưu `04_v1_source_created_in_hub.png`.
5. **Checkpoint 05**: Bấm `Test Run` lần 1 $\rightarrow$ Kích hoạt Airflow run $\rightarrow$ Lưu `05_v1_test_run_terminal_running.png`.
6. **Checkpoint 06**: Test Run hoàn tất $\rightarrow$ Đối soát PostgreSQL `raw.stress_events_raw` có đúng 55 records $\rightarrow$ Lưu `06_v1_run_success.png`.

### Vòng 2: Incremental Load (Bơm thêm 20 Rows mới vào MySQL)
7. **Checkpoint 07**: Bơm thêm 20 records (ID 56–75, timestamp `2026-08-16T...`) vào MySQL `orders_db.app_events`.
8. **Checkpoint 08**: Kích hoạt `Test Run` lần 2 từ UI $\rightarrow$ Lưu `07_v2_incremental_test_run_triggered.png`.
9. **Checkpoint 09**: Đợi run hoàn tất $\rightarrow$ Đối soát PostgreSQL `raw.stress_events_raw` có đúng **75 records** (chỉ nạp thêm 20 records mới theo con trỏ incremental, không duplicate) $\rightarrow$ Lưu `08_v2_incremental_verified.png`.

### Vòng 3: Khảo sát Chuyên sâu 5 Tầng trên Trang Chi tiết (`/dlt/e2e_stress_mysql`)
10. **Checkpoint 10**: Điều hướng sang `/dlt/e2e_stress_mysql` $\rightarrow$ Kiểm tra 4 StatCards (Airflow Success, Tổng 75 rows, Last load 20 rows, Cursor) + Bảng `_dlt_loads` hiển thị 2 đợt nạp (+55 và +20) $\rightarrow$ Lưu `09_v3_detail_kpi_loads.png`.
11. **Checkpoint 11**: Chuyển sang Tab `Schema` $\rightarrow$ Kiểm tra cấu trúc cột, kiểu dữ liệu, nhãn PK/CURSOR, và nhãn tím `Cột hệ thống dlt` $\rightarrow$ Lưu `10_v3_detail_schema.png`.
12. **Checkpoint 12**: Chuyển sang Tab `Dữ liệu` $\rightarrow$ Xem trước 20 dòng bảng RAW từ PostgreSQL $\rightarrow$ Lưu `11_v3_detail_data_preview.png`.
13. **Checkpoint 13**: Chuyển sang Tab `Code` $\rightarrow$ Kiểm tra Spec YAML và Compiled Python code $\rightarrow$ Lưu `12_v3_detail_code.png`.

### Vòng 4: Vòng đời Sửa & Xóa An toàn (Edit & Cleanup Lifecycle)
14. **Checkpoint 14**: Bấm nút `Sửa` $\rightarrow$ Kiểm tra Modal hiển thị đầy đủ thông tin source $\rightarrow$ Lưu `13_v4_edit_modal.png`.
15. **Checkpoint 15**: Bấm nút `Xóa` $\rightarrow$ ConfirmDangerDialog mở, yêu cầu gõ đúng tên source để xác nhận $\rightarrow$ Lưu `14_v4_delete_dialog.png`.
16. **Checkpoint 16**: Xác nhận xóa $\rightarrow$ Điều hướng về `/dlt`, kiểm tra source đã được gỡ bỏ an toàn khỏi DAGs, trong khi dữ liệu RAW trong PostgreSQL vẫn được bảo toàn nguyên vẹn $\rightarrow$ Lưu `15_v4_cleanup_verified.png`.

---

## 4. Tiêu chí Đánh giá & Bằng chứng Nghiệm thu

- Không có lỗi console hoặc lỗi mạng trong suốt quá trình chạy.
- 100% assertions về số dòng và cấu trúc dữ liệu giữa MySQL và PostgreSQL đều khớp chính xác.
- Báo cáo tổng hợp cùng toàn bộ 15+ ảnh chụp bằng chứng được trình bày trực quan trong `walkthrough.md`.
