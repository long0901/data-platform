"""Automated Setup Script for Metabase BI Demo Scenario."""
import json
import os
import sys
import time
import urllib.request
import urllib.error

METABASE_URL = os.getenv("METABASE_URL", "http://metabase:3000")
EMBEDDING_SECRET = os.environ["METABASE_EMBEDDING_SECRET_KEY"]
ADMIN_EMAIL = os.environ["METABASE_ADMIN_EMAIL"]
ADMIN_PASSWORD = os.environ["METABASE_ADMIN_PASSWORD"]


def http_request(path, method="GET", data=None, headers=None):
    url = f"{METABASE_URL}{path}"
    req_headers = {"Content-Type": "application/json", "User-Agent": "DataPlatform-Setup"}
    if headers:
        req_headers.update(headers)
    
    body = json.dumps(data).encode("utf-8") if data is not None else None
    req = urllib.request.Request(url, data=body, headers=req_headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            resp_body = resp.read().decode("utf-8")
            return json.loads(resp_body) if resp_body else {}
    except urllib.error.HTTPError as e:
        err_content = e.read().decode("utf-8")
        print(f"[HTTP {e.code}] {method} {path}: {err_content}", file=sys.stderr)
        raise


def main():
    print("=== Step 1: Checking Metabase Properties & Setup Token ===")
    props = http_request("/api/session/properties")
    setup_token = props.get("setup-token")
    has_user = props.get("has-user-setup")
    print(f"Has User Setup: {has_user}, Setup Token: {setup_token}")

    session_id = None

    if not has_user and setup_token:
        print("=== Step 2: Initializing Metabase Admin User & Database ===")
        setup_payload = {
            "token": setup_token,
            "user": {
                "first_name": "Admin",
                "last_name": "Admin",
                "email": ADMIN_EMAIL,
                "password": ADMIN_PASSWORD,
                "site_name": "Data Platform",
            },
            "database": {
                "engine": "postgres",
                "name": "Data Warehouse",
                "details": {
                    "host": "postgres",
                    "port": 5432,
                    "db": "dwh",
                    "user": "bi_user",
                    "password": "bi123",
                    "ssl": False,
                    "schemas": ["mart"],
                },
            },
            "prefs": {
                "site_name": "Data Platform",
                "allow_tracking": False,
            }
        }
        res = http_request("/api/setup", method="POST", data=setup_payload)
        session_id = res.get("id")
        print(f"Setup completed successfully! Session ID: {session_id}")
    else:
        print("Metabase already set up. Logging in...")
        login_res = http_request("/api/session", method="POST", data={
            "username": ADMIN_EMAIL,
            "password": ADMIN_PASSWORD,
        })
        session_id = login_res.get("id")
        print(f"Logged in successfully! Session ID: {session_id}")

    auth_headers = {"X-Metabase-Session": session_id}

    print("=== Step 3: Configuring Embedding Settings ===")
    http_request("/api/setting/enable-embedding", method="PUT", data={"value": True}, headers=auth_headers)
    http_request("/api/setting/embedding-secret-key", method="PUT", data={"value": EMBEDDING_SECRET}, headers=auth_headers)
    print("Embedding enabled with secret key!")

    print("=== Step 4: Discovering Database & Table IDs ===")
    dbs = http_request("/api/database", headers=auth_headers)
    dbs_list = dbs if isinstance(dbs, list) else dbs.get("data", [])
    
    target_db = None
    for d in dbs_list:
        if d.get("engine") == "postgres" or "Data Warehouse" in d.get("name", ""):
            target_db = d
            break
            
    if not target_db:
        print("Adding PostgreSQL dwh database to Metabase...")
        target_db = http_request("/api/database", method="POST", data={
            "engine": "postgres",
            "name": "Data Warehouse",
            "details": {
                "host": "postgres",
                "port": 5432,
                "db": "dwh",
                "user": "bi_user",
                "password": "bi123",
                "ssl": False,
            },
            "is_full_sync": True,
        }, headers=auth_headers)

    db_id = target_db["id"]
    print(f"Using Database: '{target_db.get('name')}' (ID: {db_id})")

    # Trigger schema sync
    try:
        http_request(f"/api/database/{db_id}/sync_schema", method="POST", headers=auth_headers)
        time.sleep(2)
    except Exception as e:
        print(f"Sync note: {e}")

    print("=== Step 5: Creating Visual Questions (Chart & Table) ===")
    # Create Question 1: Bar Chart of Revenue by Region
    question1_payload = {
        "name": "Tổng Doanh Thu & Sản Lượng Theo Vùng Miền",
        "description": "Biểu đồ tổng hợp doanh thu bán hàng thực tế và sản lượng theo từng vùng miền",
        "dataset_query": {
            "type": "native",
            "native": {
                "query": "SELECT region, category, SUM(total_revenue) AS revenue, SUM(total_items_sold) AS items_sold, SUM(total_orders) AS total_orders FROM mart.mart_regional_sales GROUP BY region, category ORDER BY revenue DESC;"
            },
            "database": db_id,
        },
        "display": "bar",
        "visualization_settings": {
            "graph.dimensions": ["region", "category"],
            "graph.metrics": ["revenue", "items_sold"],
            "graph.x": "region",
            "graph.y": ["revenue"],
        },
    }
    card1 = http_request("/api/card", method="POST", data=question1_payload, headers=auth_headers)
    card1_id = card1.get("id")
    print(f"Created Question 1 (Bar Chart) with ID: {card1_id}")

    # Create Question 2: Detail Table
    question2_payload = {
        "name": "Bảng Chi Tiết Chỉ Số Kinh Doanh",
        "description": "Chi tiết từng danh mục sản phẩm, đơn giá trung bình và tổng đơn hàng",
        "dataset_query": {
            "type": "native",
            "native": {
                "query": "SELECT region AS \"Khu Vực\", category AS \"Danh Mục\", source_system AS \"Hệ Thống Nguồn\", total_orders AS \"Tổng Đơn\", total_items_sold AS \"Số Lượng Bán\", total_revenue AS \"Tổng Doanh Thu (VND)\", avg_unit_price AS \"Đơn Giá TB\" FROM mart.mart_regional_sales ORDER BY total_revenue DESC;"
            },
            "database": db_id,
        },
        "display": "table",
        "visualization_settings": {},
    }
    card2 = http_request("/api/card", method="POST", data=question2_payload, headers=auth_headers)
    card2_id = card2.get("id")
    print(f"Created Question 2 (Table) with ID: {card2_id}")

    print("=== Step 6: Creating Dashboard & Enabling Signed Embedding ===")
    dashboards = http_request("/api/dashboard", headers=auth_headers)
    dash_list = dashboards if isinstance(dashboards, list) else dashboards.get("data", [])
    
    dashboard_id = None
    if dash_list:
        dashboard_id = dash_list[0].get("id")
    else:
        dash_res = http_request("/api/dashboard", method="POST", data={
            "name": "Báo Cáo Tổng Hợp Doanh Thu Khu Vực (Executive Dashboard)",
            "description": "Báo cáo phân tích kinh doanh thời gian thực từ tầng mart của Data Warehouse",
        }, headers=auth_headers)
        dashboard_id = dash_res.get("id")

    print(f"Dashboard ID: {dashboard_id}")

    # Add cards to dashboard
    dash_cards_payload = {
        "cards": [
            {
                "id": -1,
                "card_id": card1_id,
                "row": 0,
                "col": 0,
                "size_x": 12,
                "size_y": 8,
                "visualization_settings": {},
            },
            {
                "id": -2,
                "card_id": card2_id,
                "row": 8,
                "col": 0,
                "size_x": 12,
                "size_y": 8,
                "visualization_settings": {},
            }
        ]
    }
    try:
        http_request(f"/api/dashboard/{dashboard_id}/cards", method="PUT", data=dash_cards_payload, headers=auth_headers)
    except Exception as e:
        print(f"Note on adding cards: {e}")

    # Enable embedding on Dashboard
    http_request(f"/api/dashboard/{dashboard_id}", method="PUT", data={
        "enable_embedding": True,
        "embedding_params": {},
    }, headers=auth_headers)

    print(f"=== DEMO SETUP COMPLETE: Dashboard #{dashboard_id} is LIVE and EMBED-ENABLED! ===")


if __name__ == "__main__":
    main()
