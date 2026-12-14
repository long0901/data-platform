# Design Spec: Source/Destination Form Layout & Dynamic Primary Key Columns Loading

## 1. Context & Motivation

Trong giao diện cấu hình Ingestion Source (`SourceFormModal.tsx`), việc phân tách trực quan thành 2 khối rõ ràng **Source Configuration (Nguồn dữ liệu)** và **Destination Configuration (Đích nạp DWH)** giúp kỹ sư dữ liệu nắm bắt luồng ELT tức thì.

Đồng thời:
- Phía **Source** được tối giản thành các ô Text Input nhập tay thuần túy (không dùng dropdown giả định).
- Phía **Destination** hiển thị rõ ràng schema đích cố định là `raw`, dropdown `RAW Destination Table` (`dest_table`) lấy bảng thực tế trong schema `raw`, và dropdown `Primary Key` sẽ tự động kích hoạt truy vấn `pgColumns("raw", destTable)` để đổ danh sách các cột thật của bảng đó vào cho người dùng chọn.

---

## 2. Detailed UI & Functional Design

### 2.1. Phân chia Khối Giao diện (Layout Sections)

```
┌────────────────────────────────────────────────────────┐
│ Modal: Create Ingestion Source                         │
├────────────────────────────────────────────────────────┤
│ [Source Type Tabs: Database | Navision | Filesystem | Python]
│                                                        │
│ General: [Source Identifier *] [Target Pipeline *]     │
│                                                        │
│ ┌── 1. SOURCE CONFIGURATION ─────────────────────────┐ │
│ │ Engine: (o) MySQL  ( ) PostgreSQL                  │ │
│ │ Connection Name: [ -- Select Connection --       v]│ │
│ │ Source Table Name: [ e.g. orders                 ] │ │
│ │ Source Schema: [ e.g. public / dbo (optional)    ] │ │
│ │ Incremental Column: [ e.g. updated_at (optional) ] │ │
│ └────────────────────────────────────────────────────┘ │
│                                                        │
│ ┌── 2. DESTINATION CONFIGURATION (PostgreSQL DWH) ───┐ │
│ │ Destination Schema: [ raw (Fixed)                ] │ │
│ │ Destination Table: [ -- Select RAW Table or Custom v]│
│ │ Write Disposition: [ merge (Upsert by PK)        v]│ │
│ │ Primary Key: [ -- Select Column or Custom...     v]│ │
│ └────────────────────────────────────────────────────┘ │
│                                                        │
│                                   [Cancel] [Preview Plan]
└────────────────────────────────────────────────────────┘
```

---

### 2.2. Chi tiết từng trường dữ liệu

#### A. Khối 1: SOURCE CONFIGURATION
- **`Connection Name (Registry)`**: Dropdown chọn connection từ registry (`apiListConnections`).
- **`Source Table Name`**: `<Input>` nhập tên bảng nguồn (`e.g. app_events, orders`).
- **`Source Schema (optional)`**: `<Input>` nhập schema nguồn (`e.g. public, dbo, crm`).
- **`Incremental Column (optional)`**: `<Input>` nhập cột tăng dần (`e.g. updated_at, occurred_at`).

#### B. Khối 2: DESTINATION CONFIGURATION
- **`Destination Schema`**: Hiển thị cố định là `raw` (với visual badge/input disabled ghi `raw (Warehouse Ingestion Schema)`).
- **`RAW Destination Table (dest_table)`**:
  - Sử dụng `SelectWithCustom`.
  - Danh sách gợi ý: Lấy danh sách bảng thực tế từ `pgListTables("raw")` + các `dest_table` hiện có trong workspace.
  - Option `Custom…` để gõ tên bảng đích mới.
- **`Write Disposition`**: `<select>` chọn `merge` / `append` / `replace`.
- **`Primary Key` (Dynamic Column Loading)**:
  - Khi `destTable` được chọn:
    - Nếu bảng đã tồn tại trong schema `raw`: Gọi `pgColumns("raw", destTable)` và đổ toàn bộ danh sách các cột thật của bảng vào options (kèm định dạng kiểu dữ liệu ví dụ `id (bigint) ★ PK`, `user_id (varchar)`,...).
    - Nếu bảng chưa có trong `raw` (bảng mới): Hiển thị các mẫu gợi ý (`id`, `id, _legal_entity`, `id, tenant_id`) + option `Custom...` để nhập tùy ý.

---

## 3. Verification Plan

1. **Frontend Build**: `npm --prefix frontend run build` (0 type error).
2. **Container Rebuild & CDP Browser Automation**:
   - Mở modal `Create Ingestion Source`.
   - Kiểm tra 2 khối giao diện Source & Destination rõ ràng.
   - Thử chọn bảng có sẵn trong RAW Destination Table ➔ Kiểm tra Primary Key tự động load danh sách cột thật của bảng.
   - Chụp ảnh màn hình bằng chứng trực quan.
3. **Backend Test Suite**: `PYTHONPATH=backend/platform backend/platform/.venv/bin/pytest backend/platform/tests/` (100% green).
