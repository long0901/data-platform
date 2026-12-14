# Scenario Test Plan: dbt Data Quality & Generic Tests Validation

**Goal:** Kiểm thử toàn diện tính năng Data Quality & Generic Data Tests trên model dbt (`not_null`, `unique`, `accepted_values`), ghi nhận bằng chứng hình ảnh từng bước cho cả Case A (Pass) và Case B (Phát hiện lỗi vi phạm).

## Execution Steps

- [ ] **Step 1: Open Studio & Select `stg_mysql_sales`**
- [ ] **Step 2: Open Model Form Modal**
- [ ] **Step 3: Configure Data Tests Rules (`order_id: not_null, unique` & `status: completed, pending, cancelled`)**
- [ ] **Step 4: Preview Plan Diff**
- [ ] **Step 5: Apply to Workspace & Sync `schema.yml`**
- [ ] **Step 6: Inspect Tests in Schema & Tests Tab**
- [ ] **Step 7: Execute `dbt test` for Clean Data (Case A: PASS)**
- [ ] **Step 8: Inject Invalid Row into RAW and Execute `dbt test` (Case B: FAIL Detected)**
- [ ] **Step 9: Cleanup Invalid Row and Re-verify PASS**
- [ ] **Step 10: Generate Visual Walkthrough Report**
