# Retail Analytics Metabase Multi-Tab Dashboard Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Xây dựng script tự động hóa (IaC) khởi tạo Dashboard Metabase đa tab hoàn chỉnh (`Retail Analytics — Unified Executive Studio`) từ 4 data marts của `examples/retail_analytics_bundle` theo chuẩn thiết kế của Metabase Example Dashboard.

**Architecture:** Tự động hóa provisioning qua Metabase REST API (v0.63.15.3) kết nối PostgreSQL schema `mart` qua user `bi_user`. Script tạo Collection `Retail Analytics`, 18 Question Cards (đa dạng loại hình: scalar KPI, combo/line, bar, row, gauge, table), ghép vào Dashboard 3 Tabs (`Overview`, `Sales & Regional Performance`, `Product Profitability & Customer Retention`) với 4 Parameters toàn cục, cấu hình signed embedding và xác thực trực quan qua browser automation.

**Tech Stack:** Python 3.12 (urllib, json), Metabase REST API v0.63, PostgreSQL 18 (`mart` schema), Playwright/CDP Browser Automation.

## Global Constraints

- Metabase version: `v0.63.15.3` (container `archetype-dp-metabase-1` cổng `:3020`).
- Database target: PostgreSQL `dwh`, role `bi_user`, schema `mart`.
- Toàn bộ card query trực tiếp trên 4 marts: `mart_executive_daily_kpis`, `mart_regional_sales`, `mart_product_performance`, `mart_customer_retention`.
- Tuân thủ quy tắc commit local sau mỗi task (KHÔNG push).
- Tuân thủ quy tắc bắt buộc kiểm thử Web UI & chụp ảnh màn hình bằng chứng trực quan (`docs/e2e-evidence/`).

---

### Task 1: Preflight Check & API Client Foundation

**Files:**
- Create: `backend/platform/scripts/setup_metabase_retail_dashboard.py`
- Test: `backend/platform/scripts/test_metabase_api_connectivity.py`

**Interfaces:**
- Consumes: Environment variables `METABASE_ADMIN_EMAIL`, `METABASE_ADMIN_PASSWORD`, `METABASE_URL` (default `http://127.0.0.1:3020`).
- Produces: `MetabaseClient` class hỗ trợ `http_request`, `login`, `get_or_create_database`, `get_or_create_collection`.

- [ ] **Step 1: Viết test kiểm tra kết nối Metabase API và tài khoản Admin**

Tạo file `backend/platform/scripts/test_metabase_api_connectivity.py`:
```python
import os
import urllib.request
import json
import pytest

METABASE_URL = os.getenv("METABASE_URL", "http://127.0.0.1:3020")
ADMIN_EMAIL = os.getenv("METABASE_ADMIN_EMAIL", "admin@example.com")
ADMIN_PASSWORD = os.getenv("METABASE_ADMIN_PASSWORD", "admin!Archetype2026")

def test_metabase_health():
    req = urllib.request.Request(f"{METABASE_URL}/api/health")
    with urllib.request.urlopen(req, timeout=5) as resp:
        assert resp.status == 200
        data = json.loads(resp.read().decode())
        assert data.get("status") == "ok"

def test_metabase_admin_login():
    payload = json.dumps({"username": ADMIN_EMAIL, "password": ADMIN_PASSWORD}).encode()
    req = urllib.request.Request(
        f"{METABASE_URL}/api/session",
        data=payload,
        headers={"Content-Type": "application/json"},
        method="POST"
    )
    with urllib.request.urlopen(req, timeout=5) as resp:
        assert resp.status == 200
        data = json.loads(resp.read().decode())
        assert "id" in data
```

- [ ] **Step 2: Chạy test để xác nhận môi trường sẵn sàng**

Run: `python3 -m pytest backend/platform/scripts/test_metabase_api_connectivity.py -v`
Expected: 2 passed.

- [ ] **Step 3: Xây dựng core class `MetabaseProvisioner` trong script chính**

