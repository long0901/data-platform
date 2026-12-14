# Design Document: Metabase Retail Analytics Collection Organization

**Status:** Approved by User (Option 1 selected)  
**Date:** 2026-09-04  
**Author:** Antigravity  

---

## 1. Context & Goal

Metabase renders collections with visual hierarchy (separate top sections for **Dashboards** and **Models**) only when items satisfy specific conditions:
- **Dashboards section:** At least one dashboard has `collection_position IS NOT NULL` (pinned).
- **Models section:** At least one card has `type = 'model'` and `collection_position IS NOT NULL` (pinned).
- **Questions table:** All unpinned items (`collection_position IS NULL`) fall into the general table at the bottom.

In the user's initial setup, Collection 5 (`Retail Analytics`) contained 18 saved question cards and 1 dashboard, none of which were pinned or typed as models. Consequently, Metabase displayed a flat table list without section headers.

The goal is to automate the layout structure of Collection `Retail Analytics` via IaC script (`setup_metabase_retail_dashboard.py`) so that it displays:
1. **Pinned Dashboard**: `Retail Analytics — Unified Executive Studio` (3 tabs).
2. **Pinned Models**: 4 Curated Data Mart Models for Self-Service BI.
3. **Table View**: 18 Question cards categorized by reporting needs.

---

## 2. Architecture & Components

### 2.1 Collection Hierarchy (3 Tiers)

```
Collection 5: "Retail Analytics"
├── ⊞ Dashboards (Pinned)
│   └── [Pos 1] "Retail Analytics — Unified Executive Studio" (ID: 36)
│       ├── Tab 1: Overview
│       ├── Tab 2: Sales & Regional Performance
│       └── Tab 3: Product Profitability & Customer Retention
│
├── ⬡ Models (Pinned, type = 'model')
│   ├── [Pos 1] "Executive Daily KPIs (Mart)"
│   │   └── Source: mart.mart_executive_daily_kpis
│   ├── [Pos 2] "Regional & Entity Sales (Mart)"
│   │   └── Source: mart.mart_regional_sales
│   ├── [Pos 3] "Product Profitability & Margins (Mart)"
│   │   └── Source: mart.mart_product_performance
│   └── [Pos 4] "Customer Retention & Segments (Mart)"
│       └── Source: mart.mart_customer_retention
│
└── 📋 Saved Questions (Table List, collection_position = NULL)
    └── 18 Question Cards (Overview, Sales, Margin, Retention charts)
```

### 2.2 Curated Models Specification

| Model Name | SQL Definition | Description | Position |
| :--- | :--- | :--- | :---: |
| **Executive Daily KPIs (Mart)** | `SELECT * FROM mart.mart_executive_daily_kpis` | Chỉ số điều hành kinh doanh cấp cao (GMV, doanh thu thuần, đơn hủy/hoàn, AOV theo ngày) | 1 |
| **Regional & Entity Sales (Mart)** | `SELECT * FROM mart.mart_regional_sales` | Dữ liệu bán hàng phân tích đa chiều theo vùng miền, pháp nhân và ngành hàng | 2 |
| **Product Profitability & Margins (Mart)** | `SELECT * FROM mart.mart_product_performance` | Phân tích lợi nhuận gộp, tỷ suất biên lợi nhuận (%) và đánh giá chất lượng sản phẩm | 3 |
| **Customer Retention & Segments (Mart)** | `SELECT * FROM mart.mart_customer_retention` | Phân khúc khách hàng mới vs quay lại, giá trị vòng đời khách hàng (LTV) | 4 |

---

## 3. Implementation Details

### 3.1 Provisioning Mechanism (`setup_metabase_retail_dashboard.py`)

1. **Dashboard Pinning**:
   - Send `PUT /api/dashboard/:id` with `{"collection_position": 1}`.
   - Sync `report_dashboard.collection_position = 1` in Metabase app database.

2. **Model Creation & Pinning**:
   - Query existing cards in Collection 5.
   - For each of the 4 models:
     - If card does not exist: Call `POST /api/card` with:
       - `name`: Model Name
       - `type`: `'model'`
       - `display`: `'table'`
       - `collection_id`: `5`
       - `dataset_query`: native SQL query to PostgreSQL database `dwh` (schema `mart`)
     - If card exists: Update `type = 'model'`, `description`, `dataset_query` via REST API or safe DB update.
     - Call `PUT /api/card/:id` with `{"collection_position": pos}`.
3. **Clean Up Ad-hoc Models**:
   - Remove or repurpose temporary cards `Orders + Customers` and `Sales + Products`.

### 3.2 Verification

- Run `setup_metabase_retail_dashboard.py` without errors.
- Verify through Metabase REST API:
  - `GET /api/collection/5/items` returns:
    - 1 pinned dashboard
    - 4 pinned models
    - 18 unpinned question cards
- Automated Playwright browser capture: Save screenshot to `docs/e2e-evidence/06_metabase_retail_analytics_collection.png`.
