# Scenario Test Plan: dbt Incremental Materialization & Merge Strategy

**Goal:** Kiểm thử toàn diện tính năng Incremental Materialization (`materialized: incremental`), `unique_key`, `incremental_strategy: merge`, `on_schema_change: append_new_columns`, và khối Jinja `{% if is_incremental() %}` trên model `fact_unified_sales`.

## Execution Steps

- [ ] **Step 1: Open dbt Studio, Select `fact_unified_sales`, Inspect Data Preview (Initial 14 rows)**
- [ ] **Step 2: Open Model Form Modal for `fact_unified_sales`**
- [ ] **Step 3: Configure `materialized: incremental`, `unique_key: "order_id, source_system"`, `strategy: merge`, `on_schema_change: append_new_columns`, and insert `{% if is_incremental() %}`**
- [ ] **Step 4: Preview Plan Diff**
- [ ] **Step 5: Apply Plan to Workspace Bundle**
- [ ] **Step 6: Execute Initial Build (`dbt build --select fact_unified_sales`)**
- [ ] **Step 7: Verify Compiled SQL and Data Preview (14 rows)**
- [ ] **Step 8: Simulate Incoming Incremental Data in RAW (Update `ORD_MY_001` + Insert 2 New Rows `ORD_INC_101`, `ORD_INC_102`)**
- [ ] **Step 9: Execute Incremental Build (`dbt build --select fact_unified_sales`)**
- [ ] **Step 10: Verify Data Preview Grid (16 rows total, updated revenue reflected)**
- [ ] **Step 11: Cleanup Mock Data and Update Walkthrough Report**
