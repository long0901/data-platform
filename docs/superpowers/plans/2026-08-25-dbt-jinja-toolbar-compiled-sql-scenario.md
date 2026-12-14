# Scenario Test Plan: dbt Jinja Helper Toolbar & Compiled SQL Resolution

**Goal:** Kiểm thử toàn diện tính năng Jinja Helper Toolbar (chèn `+ config()`, `+ source()`, `+ ref()`, `+ is_incremental()`) và kiểm tra tính năng biên dịch, phân giải macro trong tab Compiled SQL.

## Execution Steps

- [ ] **Step 1: Inspect Jinja Helpers Toolbar on Definition SQL Tab (`mart_regional_sales`)**
- [ ] **Step 2: Test `+ config()` Snippet Insertion**
- [ ] **Step 3: Test `+ source('raw', ...)` Dropdown Snippet Insertion**
- [ ] **Step 4: Test `+ ref(...)` Dropdown Snippet Insertion**
- [ ] **Step 5: Test `+ is_incremental()` Snippet Insertion**
- [ ] **Step 6: Inspect Compiled SQL for `mart_regional_sales` (resolving `{{ ref('fact_unified_sales') }}` to physical table)**
- [ ] **Step 7: Inspect Compiled SQL for `stg_mysql_sales` (resolving `{{ source('raw', 'mysql_sales_orders') }}` to physical table)**
- [ ] **Step 8: Verify Lineage Graph Manifest Sync and Generate Visual Walkthrough Report**
