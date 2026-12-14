# Design Spec: dbt Studio Native Enterprise Enhancement

**Date**: 2026-08-25  
**Topic**: Upgrading the dbt Transformation Studio (`/dbt`) with 100% Native dbt Core 1.11 & Airflow 3 Capabilities

---

## 1. Executive Summary & Goals

Trang `/dbt` là trung tâm quản lý lớp biến đổi dữ liệu (Transformation Layer) của Platform. Mục tiêu của thiết kế này là bổ sung toàn bộ các tính năng chuẩn **Native** của dbt Core 1.11 và Airflow 3 Task SDK:
1. **Materialization Nâng Cao (Incremental Models)**: Hỗ trợ `materialized: incremental`, `unique_key`, `incremental_strategy: 'merge' | 'delete+insert' | 'append'`, và `on_schema_change`.
2. **Data Quality & Generic Data Tests**: Khai báo và thực thi 4 generic tests chuẩn (`not_null`, `unique`, `accepted_values`, `relationships`), hiển thị kết quả kiểm thử (`pass` / `fail`) từ `run_results.json`.
3. **Interactive Data Preview Grid**: Xem trước dữ liệu thực tế dạng bảng (tên cột, kiểu dữ liệu, phân trang) bằng cách truy vấn PostgreSQL DWH hoặc `dbt show`.
4. **Independent `dbt test` Execution**: Nút chạy kiểm thử độc lập qua static DAG `adhoc_dbt` mà không cần rebuild model.
5. **Jinja Reference Helper Toolbar**: Hỗ trợ chèn nhanh `{{ ref('...') }}` và `{{ source('raw', '...') }}` với danh sách gợi ý upstream models và sources có sẵn trong Workspace.

---

## 2. Architecture & Data Flow

```
                               ┌──────────────────────────────────────────────┐
                               │           dbt Studio UI (/dbt)               │
                               │  • Lineage Graph • Monaco Editor (Jinja)     │
                               │  • Data Preview Grid • Tests & Quality Tab   │
                               └──────────────────────┬───────────────────────┘
                                                      │
                            ┌─────────────────────────┴─────────────────────────┐
                            ▼                                                   ▼
               ┌────────────────────────┐                          ┌────────────────────────┐
               │    Workspace Bundle    │                          │   Airflow 3 Task SDK   │
               │  (models/<name>.yaml)  │                          │       (adhoc_dbt)      │
               └────────────┬───────────┘                          └────────────┬───────────┘
                            │                                                   │
                            ▼                                                   ▼
               ┌────────────────────────┐                          ┌────────────────────────┐
               │      dbt Compiler      │                          │     dbt CLI Engine     │
               │  • model.sql           │                          │  • dbt show (Preview)  │
               │  • schema.yml (tests)  │                          │  • dbt build (Build)   │
               │  • sources.yml         │                          │  • dbt test (Test)     │
               └────────────┬───────────┘                          └────────────┬───────────┘
                            │                                                   │
                            └─────────────────────────┬─────────────────────────┘
                                                      │
                                                      ▼
                                       ┌─────────────────────────────┐
                                       │   target/manifest.json      │
                                       │   target/run_results.json   │
                                       │   PostgreSQL 18 DWH         │
                                       │   (staging, dwh, mart)      │
                                       └─────────────────────────────┘
```

---

## 3. Component Details & Specifications

### 3.1. ModelSpec & Compiler (`backend/platform/app/bundle/schema.py` & `dbt_compiler.py`)
- **Mở rộng `ModelSpec`**:
  ```python
  class ModelSpec(BaseModel):
      layer: Literal["staging", "dwh", "mart"]
      materialized: Literal["view", "table", "incremental", "ephemeral"] = "view"
      unique_key: Optional[str | list[str]] = None
      incremental_strategy: Optional[Literal["merge", "delete+insert", "append"]] = None
      on_schema_change: Optional[Literal["append_new_columns", "sync_all_columns", "fail", "ignore"]] = None
      sql: str = ""
      tests: dict[str, list] = Field(default_factory=dict) # e.g. {"order_id": ["not_null", "unique"]}
      columns: dict[str, dict[str, Any]] = Field(default_factory=dict) # e.g. {"order_id": {"description": "Primary key"}}
      tags: list[str] = Field(default_factory=list)
      indexes: list[IndexSpec] = Field(default_factory=list)
      rls: bool = False
  ```