Viết phần nền tảng trong `backend/platform/scripts/setup_metabase_retail_dashboard.py`:
```python
import os
import sys
import json
import time
import urllib.request
import urllib.error

METABASE_URL = os.getenv("METABASE_URL", "http://127.0.0.1:3020")
ADMIN_EMAIL = os.getenv("METABASE_ADMIN_EMAIL", "admin@example.com")
ADMIN_PASSWORD = os.getenv("METABASE_ADMIN_PASSWORD", "admin!Archetype2026")
EMBEDDING_SECRET = os.environ["METABASE_EMBEDDING_SECRET_KEY"]

class MetabaseProvisioner:
    def __init__(self, base_url=METABASE_URL):
        self.base_url = base_url.rstrip("/")
        self.session_id = None
        self.db_id = None
        self.collection_id = None

    def request(self, path, method="GET", data=None):
        url = f"{self.base_url}{path}"
        headers = {"Content-Type": "application/json", "User-Agent": "Archetype-Provisioner"}
        if self.session_id:
            headers["X-Metabase-Session"] = self.session_id
        body = json.dumps(data).encode("utf-8") if data is not None else None
        req = urllib.request.Request(url, data=body, headers=headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=30) as resp:
                res_bytes = resp.read()
                return json.loads(res_bytes.decode("utf-8")) if res_bytes else {}
        except urllib.error.HTTPError as e:
            err_body = e.read().decode("utf-8")
            print(f"[HTTP {e.code}] {method} {path}: {err_body}", file=sys.stderr)
            raise

    def login(self):
        res = self.request("/api/session", method="POST", data={"username": ADMIN_EMAIL, "password": ADMIN_PASSWORD})
        self.session_id = res["id"]
        return self.session_id

    def ensure_database(self):
        dbs = self.request("/api/database")
        db_list = dbs if isinstance(dbs, list) else dbs.get("data", [])
        for d in db_list:
            if d.get("engine") == "postgres" and "Archetype" in d.get("name", ""):
                self.db_id = d["id"]
                return self.db_id
        payload = {
            "engine": "postgres",
            "name": "Archetype Data Warehouse",
            "details": {
                "host": "postgres",
                "port": 5432,
                "db": "dwh",
                "user": "bi_user",
                "password": "bi123",
                "ssl": False,
                "schemas": ["mart"],
            },
            "is_full_sync": True,
        }
        res = self.request("/api/database", method="POST", data=payload)
        self.db_id = res["id"]
        return self.db_id

    def ensure_collection(self, name="Retail Analytics"):
        colls = self.request("/api/collection")
        coll_list = colls if isinstance(colls, list) else colls.get("data", [])
        for c in coll_list:
            if c.get("name") == name:
                self.collection_id = c["id"]
                return self.collection_id
        res = self.request("/api/collection", method="POST", data={
            "name": name,
            "description": "Enterprise multi-tab retail analytics showcase",
            "color": "#509EE3",
        })
        self.collection_id = res["id"]
        return self.collection_id
```

- [ ] **Step 4: Chạy thử script để kiểm tra kết nối DB và tạo Collection**

Run: `python3 -c "from backend.platform.scripts.setup_metabase_retail_dashboard import MetabaseProvisioner; p = MetabaseProvisioner(); p.login(); print('DB:', p.ensure_database()); print('Collection:', p.ensure_collection())"`
Expected: In ra DB ID và Collection ID mà không gặp lỗi.

- [ ] **Step 5: Commit local**

Run:
```bash
git add backend/platform/scripts/setup_metabase_retail_dashboard.py backend/platform/scripts/test_metabase_api_connectivity.py
git commit -m "feat(bi): initialize metabase provisioner foundation and connectivity test"
```

---

### Task 2: Question Cards Definition & Batch Creation Engine

**Files:**
- Modify: `backend/platform/scripts/setup_metabase_retail_dashboard.py`

**Interfaces:**
- Consumes: `self.db_id`, `self.collection_id`.
- Produces: Dictionary `created_cards` lưu card ID theo key thẻ cho cả 3 tabs (18 cards).

- [ ] **Step 1: Khai báo đầy đủ 18 cấu hình Cards (Tab 1, Tab 2, Tab 3)**

