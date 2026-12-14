import os
import psycopg2
import pytest
from app.config import get_settings

def _get_pg_conn(user="bi_user", password=None):
    if password is None:
        platform_pwd = os.environ.get("PLATFORM_PG_PASSWORD", "admin")
        if user == "postgres":
            password = os.environ.get("POSTGRES_PASSWORD", platform_pwd)
        elif user == "dbt_user":
            password = os.environ.get("DBT_DB_PASSWORD", platform_pwd)
        elif user == "bi_user":
            password = os.environ.get("BI_DB_PASSWORD", platform_pwd)
        else:
            password = platform_pwd

    settings = get_settings()
    pghost_env = os.environ.get("PGHOST")
    pgport_env = os.environ.get("PGPORT")

    candidates = []
    if pghost_env:
        candidates.append((pghost_env, int(pgport_env or 5432)))
    candidates.append((settings.pg_host, int(settings.pg_port)))
    candidates.append(("127.0.0.1", 15432))
    candidates.append(("postgres", 5432))

    last_err = None
    for h, p in candidates:
        try:
            conn = psycopg2.connect(
                host=h,
                port=p,
                dbname="dwh",
                user=user,
                password=password,
                connect_timeout=3,
            )
            conn.autocommit = True
            return conn
        except Exception as err:
            last_err = err
            continue
    if last_err:
        raise last_err
    raise RuntimeError(f"Could not connect to postgres with user={user}")

@pytest.fixture(scope="module", autouse=True)
def setup_rls_test_table():
    # Setup test table with RLS on mart schema
    admin_conn = _get_pg_conn(user="postgres")
    with admin_conn.cursor() as cur:
        # Reset sample access
        cur.execute("DELETE FROM dwh.dim_user_entity_access WHERE user_id IN ('alice_vn@company.com', 'bob_regional@company.com');")
        cur.execute("INSERT INTO dwh.dim_entity (entity_code, entity_name, source_system) VALUES ('LE_VN01', 'VN Entity', 'navision'), ('LE_SG01', 'SG Entity', 'navision'), ('LE_TH01', 'TH Entity', 'navision') ON CONFLICT (entity_code) DO NOTHING;")
        cur.execute("INSERT INTO dwh.dim_user_entity_access (user_id, user_email, entity_code, access_role) VALUES ('alice_vn@company.com', 'alice@retail.example.com', 'LE_VN01', 'manager'), ('bob_regional@company.com', 'bob@retail.example.com', 'LE_VN01', 'viewer'), ('bob_regional@company.com', 'bob@retail.example.com', 'LE_SG01', 'manager');")
        
        # Create test table
        cur.execute("CREATE TABLE IF NOT EXISTS mart.test_rls_orders (order_id int, entity_code varchar(64));")
        cur.execute("TRUNCATE mart.test_rls_orders;")
        cur.execute("INSERT INTO mart.test_rls_orders VALUES (1, 'LE_VN01'), (2, 'LE_SG01'), (3, 'LE_TH01');")
        cur.execute("ALTER TABLE mart.test_rls_orders ENABLE ROW LEVEL SECURITY;")
        cur.execute("DROP POLICY IF EXISTS p_test ON mart.test_rls_orders;")
        cur.execute(
            "CREATE POLICY p_test ON mart.test_rls_orders "
            "FOR SELECT TO bi_user "
            "USING (entity_code IN (SELECT entity_code FROM dwh.get_current_user_entities()));"
        )
        cur.execute("GRANT SELECT ON mart.test_rls_orders TO bi_user;")
        cur.execute("GRANT ALL ON mart.test_rls_orders TO dbt_user;")
    admin_conn.close()
    yield
    # Teardown
    admin_conn = _get_pg_conn(user="postgres")
    with admin_conn.cursor() as cur:
        cur.execute("DROP TABLE IF EXISTS mart.test_rls_orders CASCADE;")
    admin_conn.close()

def test_rls_scenario_1_fail_secure_no_session_user():
    """Kịch bản 1: Chưa set session user context -> trả về 0 dòng (Fail-Secure)."""
    bi_conn = _get_pg_conn(user="bi_user")
    with bi_conn.cursor() as cur:
        cur.execute("RESET app.user_email; RESET app.user_id;")
        cur.execute("SELECT * FROM mart.test_rls_orders;")
        rows = cur.fetchall()
        assert len(rows) == 0
    bi_conn.close()

def test_rls_scenario_2_single_entity_access():
    """Kịch bản 2: User đơn pháp nhân (Alice chỉ có quyền LE_VN01) -> chỉ thấy dữ liệu LE_VN01."""
    bi_conn = _get_pg_conn(user="bi_user")
    with bi_conn.cursor() as cur:
        cur.execute("SET app.user_email = 'alice@retail.example.com';")
        cur.execute("SELECT entity_code FROM mart.test_rls_orders;")
        rows = cur.fetchall()
        assert len(rows) == 1
        assert rows[0][0] == "LE_VN01"
    bi_conn.close()

def test_rls_scenario_3_multi_entity_access():
    """Kịch bản 3: User đa pháp nhân (Bob quản lý LE_VN01 và LE_SG01) -> thấy đúng 2 entity."""
    bi_conn = _get_pg_conn(user="bi_user")
    with bi_conn.cursor() as cur:
        cur.execute("SET app.user_email = 'bob@retail.example.com';")
        cur.execute("SELECT entity_code FROM mart.test_rls_orders ORDER BY entity_code;")
        rows = cur.fetchall()
        assert len(rows) == 2
        assert [r[0] for r in rows] == ["LE_SG01", "LE_VN01"]
    bi_conn.close()

def test_rls_scenario_4_dbt_user_bypasses_rls():
    """Kịch bản 4: ETL pipeline role (dbt_user) không bị RLS hạn chế -> thấy toàn bộ dữ liệu."""
    dbt_conn = _get_pg_conn(user="dbt_user")
    with dbt_conn.cursor() as cur:
        cur.execute("SELECT count(*) FROM mart.test_rls_orders;")
        count = cur.fetchone()[0]
        assert count == 3
    dbt_conn.close()

def test_rls_scenario_5_dynamic_entity_addition():
    """Kịch bản 5: Thêm pháp nhân mới LE_MY01 động vào dim_entity & dim_user_entity_access -> thấy ngay không cần DDL."""
    admin_conn = _get_pg_conn(user="postgres")
    with admin_conn.cursor() as cur:
        cur.execute("INSERT INTO dwh.dim_entity (entity_code, entity_name) VALUES ('LE_MY01', 'Malaysia Entity') ON CONFLICT DO NOTHING;")
        cur.execute("INSERT INTO dwh.dim_user_entity_access (user_id, entity_code, access_role) VALUES ('alice_vn@company.com', 'LE_MY01', 'viewer') ON CONFLICT DO NOTHING;")
        cur.execute("INSERT INTO mart.test_rls_orders VALUES (4, 'LE_MY01');")
    admin_conn.close()

    bi_conn = _get_pg_conn(user="bi_user")
    with bi_conn.cursor() as cur:
        cur.execute("SET app.user_id = 'alice_vn@company.com';")
        cur.execute("SELECT entity_code FROM mart.test_rls_orders ORDER BY entity_code;")
        rows = cur.fetchall()
        assert len(rows) == 2
        assert [r[0] for r in rows] == ["LE_MY01", "LE_VN01"]
    bi_conn.close()
