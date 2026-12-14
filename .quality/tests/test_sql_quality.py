import sys
import pathlib
import pytest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent))
from sql_quality import (
    validate_static_sql_file,
    validate_dbt_model_sql,
    strip_sql_comments,
)


def test_strip_sql_comments():
    sql = """
    -- line comment
    /* block
       comment */
    {# jinja comment #}
    SELECT 1 FROM {{ ref('orders') }}
    """
    cleaned = strip_sql_comments(sql).strip()
    assert cleaned == "SELECT 1 FROM {{ ref('orders') }}"


def test_static_sql_unmatched_parentheses(tmp_path):
    bad_sql = tmp_path / "bad.sql"
    bad_sql.write_text("CREATE TABLE test (id int, name text;", encoding="utf-8")
    errors = validate_static_sql_file(bad_sql)
    assert len(errors) >= 1
    assert any("chưa được đóng" in e for e in errors)


def test_static_sql_unmatched_quotes(tmp_path):
    bad_sql = tmp_path / "bad_quote.sql"
    bad_sql.write_text("SELECT 'unterminated string FROM table;", encoding="utf-8")
    errors = validate_static_sql_file(bad_sql)
    assert any("unmatched single quote" in e for e in errors)


def test_static_sql_unmatched_transaction(tmp_path):
    bad_sql = tmp_path / "bad_tx.sql"
    bad_sql.write_text("BEGIN; INSERT INTO tbl VALUES (1);", encoding="utf-8")
    errors = validate_static_sql_file(bad_sql)
    assert any("thiếu COMMIT hoặc ROLLBACK" in e for e in errors)


def test_static_sql_valid_with_dollar_quotes(tmp_path):
    good_sql = tmp_path / "good.sql"
    good_sql.write_text(
        """
        CREATE OR REPLACE FUNCTION test_fn() RETURNS void AS $$
        BEGIN
            -- nested comment
            PERFORM 1;
        END;
        $$ LANGUAGE plpgsql;
        """,
        encoding="utf-8",
    )
    errors = validate_static_sql_file(good_sql)
    assert errors == []


def test_dbt_model_trailing_semicolon_rejected():
    sql = "SELECT id, name FROM {{ ref('stg_users') }};"
    errors, _ = validate_dbt_model_sql("fct_users", "dwh", sql)
    assert any("kết thúc bằng dấu chấm phẩy ';'" in e for e in errors)


def test_dbt_model_hardcoded_schema_rejected():
    sql = "SELECT id, name FROM raw.users JOIN dwh.dim_orgs ON users.org_id = dim_orgs.id"
    errors, _ = validate_dbt_model_sql("stg_users", "staging", sql)
    assert any("truy vấn trực tiếp 'FROM raw.users'" in e for e in errors)
    assert any("truy vấn trực tiếp 'JOIN dwh.dim_orgs'" in e for e in errors)


def test_dbt_model_staging_boundary_violation():
    # Staging không được tham chiếu dwh hoặc mart
    sql = "SELECT id FROM {{ ref('dim_customers') }}"
    errors, _ = validate_dbt_model_sql("stg_customers", "staging", sql)
    assert any("vi phạm ranh giới kiến trúc" in e for e in errors)


def test_dbt_model_dwh_boundary_violation():
    # DWH không được query direct source
    sql = "SELECT id FROM {{ source('raw', 'orders') }}"
    errors, _ = validate_dbt_model_sql("fct_orders", "dwh", sql)
    assert any("vi phạm ranh giới kiến trúc" in e for e in errors)


def test_dbt_model_mart_boundary_violation():
    # Mart không được query direct source
    sql = "SELECT id FROM {{ source('raw', 'orders') }}"
    errors, _ = validate_dbt_model_sql("mart_sales", "mart", sql)
    assert any("vi phạm ranh giới kiến trúc" in e for e in errors)


def test_dbt_model_intermediate_layer_prohibited():
    sql = "SELECT id FROM {{ ref('stg_orders') }}"
    errors, _ = validate_dbt_model_sql("int_orders", "intermediate", sql)
    assert any("nghiêm cấm intermediate layer" in e for e in errors)


def test_dbt_model_select_star_warning():
    sql = "SELECT * FROM {{ ref('stg_orders') }}"
    errors, warnings = validate_dbt_model_sql("fct_orders", "dwh", sql)
    assert errors == []
    assert any("sử dụng 'SELECT *'" in w for w in warnings)


def test_dbt_model_valid_flow():
    # Staging valid
    sql_stg = "SELECT order_id, total_amount FROM {{ source('raw', 'orders') }}"
    err_stg, _ = validate_dbt_model_sql("stg_orders", "staging", sql_stg)
    assert err_stg == []

    # DWH valid
    sql_dwh = "SELECT order_id, total_amount FROM {{ ref('stg_orders') }}"
    err_dwh, _ = validate_dbt_model_sql("fct_orders", "dwh", sql_dwh)
    assert err_dwh == []

    # Mart valid
    sql_mart = "SELECT sum(total_amount) AS rev FROM {{ ref('fct_orders') }} GROUP BY 1"
    err_mart, _ = validate_dbt_model_sql("mart_monthly_revenue", "mart", sql_mart)
    assert err_mart == []
