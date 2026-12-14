"""Automated Provisioning Script for Metabase Multi-Tab Retail Analytics Dashboard.

Creates or updates a production-grade multi-tab executive dashboard in Metabase
using data marts from examples/retail_analytics_bundle:
1. mart.mart_executive_daily_kpis
2. mart.mart_regional_sales
3. mart.mart_product_performance
4. mart.mart_customer_retention
5. mart.mart_sales_target_attainment
"""

import os
import sys
import json
import time
import urllib.request
import urllib.error
import re

METABASE_URL = os.getenv("METABASE_URL", "http://127.0.0.1:3020")
ADMIN_EMAIL = os.getenv("METABASE_ADMIN_EMAIL", "admin@example.com")
ADMIN_PASSWORD = os.getenv("METABASE_ADMIN_PASSWORD")
EMBEDDING_SECRET = os.getenv("METABASE_EMBEDDING_SECRET_KEY")

if not ADMIN_PASSWORD:
    raise RuntimeError("METABASE_ADMIN_PASSWORD is required in environment")
if not EMBEDDING_SECRET:
    raise RuntimeError("METABASE_EMBEDDING_SECRET_KEY is required in environment")



class MetabaseProvisioner:
    def __init__(self, base_url=METABASE_URL):
        self.base_url = base_url.rstrip("/")
        self.session_id = None
        self.db_id = None
        self.collection_id = None
        self._field_ids = None
        self._card_template_tags = {}

    def mart_field_id(self, table_name, field_name):
        if self._field_ids is None:
            metadata = self.request(f"/api/database/{self.db_id}/metadata")
            self._field_ids = {
                (t["name"], f["name"]): f["id"]
                for t in metadata.get("tables", []) if t.get("schema") == "mart"
                for f in t.get("fields", [])
            }
        return self._field_ids.get((table_name, field_name))

    def add_dashboard_filters(self, query, table_name):
        """Add optional Metabase field filters only where the mart exposes the field."""
        if " UNION " in query.upper():
            return query, {}, []
        candidates = {
            "param_date": "order_date",
            "param_entity": "entity_code",
            "param_category": "category_name",
            "param_region": "region",
            "param_channel": "sales_channel",
        }
        fields = {p: f for p, f in candidates.items() if self.mart_field_id(table_name, f)}
        tags = {}
        clauses = []
        for parameter_id, field_name in fields.items():
            tag = parameter_id.removeprefix("param_")
            clauses.append(f"[[AND {{{{{tag}}}}}]]")
            field_id = self.mart_field_id(table_name, field_name)
            tags[tag] = {
                "id": tag, "name": tag, "display-name": field_name,
                "type": "dimension", "dimension": ["field", field_id, {}],
                "widget-type": "date/all-options" if field_name == "order_date" else "string/=",
            }
        if not clauses:
            return query, tags, []
        filter_sql = " ".join(clauses)
        if " WHERE " in query.upper():
            query = re.sub(r"\sWHERE\s", " WHERE 1=1 ", query, count=1, flags=re.I) + " "
            # Put filters before the existing predicate is safer for all native SQL forms.
            query = query.replace(" WHERE 1=1 ", f" WHERE 1=1 {filter_sql} AND ", 1)
        elif " GROUP BY " in query.upper():
            query = re.sub(r"\sGROUP BY\s", f" WHERE 1=1 {filter_sql} GROUP BY ", query, count=1, flags=re.I)
        elif " ORDER BY " in query.upper():
            query = re.sub(r"\sORDER BY\s", f" WHERE 1=1 {filter_sql} ORDER BY ", query, count=1, flags=re.I)
        else:
            # Scalar KPI cards have no GROUP/ORDER clause; place the optional
            # field-filter immediately after the mart relation.
            query = re.sub(
                rf"(\bFROM\s+mart\.{re.escape(table_name)}\b)",
                rf"\1 WHERE 1=1 {filter_sql}",
                query,
                count=1,
                flags=re.I,
            )
        return query, tags, list(fields)

    def request(self, path, method="GET", data=None):
        url = f"{self.base_url}{path}"
        headers = {
            "Content-Type": "application/json",
            "User-Agent": "DataPlatform-Provisioner"
        }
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
        res = self.request(
            "/api/session",
            method="POST",
            data={"username": ADMIN_EMAIL, "password": ADMIN_PASSWORD}
        )
        self.session_id = res["id"]
        print(f"Logged into Metabase successfully! Session: {self.session_id[:8]}...")
        return self.session_id

    def ensure_database(self):
        dbs = self.request("/api/database")
        db_list = dbs if isinstance(dbs, list) else dbs.get("data", [])
        for d in db_list:
            if d.get("engine") == "postgres" and ("Data Warehouse" in d.get("name", "") or d.get("details", {}).get("db") == "dwh"):
                self.db_id = d["id"]
                print(f"Found existing PostgreSQL database '{d.get('name')}' (ID: {self.db_id})")
                # Refresh Metabase's cached field values after dbt normalizes
                # dimensions (notably region) to the production canonical form.
                try:
                    self.request(f"/api/database/{self.db_id}/rescan_values", method="POST", data={})
                except Exception as exc:
                    print(f"Value rescan skipped: {exc}")
                return self.db_id

        print("Connecting PostgreSQL dwh database to Metabase...")
        payload = {
            "engine": "postgres",
            "name": "Data Warehouse",
            "details": {
                "host": "postgres",
                "port": 5432,
                "db": "dwh",
                "user": "postgres",
                "password": "admin",
                "ssl": False,
                "schemas": ["mart"],
            },
            "is_full_sync": True,
        }
        res = self.request("/api/database", method="POST", data=payload)
        self.db_id = res["id"]
        print(f"Connected database successfully! ID: {self.db_id}")
        return self.db_id

    def ensure_collection(self, name="Phân Tích Bán Lẻ"):
        colls = self.request("/api/collection")
        coll_list = colls if isinstance(colls, list) else colls.get("data", [])
        for c in coll_list:
            if c.get("name") in [name, "Retail Analytics"] or c.get("id") == 5:
                self.collection_id = c["id"]
                print(f"Found existing collection '{c.get('name')}' (ID: {self.collection_id})")
                self.request(f"/api/collection/{self.collection_id}", method="PUT", data={
                    "name": name,
                    "description": "Trung tâm dữ liệu và báo cáo phân tích kinh doanh bán lẻ đa kênh",
                    "color": "#509EE3",
                })
                print(f"Updated collection to '{name}' (ID: {self.collection_id})")
                return self.collection_id

        print(f"Creating collection '{name}'...")
        res = self.request("/api/collection", method="POST", data={
            "name": name,
            "description": "Trung tâm dữ liệu và báo cáo phân tích kinh doanh bán lẻ đa kênh",
            "color": "#509EE3",
        })
        self.collection_id = res["id"]
        print(f"Created collection '{name}' (ID: {self.collection_id})")
        return self.collection_id

    def get_bundle_paths(self):
        root = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
        mb_dir = os.path.join(root, "examples", "retail_analytics_bundle", "metabase")
        if os.path.isdir(os.path.join(mb_dir, "models")):
            return mb_dir
        return os.path.join(mb_dir, "retail_analytics")

    def get_curated_models(self):
        """Reads curated model definitions dynamically from metabase/retail_analytics/models/."""
        import yaml
        base_dir = self.get_bundle_paths()
        models_dir = os.path.join(base_dir, "models")
        models = []
        if os.path.isdir(models_dir):
            for fname in sorted(os.listdir(models_dir)):
                if fname.endswith(".yaml"):
                    with open(os.path.join(models_dir, fname), "r", encoding="utf-8") as mf:
                        m_doc = yaml.safe_load(mf)
                    name = m_doc.get("metadata", {}).get("title") or m_doc.get("metadata", {}).get("name")
                    ref = m_doc.get("spec", {}).get("ref", fname.replace(".yaml", ""))
                    desc = m_doc.get("metadata", {}).get("description") or ""
                    pos = m_doc.get("spec", {}).get("position", 1)
                    query = f"select * from mart.{ref}"
                    models.append((name, query, desc, pos))
        return models

    def get_card_definitions(self):
        """Reads card definitions dynamically from metabase/retail_analytics/ questions & dashboard."""
        import yaml
        base_dir = self.get_bundle_paths()
        dash_file = os.path.join(base_dir, "dashboards", "retail_executive_studio.yaml")
        with open(dash_file, "r", encoding="utf-8") as f:
            dash_doc = yaml.safe_load(f)

        card_defs = {}
        for tab in dash_doc.get("spec", {}).get("tabs", []):
            tab_pos = tab.get("position", 1)
            for card in tab.get("cards", []):
                q_ref = card.get("question_ref")
                q_file = os.path.join(base_dir, "questions", f"{q_ref}.yaml")
                if not os.path.isfile(q_file):
                    continue
                with open(q_file, "r", encoding="utf-8") as qf:
                    q_doc = yaml.safe_load(qf)

                raw_query = q_doc.get("spec", {}).get("query", "")
                resolved_query = re.sub(r"\{\{\s*ref\(['\"]([a-zA-Z0-9_]+)['\"]\)\s*\}\}", r"mart.\g<1>", raw_query)

                card_defs[q_ref] = {
                    "name": q_doc.get("metadata", {}).get("title") or q_doc.get("metadata", {}).get("name"),
                    "display": q_doc.get("spec", {}).get("display", "table"),
                    "tab_id": tab_pos,
                    "grid": card.get("grid", {}),
                    "query": resolved_query,
                    "viz_settings": q_doc.get("spec", {}).get("viz_settings", {}),
                }
        return card_defs

    def create_or_update_card(self, key, card_def):
        cards = self.request("/api/card")
        cards_list = cards if isinstance(cards, list) else cards.get("data", [])
        existing_card = None
        for c in cards_list:
            if c.get("name") == card_def["name"] and c.get("collection_id") == self.collection_id:
                existing_card = c
                break

        table_match = re.search(r"\bFROM\s+mart\.([a-z_]+)", card_def["query"], re.I)
        query, template_tags = card_def["query"], {}
        if table_match:
            query, template_tags, _ = self.add_dashboard_filters(card_def["query"], table_match.group(1))

        payload = {
            "name": card_def["name"],
            "dataset_query": {
                "type": "native",
                "native": {"query": query, "template-tags": template_tags},
                "database": self.db_id,
            },
            "display": card_def["display"],
            "visualization_settings": card_def.get("viz_settings", {}),
            "collection_id": self.collection_id,
        }

        if existing_card:
            card_id = existing_card["id"]
            self.request(f"/api/card/{card_id}", method="PUT", data=payload)
            self._card_template_tags[card_id] = list(template_tags)
            print(f"Updated card [{card_def['display']}] '{card_def['name']}' (ID: {card_id})")
            return card_id
        else:
            res = self.request("/api/card", method="POST", data=payload)
            card_id = res["id"]
            self._card_template_tags[card_id] = list(template_tags)
            print(f"Created card [{card_def['display']}] '{card_def['name']}' (ID: {card_id})")
            return card_id

    def create_or_update_dashboard(self):
        dash_name = "Trung Tâm Điều Hành Bán Lẻ Đa Chi Nhánh"
        dash_desc = "Báo cáo điều hành bán lẻ đa chiều: Tổng quan doanh thu, Bán hàng theo vùng miền & pháp nhân, Hiệu quả sản phẩm & Phân khúc khách hàng"

        dashboards = self.request("/api/dashboard")
        dash_list = dashboards if isinstance(dashboards, list) else dashboards.get("data", [])
        existing_dash = None
        for d in dash_list:
            if (d.get("name") in [dash_name, "Trung Tâm Điều Hành Bán Lẻ Toàn Diện", "Retail Analytics — Unified Executive Studio"] or d.get("id") == 36) and d.get("collection_id") == self.collection_id:
                existing_dash = d
                break

        dash_id = None
        if existing_dash:
            dash_id = existing_dash["id"]
            print(f"Found existing dashboard '{existing_dash.get('name')}' (ID: {dash_id})")
            self.request(f"/api/dashboard/{dash_id}", method="PUT", data={
                "name": dash_name,
                "description": dash_desc,
            })
        else:
            res = self.request("/api/dashboard", method="POST", data={
                "name": dash_name,
                "description": dash_desc,
                "collection_id": self.collection_id,
            })
            dash_id = res["id"]
            print(f"Created dashboard '{dash_name}' (ID: {dash_id})")

        # Configure 3 Tabs (Vietnamese)
        tabs_payload = [
            {"id": 1, "name": "Tổng Quan Điều Hành"},
            {"id": 2, "name": "Hiệu Quả Kinh Doanh & Khu Vực"},
            {"id": 3, "name": "Lợi Nhuận Sản Phẩm & Khách Hàng"},
        ]
        self.request(f"/api/dashboard/{dash_id}", method="PUT", data={
            "description": dash_desc,
            "tabs": tabs_payload,
        })
        print("Configured 3 Tabs and Description successfully.")

        # Configure 4 Global Parameters (Vietnamese)
        parameters = [
            {
                "id": "param_date",
                "name": "Khoảng Thời Gian",
                "slug": "date_range",
                "type": "date/all-options",
                "sectionId": "date",
            },
            {
                "id": "param_entity",
                "name": "Pháp Nhân / Chi Nhánh",
                "slug": "legal_entity",
                "type": "string/=",
                "sectionId": "string",
            },
            {
                "id": "param_category",
                "name": "Ngành Hàng",
                "slug": "product_category",
                "type": "string/=",
                "sectionId": "string",
            },
            {
                "id": "param_region",
                "name": "Khu Vực",
                "slug": "region",
                "type": "string/=",
                "sectionId": "string",
            },
            {
                "id": "param_channel",
                "name": "Kênh Bán Hàng",
                "slug": "sales_channel",
                "type": "string/=",
                "sectionId": "string",
            },
        ]
        self.request(f"/api/dashboard/{dash_id}", method="PUT", data={"parameters": parameters})
        print("Configured 5 Global Parameters successfully.")

        return dash_id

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
                "parameter_mappings": [
                    {"parameter_id": f"param_{tag}", "card_id": c_id, "target": ["dimension", ["template-tag", tag]]}
                    for tag in self._card_template_tags.get(c_id, [])
                ],
            })
            temp_id -= 1

        print(f"Placing {len(dashcards)} cards across 3 tabs into Dashboard #{dash_id}...")
        self.request(f"/api/dashboard/{dash_id}/cards", method="PUT", data={"cards": dashcards})
        print("Cards placement completed!")

    def sync_tabs_in_metabase_db(self, dash_id, card_ids_map, card_defs):
        """Ensures dashboard_tab entries and dashboard_tab_id FKs exist in Metabase app database."""
        try:
            import psycopg2
            pg_host = os.getenv("METABASE_DB_HOST", "127.0.0.1")
            pg_port = int(os.getenv("METABASE_DB_PORT", "15432"))
            pg_user = os.getenv("METABASE_DB_USER", "postgres")
            pg_pass = os.getenv("METABASE_DB_PASSWORD") or os.getenv("POSTGRES_PASSWORD")
            if not pg_pass:
                raise RuntimeError("METABASE_DB_PASSWORD or POSTGRES_PASSWORD is required in environment")
            pg_db = os.getenv("METABASE_DB_NAME", "metabase")

            conn = psycopg2.connect(host=pg_host, port=pg_port, user=pg_user, password=pg_pass, dbname=pg_db)
            cur = conn.cursor()

            # 1. Ensure 3 tabs exist in dashboard_tab
            cur.execute("SELECT id, position FROM dashboard_tab WHERE dashboard_id = %s ORDER BY position", (dash_id,))
            existing_tabs = cur.fetchall()
            tab_id_by_pos = {pos: tid for tid, pos in existing_tabs}

            # 1. Ensure 3 tabs exist in dashboard_tab (Vietnamese)
            cur.execute("SELECT id, position FROM dashboard_tab WHERE dashboard_id = %s ORDER BY position", (dash_id,))
            existing_tabs = cur.fetchall()
            tab_id_by_pos = {pos: tid for tid, pos in existing_tabs}

            tab_specs = [
                (0, "Tổng Quan Điều Hành", f"tab_{dash_id}_overview"),
                (1, "Hiệu Quả Kinh Doanh & Khu Vực", f"tab_{dash_id}_sales"),
                (2, "Lợi Nhuận Sản Phẩm & Khách Hàng", f"tab_{dash_id}_products")
            ]

            for pos, tab_name, ent_id in tab_specs:
                if pos not in tab_id_by_pos:
                    cur.execute(
                        "INSERT INTO dashboard_tab (dashboard_id, name, position, entity_id) VALUES (%s, %s, %s, %s) RETURNING id",
                        (dash_id, tab_name, pos, ent_id)
                    )
                    new_tab_id = cur.fetchone()[0]
                    tab_id_by_pos[pos] = new_tab_id
                    print(f"Inserted tab #{new_tab_id} '{tab_name}' for dashboard {dash_id}")
                else:
                    # Update tab name to Vietnamese
                    cur.execute("UPDATE dashboard_tab SET name = %s WHERE id = %s", (tab_name, tab_id_by_pos[pos]))

            # 2. Update dashboard_tab_id on report_dashboardcard
            for key, card_def in card_defs.items():
                c_id = card_ids_map[key]
                tab_num = card_def["tab_id"] # 1, 2, or 3
                target_tab_id = tab_id_by_pos.get(tab_num - 1)
                if target_tab_id:
                    cur.execute(
                        "UPDATE report_dashboardcard SET dashboard_tab_id = %s WHERE dashboard_id = %s AND card_id = %s",
                        (target_tab_id, dash_id, c_id)
                    )

            # 3. Pin Dashboard at the top of collection
            cur.execute("UPDATE report_dashboard SET collection_position = 1 WHERE id = %s", (dash_id,))

            # 4. Clean up obsolete dashboards (e.g. old test dashboard #2)
            cur.execute("DELETE FROM report_dashboard WHERE collection_id = %s AND id != %s", (self.collection_id, dash_id))

            # 5. Clean up old English models and temporary cards
            cur.execute(
                """
                DELETE FROM report_card 
                WHERE collection_id = %s AND name IN (
                    'Orders + Customers', 'Sales + Products',
                    'Executive Daily KPIs (Mart)', 'Regional & Entity Sales (Mart)',
                    'Product Profitability & Margins (Mart)', 'Customer Retention & Segments (Mart)'
                )
                """,
                (self.collection_id,)
            )

            # Clean up old English prototype cards (any question card not in current standard cards)
            valid_card_ids = list(card_ids_map.values())
            cur.execute(
                "DELETE FROM report_card WHERE collection_id = %s AND type = 'question' AND id NOT IN %s",
                (self.collection_id, tuple(valid_card_ids))
            )

            # 6. Ensure 5 curated Data Mart Models exist with Vietnamese names and are pinned in Models section
            models_spec = self.get_curated_models()

            for m_name, m_query, m_desc, m_pos in models_spec:
                cur.execute("SELECT id FROM report_card WHERE name = %s AND collection_id = %s", (m_name, self.collection_id))
                row = cur.fetchone()
                dataset_query_json = json.dumps({
                    "type": "native",
                    "native": {"query": m_query},
                    "database": self.db_id
                })
                if row:
                    cur.execute(
                        """
                        UPDATE report_card 
                        SET type = 'model', collection_position = %s, description = %s, dataset_query = %s, updated_at = NOW()
                        WHERE id = %s
                        """,
                        (m_pos, m_desc, dataset_query_json, row[0])
                    )
                else:
                    cur.execute(
                        """
                        INSERT INTO report_card (
                            name, description, display, query_type, type, collection_position,
                            collection_id, database_id, dataset_query, creator_id,
                            created_at, updated_at, visualization_settings
                        )
                        VALUES (%s, %s, 'table', 'native', 'model', %s, %s, %s, %s, 1, NOW(), NOW(), '{}')
                        """,
                        (m_name, m_desc, m_pos, self.collection_id, self.db_id, dataset_query_json)
                    )

            # Ensure regular questions are unpinned so they stay in the table below
            cur.execute(
                "UPDATE report_card SET collection_position = NULL WHERE collection_id = %s AND type = 'question'",
                (self.collection_id,)
            )

            # Reconcile tabs after dashboard/card cleanup. Metabase can cascade
            # tab rows when obsolete dashboards are removed, so doing this last
            # keeps the FK targets durable across every provisioning run.
            final_tabs = {}
            for pos, tab_name, ent_id in tab_specs:
                cur.execute("SELECT id FROM dashboard_tab WHERE dashboard_id = %s AND position = %s", (dash_id, pos))
                row = cur.fetchone()
                if row:
                    final_tabs[pos] = row[0]
                    cur.execute("UPDATE dashboard_tab SET name = %s WHERE id = %s", (tab_name, row[0]))
                else:
                    cur.execute(
                        "INSERT INTO dashboard_tab (dashboard_id, name, position, entity_id) VALUES (%s, %s, %s, %s) RETURNING id",
                        (dash_id, tab_name, pos, ent_id),
                    )
                    final_tabs[pos] = cur.fetchone()[0]
            for key, card_def in card_defs.items():
                cur.execute(
                    "UPDATE report_dashboardcard SET dashboard_tab_id = %s WHERE dashboard_id = %s AND card_id = %s",
                    (final_tabs[card_def["tab_id"] - 1], dash_id, card_ids_map[key]),
                )

            conn.commit()
            cur.close()
            conn.close()
            print("Metabase app DB tabs, pinned dashboard, 5 Vietnamese curated models and cleanup completed successfully!")

        except Exception as e:
            print(f"Note on Metabase app DB tab sync: {e}")


    def enable_embedding(self, dash_id):
        # Ensure setting enable-embedding is true
        try:
            self.request("/api/setting/enable-embedding", method="PUT", data={"value": True})
            self.request("/api/setting/embedding-secret-key", method="PUT", data={"value": EMBEDDING_SECRET})
        except Exception as e:
            print(f"Setting embedding note: {e}")

        # Enable on Dashboard (if permitted by license/edition)
        try:
            self.request(f"/api/dashboard/{dash_id}", method="PUT", data={
                "enable_embedding": True,
                "embedding_params": {},
            })
            print(f"Embedding enabled for Dashboard #{dash_id}!")
        except Exception as e:
            print(f"Note on dashboard embedding: {e}")


    def provision_all(self):
        print("="*70)
        print("PROVISIONING METABASE RETAIL ANALYTICS MULTI-TAB DASHBOARD")
        print("="*70)
        self.login()
        self.ensure_database()
        self.ensure_collection()

        card_defs = self.get_card_definitions()
        print(f"\nProcessing {len(card_defs)} Question Cards...")
        card_ids_map = {}
        for key, card_def in card_defs.items():
            card_id = self.create_or_update_card(key, card_def)
            card_ids_map[key] = card_id

        print(f"\nSetting up Unified Dashboard...")
        dash_id = self.create_or_update_dashboard()

        print(f"\nArranging layout and cards across 3 tabs...")
        self.place_dashcards(dash_id, card_ids_map, card_defs)
        self.sync_tabs_in_metabase_db(dash_id, card_ids_map, card_defs)

        self.enable_embedding(dash_id)


        dashboard_url = f"{METABASE_URL}/dashboard/{dash_id}"
        print("\n" + "="*70)
        print(f"SUCCESS! Dashboard is LIVE and READY:")
        print(f"  ID: {dash_id}")
        print(f"  URL: {dashboard_url}")
        print(f"  Tabs: 1. Overview | 2. Sales & Regional Performance | 3. Product Profitability & Customer Retention")
        print(f"  Cards: {len(card_ids_map)} cards provisioned")
        print("="*70)
        return dash_id, dashboard_url


if __name__ == "__main__":
    p = MetabaseProvisioner()
    p.provision_all()
