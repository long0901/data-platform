# Design Spec: Comprehensive JSON & JSONL File Ingestion Testing Across All Modes

**Date**: 2026-08-25  
**Topic**: End-to-End Visual Verification of JSON/JSONL Ingestion (`replace`, `merge`, `append`, Schema Evolution & Nested Objects)

---

## 1. Context & Objectives

Hệ thống Archetype hỗ trợ đầy đủ cả 2 chuẩn dữ liệu JSON phổ biến:
- **JSON Lines (`.jsonl`, `.ndjson`)**: Chuẩn nạp streaming/log phổ biến trong Big Data & Data Engineering.
- **JSON Array / Object (`.json`)**: Chuẩn trao đổi dữ liệu REST API và tài liệu cấu trúc.

Mục tiêu kịch bản:
1. Tạo 4 tập tin kiểm thử mô phỏng đa định dạng (`.jsonl`, `.json` array, nested json).
2. Kiểm chứng đầy đủ 3 chế độ nạp (`replace`, `merge`, `append`) và **Schema Evolution** (tự động xử lý nested json dict/list sang chuỗi hợp lệ trong PostgreSQL DWH).
3. Chụp ảnh màn hình bằng chứng trực quan ở từng bước và kiểm chứng trực tiếp trên PostgreSQL Catalog.

---

## 2. Test Scenarios Definition

### Scenario 1: `replace` (Khởi tạo bảng với JSONL ban đầu)
- **File**: `json_scenario_base.jsonl` (3 rows: `JSON-001`, `JSON-002`, `JSON-003`, Entity: `HCM`)
- **Destination Table**: `raw.sales_orders_json_matrix`
- **Disposition**: `replace`
- **Primary Key**: `order_id`

### Scenario 2: `merge` (Upsert dữ liệu từ JSON Array `.json`)
- **File**: `json_scenario_merge.json` (2 rows: `JSON-001` cập nhật `revenue = 9999.00`, `JSON-004` chèn mới, Entity: `HCM`)
- **Destination Table**: `raw.sales_orders_json_matrix`
- **Disposition**: `merge` (Primary Key: `order_id, _entity_code`)

### Scenario 3: `append` (Nối tiếp dữ liệu chi nhánh Đà Nẵng)
- **File**: `json_scenario_append.jsonl` (2 rows: `JSON-DN-01`, `JSON-DN-02`, Entity: `DN`)
- **Destination Table**: `raw.sales_orders_json_matrix`
- **Disposition**: `append`

### Scenario 4: `replace` + Schema Evolution (Mở rộng cấu trúc & Nested JSON)
- **File**: `json_scenario_schema_evolution.json` (2 rows: `JSON-EVO-01`, `JSON-EVO-02`, chứa thêm cột `device_metadata` object và `tags` array)
- **Destination Table**: `raw.sales_orders_json_matrix`
- **Disposition**: `replace`