Mỗi card được định nghĩa với:
- `name`: Tên thẻ hiển thị.
- `display`: `scalar`, `line`, `bar`, `row`, `gauge`, `table`, `pie`.
- `query`: Native SQL chuẩn xác đã đối chiếu schema `mart`.
- `tab_id`: Định danh tab (1: Overview, 2: Sales & Regions, 3: Products & Customers).
- `grid`: `{size_x, size_y, col, row}`.
- `viz_settings`: Cấu hình đồ họa (trục X, trục Y, format tiền tệ, thang điểm gauge).

Thêm phương thức `get_card_definitions(self)` vào `setup_metabase_retail_dashboard.py`:
- **Tab 1 Cards (Overview)**:
  1. `kpi_gmv`: `SELECT coalesce(sum(gmv), 0) AS gmv FROM mart.mart_executive_daily_kpis` (scalar, format Currency VND).
  2. `kpi_completed_orders`: `SELECT coalesce(sum(completed_orders), 0) AS orders FROM mart.mart_executive_daily_kpis` (scalar).
  3. `kpi_aov`: `SELECT coalesce(round(avg(aov), 0), 0) AS aov FROM mart.mart_executive_daily_kpis` (scalar, format Currency VND).
  4. `kpi_return_rate`: `SELECT coalesce(round(avg(cancellation_return_rate), 2), 0) AS return_rate FROM mart.mart_executive_daily_kpis` (scalar, suffix '%').
  5. `trend_revenue_orders`: `SELECT order_date, sum(net_revenue) AS revenue, sum(completed_orders) AS orders FROM mart.mart_executive_daily_kpis GROUP BY 1 ORDER BY 1` (combo / line).
  6. `return_rate_by_region`: `SELECT region, round(avg(cancellation_return_rate), 2) AS return_rate FROM mart.mart_executive_daily_kpis GROUP BY 1 ORDER BY return_rate DESC` (bar).
  7. `order_status_breakdown`: `SELECT 'Hoàn tất' AS status, sum(completed_orders) AS count FROM mart.mart_executive_daily_kpis UNION ALL SELECT 'Hủy bỏ', sum(cancelled_orders) FROM mart.mart_executive_daily_kpis UNION ALL SELECT 'Trả hàng', sum(returned_orders) FROM mart.mart_executive_daily_kpis` (pie).

- **Tab 2 Cards (Sales & Regional Performance)**:
  8. `sales_by_region`: `SELECT region, sum(gross_revenue) AS revenue, sum(units_sold) AS units FROM mart.mart_regional_sales GROUP BY 1 ORDER BY revenue DESC` (bar).
  9. `sales_by_entity`: `SELECT entity_code, sum(gross_revenue) AS revenue FROM mart.mart_regional_sales GROUP BY 1 ORDER BY revenue DESC` (pie).
  10. `top_categories`: `SELECT category_name, sum(gross_revenue) AS revenue FROM mart.mart_regional_sales GROUP BY 1 ORDER BY revenue DESC` (row).
  11. `category_revenue_trend`: `SELECT order_date, category_name, sum(gross_revenue) AS revenue FROM mart.mart_regional_sales GROUP BY 1, 2 ORDER BY 1` (line).
  12. `regional_sales_table`: `SELECT region AS "Khu Vực", entity_code AS "Pháp Nhân", category_name AS "Ngành Hàng", sum(units_sold) AS "Số Lượng Bán", sum(completed_orders) AS "Đơn Hoàn Tất", sum(gross_revenue) AS "Doanh Thu (VND)" FROM mart.mart_regional_sales GROUP BY 1, 2, 3 ORDER BY 6 DESC` (table).

