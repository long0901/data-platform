# E2E Manual User Scenario Testing Plan: File Ingestion & Audit Logs

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Xây dựng và thực thi kịch bản kiểm thử toàn diện mô phỏng 100% hành vi người dùng thật (Manual User Flow) tương tác trên giao diện Web UI: từ Kéo thả file nguồn CSV, cấu hình Bảng đích, Ánh xạ cột (Column Mapping), Gắn nhãn chi nhánh (Entity Tagging), Kiểm tra sơ đồ Downstream dbt Models, Áp dụng Plan Diff, Thực thi Ingestion vào PostgreSQL DWH, cho đến Tra cứu File Ingestion Logs, Xem trước 50 dòng và Tải file gốc.

**Architecture:** 
1. **Mô phỏng Người dùng thật (Browser Automation via Puppeteer/CDP)**:
   - Kịch bản gồm 2 chi nhánh độc lập (`Hà Nội - HN` và `Hồ Chí Minh - HCM`) nạp 2 file CSV có cấu trúc header khác nhau vào cùng bảng đích `raw.sales_orders`.
   - Thao tác thực tế qua DOM: Kéo thả file vào Dropzone, gõ bàn phím (typing simulation), chọn dropdown, bấm nút Auto snake_case, cuộn trang mượt, mở modal preview, tải file.
2. **Xác thực Đa tầng (Multi-layer Verification)**:
   - Tầng UI: Kiểm tra trạng thái hiển thị, màu sắc badge, responsive modal, bảng mapping, đồ thị dbt downstream.
   - Tầng Control Plane & Workspace: Kiểm tra Plan Diff (`POST /api/plan`), Apply snapshot (`POST /api/apply`).
   - Tầng Data Warehouse (PostgreSQL 18): Truy vấn trực tiếp `raw.sales_orders` để xác thực dữ liệu 2 chi nhánh được nạp chính xác, đúng kiểu, có cột `branch_id` và khử trùng lặp (Merge/Upsert).
   - Tầng Audit Trail: Kiểm tra bảng `File Ingestion Logs` lưu đúng dung lượng, thời gian nạp, số dòng, trạng thái và mở được modal chi tiết mapping / preview 50 dòng.

**Tech Stack:** Next.js 16 (React 19, Tailwind CSS), FastAPI (Python 3.13), Puppeteer CDP, dlt 1.30.0, dbt 1.11, PostgreSQL 18.

## Global Constraints

- Chạy kiểm thử trên giao diện thật (Port 3000 kết nối Platform API 8010).
- Chụp ảnh màn hình (Screenshot PNG chất lượng cao) ở từng bước thao tác để làm bằng chứng trực quan không thể chối cãi.
- Tuân thủ quy chuẩn `AGENTS.md`: commit local sau mỗi task, không push, báo cáo hoàn toàn bằng tiếng Việt.

---

### Task 1: Chuẩn bị Dữ liệu Mẫu & Kịch bản Nghiệp vụ 2 Chi nhánh (HN & HCM)

**Files:**
- Create: `/tmp/test_scenarios/sales_orders_hn.csv`
- Create: `/tmp/test_scenarios/sales_orders_hcm.csv`

**Interfaces:**
- File HN: Header tiếng Anh viết hoa `OrderID, CustName, OrderDate, Qty, Total` (5 đơn hàng chi nhánh HN).
- File HCM: Header tiếng Việt không dấu `Ma_Don, Ten_Khach, Ngay_Dat, So_Luong, Tong_Tien` (5 đơn hàng chi nhánh HCM).
- Bảng đích chung: `raw.sales_orders` với schema chuẩn snake_case: `order_id, customer_name, order_date, quantity, revenue, branch_id`.

- [ ] **Step 1: Khởi tạo thư mục và 2 file CSV mẫu**
- [ ] **Step 2: Kiểm tra tính hợp lệ của file CSV**

---

### Task 2: Kịch bản 1 — Mô phỏng Người dùng Nạp File Chi nhánh Hà Nội (HN Flow)

**Files:**
- Modify: `scratch/e2e_manual_user_scenario.mjs`
- Evidence: `step_01_user_open_modal.png`
- Evidence: `step_02_hn_file_dropped_inspected.png`
- Evidence: `step_03_hn_destination_and_column_mapping.png`
- Evidence: `step_04_hn_entity_tagging_and_downstream_dbt.png`
- Evidence: `step_05_hn_plan_diff_review.png`
- Evidence: `step_06_hn_applied_and_ingested.png`

- [ ] **Step 1: Viết script mô phỏng tương tác UI cho Chi nhánh HN**
- [ ] **Step 2: Thực thi script và chụp các ảnh từ Step 1 đến Step 6**
- [ ] **Step 3: Kiểm tra dữ liệu trong PostgreSQL DWH (`raw.sales_orders`)**

---

### Task 3: Kịch bản 2 — Mô phỏng Người dùng Nạp File Chi nhánh Hồ Chí Minh (HCM Shared Destination Flow)

**Files:**
- Modify: `scratch/e2e_manual_user_scenario.mjs`
- Evidence: `step_07_hcm_file_dropped.png`
- Evidence: `step_08_hcm_collision_notice_and_custom_mapping.png`
- Evidence: `step_09_hcm_entity_tagging_hcm.png`
- Evidence: `step_10_hcm_plan_diff_review.png`
- Evidence: `step_11_postgres_10_rows_both_branches.png`

- [ ] **Step 1: Viết script mô phỏng nạp file HCM vào cùng bảng đích**
- [ ] **Step 2: Thực thi script và chụp các ảnh từ Step 7 đến Step 10**
- [ ] **Step 3: Kiểm tra dữ liệu tổng hợp 10 dòng trong PostgreSQL DWH**

---

### Task 4: Kịch bản 3 — Kiểm tra Toàn diện Tab "File Ingestion Logs" (Audit Trail, Preview 50 Rows, Download, Detail Dialog)

**Files:**
- Modify: `scratch/e2e_manual_user_scenario.mjs`
- Evidence: `step_12_file_ingestion_logs_audit_table.png`
- Evidence: `step_13_preview_modal_hn_file.png`
- Evidence: `step_14_mapping_detail_dialog_hn.png`
- Evidence: `step_15_mapping_detail_dialog_hcm.png`

- [ ] **Step 1: Viết script kiểm tra các tương tác trên tab File Ingestion Logs**
- [ ] **Step 2: Thực thi script và chụp các ảnh từ Step 12 đến Step 15**
- [ ] **Step 3: Tổng hợp toàn bộ 15 ảnh bằng chứng vào `walkthrough.md`**