- **Sinh `schema.yml`**:
  `dbt_compiler.py` tự động xuất ra cấu hình chuẩn:
  ```yaml
  version: 2
  models:
    - name: fact_unified_sales
      config:
        materialized: incremental
        unique_key: order_id
        incremental_strategy: merge
        on_schema_change: append_new_columns
        schema: dwh
      columns:
        - name: order_id
          description: "Mã đơn hàng duy nhất"
          tests:
            - not_null
            - unique
        - name: status
          tests:
            - accepted_values:
                values: ['completed', 'pending', 'cancelled']
  ```

### 3.2. Data Preview & Testing API Endpoints (`backend/platform/app/api.py`)
1. **`GET /api/models/{model_name}/preview-data`**:
   - Truy vấn 50 dòng đầu tiên từ bảng/view tương ứng trong PostgreSQL (`staging.<name>`, `dwh.<name>`, hoặc `mart.<name>`).
   - Trả về danh sách cột, kiểu dữ liệu, các dòng dữ liệu mẫu, và tổng số bản ghi.
2. **`GET /api/models/{model_name}/tests`**:
   - Đọc từ `manifest.json` và `run_results.json` để trích xuất danh sách bài test gắn với model, trạng thái lần chạy gần nhất (`pass`, `fail`, `error`), và thông điệp lỗi (nếu có).
3. **`POST /api/models/{model_name}/run`**:
   - Hỗ trợ `action: "preview" | "build" | "test"`.

### 3.3. Frontend dbt Studio UI Enhancements (`frontend/src/app/dbt/` & `ModelFormModal.tsx`)
1. **Model Detail Tabs Layout**:
   - **Tab 1: Definition SQL**: Monaco Editor với cú pháp Jinja/SQL.
   - **Tab 2: Compiled SQL**: Monaco Editor xem mã SQL sau biên dịch.
   - **Tab 3: Data Preview**: Bảng dữ liệu Grid Table (tên cột, data type, phân trang, filter).
   - **Tab 4: Data Tests & Schema**: Hiển thị danh sách cột, kiểu dữ liệu, mô tả và các bài test (`not_null`, `unique`, `accepted_values`, `relationships`) kèm trạng thái (`✓ Pass` / `✕ Fail`).
2. **Thanh Công Cụ Jinja Helper (Code Toolbar)**:
   - Nút bấm nhanh: `+ ref(...)`, `+ source(...)`, `+ config(...)`, `+ is_incremental()`.
   - Danh sách dropdown gợi ý các upstream models và raw tables để chèn trực tiếp vào con trỏ editor.
3. **Nút Thao Tác Trực Tiếp**:
   - Nút **"Test"**: Chạy riêng `dbt test` để kiểm thử dữ liệu mà không cần build lại bảng.
   - Nút **"Preview"**: Chạy `dbt show` và nạp dữ liệu vào tab Data Preview.
   - Nút **"Build"**: Chạy `dbt build` kèm hộp thoại cảnh báo an toàn.
4. **Modal Create / Edit Model Nâng Cấp**:
   - Thêm lựa chọn `materialized: incremental` với các trường cấu hình `unique_key`, `incremental_strategy`.
   - Bổ sung bảng cấu hình Data Tests cho các cột.

---

## 4. Verification Plan

1. **Automated Unit & Integration Tests**:
   - Kiểm tra `dbt_compiler.py` sinh đúng cấu hình `incremental`, `columns`, và `tests` trong `schema.yml`.
   - Kiểm tra API `/api/models/{model_name}/preview-data` và `/api/models/{model_name}/tests`.
2. **End-to-End Browser Verification**:
   - Sử dụng Puppeteer/Browser Automation tương tác trên Web UI:
     - Tạo/chỉnh sửa model có `incremental` và `data_tests`.
     - Bấm nút **"Test"** và xem kết quả kiểm thử.
     - Chuyển tab **Data Preview** và xem bảng dữ liệu.
     - Chụp ảnh màn hình bằng chứng trực quan và cập nhật `walkthrough.md`.