- **Tab 3 Cards (Product Profitability & Customer Retention)**:
  13. `top_10_products`: `SELECT product_name, sum(gross_revenue) AS revenue FROM mart.mart_product_performance GROUP BY 1 ORDER BY revenue DESC LIMIT 10` (row).
  14. `category_margin_pct`: `SELECT category_name, round(avg(margin_pct), 1) AS avg_margin_pct FROM mart.mart_product_performance GROUP BY 1 ORDER BY avg_margin_pct DESC` (bar).
  15. `avg_product_rating`: `SELECT round(avg(average_rating), 2) AS avg_rating FROM mart.mart_product_performance WHERE average_rating > 0` (gauge, min=0, max=5.0).
  16. `margin_vs_rating`: `SELECT category_name, sum(gross_margin) AS total_margin, round(avg(average_rating), 2) AS avg_rating FROM mart.mart_product_performance GROUP BY 1 ORDER BY total_margin DESC` (bar).
  17. `customer_segments_ltv`: `SELECT customer_segment, customer_tier, count(*) AS customers, round(avg(lifetime_value), 0) AS avg_ltv FROM mart.mart_customer_retention GROUP BY 1, 2 ORDER BY 1, 3 DESC` (bar).
  18. `product_profitability_table`: `SELECT sku, product_name, category_name, units_sold, gross_revenue, gross_margin, margin_pct, average_rating FROM mart.mart_product_performance ORDER BY gross_margin DESC LIMIT 25` (table).

- [ ] **Step 2: Viết hàm tạo Question Card thông qua Metabase API**

Bổ sung phương thức `create_or_update_card(self, key, card_def)` vào provisioner:
```python
    def create_or_update_card(self, key, card_def):
        payload = {
            "name": card_def["name"],
            "dataset_query": {
                "type": "native",
                "native": {"query": card_def["query"]},
                "database": self.db_id,
            },
            "display": card_def["display"],
            "visualization_settings": card_def.get("viz_settings", {}),
            "collection_id": self.collection_id,
        }
        res = self.request("/api/card", method="POST", data=payload)
        return res["id"]
```

- [ ] **Step 3: Chạy thử tạo 1 card mẫu và kiểm tra phản hồi API**

Run: `python3 -c "from backend.platform.scripts.setup_metabase_retail_dashboard import MetabaseProvisioner; p = MetabaseProvisioner(); p.login(); p.ensure_database(); p.ensure_collection(); cards = p.get_card_definitions(); print('Created card:', p.create_or_update_card('kpi_gmv', cards['kpi_gmv']))"`
Expected: Trả về card ID hợp lệ (số nguyên).

- [ ] **Step 4: Commit local**

Run:
```bash
git add backend/platform/scripts/setup_metabase_retail_dashboard.py
git commit -m "feat(bi): implement question cards definitions and api creation logic"
```

---

### Task 3: Multi-Tab Dashboard Assembly & Layout Grid Wiring

**Files:**
- Modify: `backend/platform/scripts/setup_metabase_retail_dashboard.py`

**Interfaces:**
- Consumes: Card IDs tạo từ Task 2.
- Produces: Dashboard ID của `Retail Analytics — Unified Executive Studio` với 3 tabs và bố cục tọa độ lưới chuẩn xác.

- [ ] **Step 1: Xây dựng hàm tạo Dashboard với 3 Tabs**

Trong `setup_metabase_retail_dashboard.py`:
```python
    def create_unified_dashboard(self):
        dash_name = "Retail Analytics — Unified Executive Studio"
        dash_desc = "Báo cáo phân tích kinh doanh bán lẻ đa chiều: Điều hành, Doanh thu vùng miền, Hiệu quả sản phẩm và Khách hàng"
        
        # 1. Tạo hoặc lấy Dashboard
        dash_res = self.request("/api/dashboard", method="POST", data={
            "name": dash_name,
            "description": dash_desc,
            "collection_id": self.collection_id,
        })
        dash_id = dash_res["id"]

        # 2. Cấu hình 3 Tabs trong Metabase v0.63
        tabs_payload = [
            {"id": 1, "name": "Overview"},
            {"id": 2, "name": "Sales & Regional Performance"},
            {"id": 3, "name": "Product Profitability & Customer Retention"},
        ]
        self.request(f"/api/dashboard/{dash_id}", method="PUT", data={"tabs": tabs_payload})
        return dash_id
```

- [ ] **Step 2: Ghép các Dashcards vào đúng Tab và Tọa độ Lưới (Grid Placement)**

