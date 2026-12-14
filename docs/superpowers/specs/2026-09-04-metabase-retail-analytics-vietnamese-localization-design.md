# Design Document: 100% Vietnamese Localization & Cleanup for Metabase Retail Analytics

**Status:** Approved by User  
**Date:** 2026-09-04  
**Author:** Antigravity  

---

## 1. Context & Goal

The user identified language inconsistencies across Collection 5 ("Retail Analytics") and its associated dashboards and cards (e.g., English collection/tab/filter/model names mixed with Vietnamese card titles, and obsolete prototype cards in the table list).

The goal is to:
1. Standardize 100% Vietnamese language for all business-facing assets in Metabase: Collection name/description, Dashboard title/description, Tabs, Global Parameters/Filters, Curated Mart Models, and Question Cards.
2. Completely clean up all obsolete and unused legacy items (old test dashboard #2, English prototype cards 40-50, legacy ad-hoc models).
3. Ensure automated provisioning via `setup_metabase_retail_dashboard.py` and visual verification via Playwright.

---

## 2. Localization & Cleanup Dictionary

### 2.1 Collection Metadata
- **ID:** 5
- **Name:** `Phân Tích Bán Lẻ`
- **Description:** `Trung tâm dữ liệu và báo cáo phân tích kinh doanh bán lẻ đa kênh`

### 2.2 Cleanup Target (Obsolete / Irrelevant Items)
- **Dashboard:** Delete Dashboard #2 (`Executive KPI — Retail Health`).
- **Cards to Delete:** All cards in Collection 5 whose names are in English or not part of the 18 standard cards and 4 canonical models:
  - Card 40: `Executive KPI — GMV / Orders / AOV`
  - Card 41: `Regional Sales Trend`
  - Card 42: `Sales by Region`
  - Card 43: `Product Profitability — Margin & Rating`
  - Card 44: `Customer Retention Segments`
  - Card 47: `Average Product Rating`
  - Card 48: `Best Selling Products`
  - Card 49: `Order Quality — Cancellation & Returns`
  - Card 50: `Customer Value by Segment`
  - Any old cards: `Orders + Customers`, `Sales + Products`

### 2.3 Dashboard #36
- **Name:** `Trung Tâm Điều Hành Bán Lẻ Toàn Diện`
- **Description:** `Báo cáo điều hành bán lẻ đa chiều: Tổng quan doanh thu, Bán hàng theo vùng miền & pháp nhân, Hiệu quả sản phẩm & Phân khúc khách hàng`
- **Tabs (3 Tabs):**
  - Tab 1: `Tổng Quan Điều Hành`
  - Tab 2: `Hiệu Quả Kinh Doanh & Khu Vực`
  - Tab 3: `Lợi Nhuận Sản Phẩm & Khách Hàng`
- **Global Parameters (4 Filters):**
  - `param_date`: `Khoảng Thời Gian`
  - `param_entity`: `Pháp Nhân / Chi Nhánh`
  - `param_category`: `Ngành Hàng`
  - `param_region`: `Khu Vực`

### 2.4 Curated Data Mart Models (4 Models)
- **Model 1 (Pos 1):** `Chỉ Số Điều Hành Hàng Ngày (Mart)`  
  *Mô tả:* `Chỉ số điều hành kinh doanh cấp cao (GMV, doanh thu thuần, đơn hủy/hoàn, AOV theo ngày)`  
  *Source:* `SELECT * FROM mart.mart_executive_daily_kpis`
- **Model 2 (Pos 2):** `Doanh Số Bán Hàng & Pháp Nhân (Mart)`  
  *Mô tả:* `Dữ liệu bán hàng phân tích đa chiều theo vùng miền, pháp nhân và ngành hàng`  
  *Source:* `SELECT * FROM mart.mart_regional_sales`
- **Model 3 (Pos 3):** `Lợi Nhuận & Hiệu Quả Sản Phẩm (Mart)`  
  *Mô tả:* `Phân tích lợi nhuận gộp, tỷ suất biên lợi nhuận (%) và đánh giá chất lượng sản phẩm`  
  *Source:* `SELECT * FROM mart.mart_product_performance`
- **Model 4 (Pos 4):** `Phân Khúc & Giá Trị Khách Hàng (Mart)`  
  *Mô tả:* `Phân khúc khách hàng mới vs quay lại, giá trị vòng đời khách hàng (LTV)`  
  *Source:* `SELECT * FROM mart.mart_customer_retention`

### 2.5 The 18 Standard Dashboard Question Cards
Organized into the Table view below (all in Vietnamese):
1. `Tổng GMV (Gross Merchandise Value)`
2. `Đơn Hàng Hoàn Tất`
3. `Giá Trị Đơn Trung Bình (AOV)`
4. `Tỷ Lệ Hủy & Hoàn Trả (%)`
5. `Xu Hướng Doanh Thu Thuần & Đơn Hàng Theo Ngày`
6. `Tỷ Lệ Hủy/Hoàn Theo Khu Vực`
7. `Cơ Cấu Trạng Thái Đơn Hàng`
8. `Doanh Thu & Sản Lượng Bán Theo Vùng Miền`
9. `Tỷ Trọng Doanh Thu Theo Pháp Nhân / Chi Nhánh`
10. `Top Ngành Hàng Bán Chạy Nhất`
11. `Xu Hướng Doanh Thu Từng Ngành Hàng Theo Ngày`
12. `Bảng Kê Chi Tiết Doanh Số & Đơn Hàng Khu Vực`
13. `Top 10 Sản Phẩm Doanh Thu Cao Nhất`
14. `Tỷ Suất Lợi Nhuận Gộp Theo Ngành Hàng (%)`
15. `Điểm Đánh Giá Sản Phẩm Trung Bình (Rating / 5.0)`
16. `Lợi Nhuận Gộp & Đánh Giá Theo Ngành Hàng`
17. `Phân Khúc Khách Hàng (Mới vs Quay Lại) & Giá Trị Vòng Đời LTV`
18. `Bảng Xếp Hạng Lợi Nhuận & Biên Lợi Nhuận Chi Tiết Sản Phẩm`

---

## 3. Verification & Mandatory Gate

1. Metabase Database validation:
   - Exactly 1 Dashboard in Collection 5 (`Trung Tâm Điều Hành Bán Lẻ Toàn Diện`, pinned).
   - Exactly 4 Models (`type='model'`, pinned).
   - Exactly 18 Question cards in table view (`type='question'`, unpinned).
   - 0 obsolete items.
2. Playwright E2E Screenshots:
   - Collection overview: `06_metabase_retail_analytics_collection.png`
   - Dashboard Tabs 1, 2, 3 updated screenshots.
