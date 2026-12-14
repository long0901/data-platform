# Scenario Test Plan: dbt Interactive Data Preview Grid Table & Schema Inspection

**Goal:** Kiểm thử toàn diện tính năng Interactive Data Preview Grid Table (`GET /api/workspace/models/{name}/preview-data`), nhận diện kiểu dữ liệu cột, Live Client-Side Search, làm mới dữ liệu, và cơ chế Fallback an toàn cho model chưa được build.

## Execution Steps

- [ ] **Step 1: Inspect Staging View Preview (`stg_mysql_sales` with column types: varchar, numeric, bigint, date)**
- [ ] **Step 2: Test Live Search & Filtering on Region (`North`)**
- [ ] **Step 3: Test Live Search on Customer Name (`Nguyen Van A`)**
- [ ] **Step 4: Inspect Mart Aggregated Preview (`mart_regional_sales`)**
- [ ] **Step 5: Test Live Search on Mart Category (`Computers`)**
- [ ] **Step 6: Create New Unbuilt Model (`stg_test_unbuilt`)**
- [ ] **Step 7: Verify Safe Fallback Message in Data Preview for Unbuilt Model**
- [ ] **Step 8: Build the New Model (`dbt build --select stg_test_unbuilt`)**
- [ ] **Step 9: Verify Data Preview Grid Loads Data Immediately After Build**
- [ ] **Step 10: Cleanup Test Model and Generate Visual Walkthrough Report**