```python
    def place_dashcards(self, dash_id, card_ids_map, card_defs):
        dashcards = []
        temp_id = -1
        for key, card_def in card_defs.items():
            c_id = card_ids_map[key]
            grid = card_def["grid"]
            dashcards.append({
                "id": temp_id,
                "card_id": c_id,
                "dashboard_tab_id": card_def["tab_id"],
                "row": grid["row"],
                "col": grid["col"],
                "size_x": grid["size_x"],
                "size_y": grid["size_y"],
                "visualization_settings": card_def.get("viz_settings", {}),
            })
            temp_id -= 1

        self.request(f"/api/dashboard/{dash_id}/cards", method="PUT", data={"cards": dashcards})
```

- [ ] **Step 3: Bật cấu hình Embedding**

```python
    def enable_embedding(self, dash_id):
        self.request(f"/api/dashboard/{dash_id}", method="PUT", data={
            "enable_embedding": True,
            "embedding_params": {},
        })
```

- [ ] **Step 4: Chạy test tích hợp tạo dashboard và đặt thẻ**

Run: `python3 -c "from backend.platform.scripts.setup_metabase_retail_dashboard import MetabaseProvisioner; p = MetabaseProvisioner(); p.login(); p.ensure_database(); p.ensure_collection(); d_id = p.create_unified_dashboard(); print('Dashboard ID:', d_id)"`
Expected: Tạo thành công dashboard và trả về Dashboard ID.

- [ ] **Step 5: Commit local**

Run:
```bash
git add backend/platform/scripts/setup_metabase_retail_dashboard.py
git commit -m "feat(bi): implement multi-tab dashboard creation and grid placement"
```

---

### Task 4: Interactive Parameters & Filter Mappings Integration

**Files:**
- Modify: `backend/platform/scripts/setup_metabase_retail_dashboard.py`

**Interfaces:**
- Consumes: Dashboard ID và Card IDs.
- Produces: 4 Parameters gắn trên đỉnh Dashboard và Parameter Mappings trên từng card.

- [ ] **Step 1: Khai báo 4 Parameters toàn cục trên Dashboard**

Trong `setup_metabase_retail_dashboard.py`:
```python
    def configure_parameters(self, dash_id):
        parameters = [
            {
                "id": "param_date",
                "name": "Date Range",
                "slug": "date_range",
                "type": "date/all-options",
                "sectionId": "date",
            },
            {
                "id": "param_entity",
                "name": "Legal Entity",
                "slug": "legal_entity",
                "type": "string/=",
                "sectionId": "string",
            },
            {
                "id": "param_category",
                "name": "Product Category",
                "slug": "product_category",
                "type": "string/=",
                "sectionId": "string",
            },
            {
                "id": "param_region",
                "name": "Region",
                "slug": "region",
                "type": "string/=",
                "sectionId": "string",
            },
        ]
        self.request(f"/api/dashboard/{dash_id}", method="PUT", data={"parameters": parameters})
```

- [ ] **Step 2: Cập nhật hàm `place_dashcards` để gắn `parameter_mappings` cho các thẻ tương thích**

Ánh xạ `param_entity` tới `entity_code`, `param_region` tới `region`, `param_category` tới `category_name`, và `param_date` tới `order_date`.

- [ ] **Step 3: Chạy test kiểm tra Dashboard Parameters qua API**

Run: `python3 -c "from backend.platform.scripts.setup_metabase_retail_dashboard import MetabaseProvisioner; p = MetabaseProvisioner(); p.login(); p.ensure_database(); p.ensure_collection(); d_id = p.create_unified_dashboard(); p.configure_parameters(d_id); d = p.request(f'/api/dashboard/{d_id}'); print('Params count:', len(d.get('parameters', [])))"`
Expected: `Params count: 4`.

- [ ] **Step 4: Commit local**

Run:
```bash
git add backend/platform/scripts/setup_metabase_retail_dashboard.py
git commit -m "feat(bi): configure global dashboard parameters and filter mappings"
```

---

### Task 5: End-to-End Execution, Portal Alignment & Visual Evidence

**Files:**
- Modify: `backend/platform/scripts/setup_metabase_retail_dashboard.py` (hoàn thiện hàm `main()`)
- Create: `backend/platform/scripts/verify_metabase_dashboard_e2e.py`
- Test & Capture: `docs/e2e-evidence/03_metabase_retail_dashboard_overview.png`, `docs/e2e-evidence/04_metabase_retail_dashboard_sales.png`, `docs/e2e-evidence/05_metabase_retail_dashboard_products.png`

**Interfaces:**
- Consumes: Script provisioning hoàn chỉnh.
- Produces: Bằng chứng trực quan 3 screenshots lưu trong `docs/e2e-evidence/`.

- [ ] **Step 1: Hoàn thiện hàm `main()` thực thi toàn trình trong 1 lệnh duy nhất**

Cập nhật `if __name__ == '__main__': main()` trong `setup_metabase_retail_dashboard.py`:
In rõ ràng từng bước, tạo đầy đủ 18 Cards, 3 Tabs, 4 Parameters và in ra đường dẫn trực tiếp tới Dashboard (ví dụ: `http://localhost:3020/dashboard/3`).

- [ ] **Step 2: Thực thi script provisioning**

Run: `python3 backend/platform/scripts/setup_metabase_retail_dashboard.py`
Expected: Exit code 0, in ra `Dashboard created successfully with ID: <id>`.

- [ ] **Step 3: Viết script Playwright tự động mở Metabase Studio và chụp ảnh 3 Tabs**

Tạo `backend/platform/scripts/verify_metabase_dashboard_e2e.py`:
```python
import sys
import time
from playwright.sync_api import sync_playwright

def verify_dashboard(dashboard_url):
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        page = browser.new_page(viewport={"width": 1920, "height": 1080})
        
        # 1. Đăng nhập Metabase nếu cần
        page.goto("http://127.0.0.1:3020/auth/login")
        page.wait_for_timeout(2000)
        if page.locator("input[name='username']").is_visible():
            page.fill("input[name='username']", "admin@example.com")
            page.fill("input[name='password']", "admin!Archetype2026")
            page.click("button[type='submit']")
            page.wait_for_timeout(3000)

        # 2. Truy cập Dashboard
        page.goto(dashboard_url)
        page.wait_for_timeout(4000)

        # 3. Chụp Tab 1: Overview
        page.screenshot(path="docs/e2e-evidence/03_metabase_retail_dashboard_overview.png", full_page=True)

        # 4. Click Tab 2: Sales & Regional Performance và chụp
        tab2 = page.locator("text='Sales & Regional Performance'").first
        if tab2.is_visible():
            tab2.click()
            page.wait_for_timeout(2500)
            page.screenshot(path="docs/e2e-evidence/04_metabase_retail_dashboard_sales.png", full_page=True)

        # 5. Click Tab 3: Product Profitability & Customer Retention và chụp
        tab3 = page.locator("text='Product Profitability & Customer Retention'").first
        if tab3.is_visible():
            tab3.click()
            page.wait_for_timeout(2500)
            page.screenshot(path="docs/e2e-evidence/05_metabase_retail_dashboard_products.png", full_page=True)

        browser.close()

if __name__ == "__main__":
    url = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:3020/dashboard/3"
    verify_dashboard(url)
```

- [ ] **Step 4: Chạy verification script và xác nhận 3 file screenshot đã được tạo**

Run: `python3 backend/platform/scripts/verify_metabase_dashboard_e2e.py http://127.0.0.1:3020/dashboard/<id>`
Expected: Sinh ra 3 file hình ảnh hợp lệ trong `docs/e2e-evidence/`.

- [ ] **Step 5: Commit local toàn bộ code và bằng chứng trực quan**

Run:
```bash
git add backend/platform/scripts/setup_metabase_retail_dashboard.py backend/platform/scripts/verify_metabase_dashboard_e2e.py docs/e2e-evidence/
git commit -m "feat(bi): complete automated retail analytics metabase multi-tab dashboard with visual proof"
```
