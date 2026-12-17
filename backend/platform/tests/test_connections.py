import pytest

from app.connections import (
    build_sqlalchemy_url,
    create_connection,
    decrypt_secret,
    delete_connection,
    encrypt_secret,
    env_var_for,
    list_connection_names,
    list_connections,
    resolve_connection_url,
    update_connection,
)


def test_names_from_env():
    # conftest set PLATFORM_CONNECTION_NAMES=navision_prod,mysql_orders
    assert set(list_connection_names()) == {"navision_prod", "mysql_orders"}


def test_env_var_for():
    assert env_var_for("navision_prod") == "PLATFORM_CONN_NAVISION_PROD"


def test_secret_roundtrip():
    token = encrypt_secret("p@ss:w0rd/123!")
    assert token.startswith("enc:v1:")
    assert "p@ss" not in token
    assert decrypt_secret(token) == "p@ss:w0rd/123!"


def test_build_sqlalchemy_url_escapes_special_chars():
    url = build_sqlalchemy_url("postgres", "db.local", 5432, "sales", "etl", "p@ss:1/2")
    assert url == "postgresql+psycopg2://etl:p%40ss%3A1%2F2@db.local:5432/sales"

    mysql_ssl = build_sqlalchemy_url("mysql", "gateway.tidbcloud.com", 4000, "test", "u", "p", ssl=True)
    assert mysql_ssl.startswith("mysql+pymysql://u:p@gateway.tidbcloud.com:4000/test?ssl_ca=")

    pg_ssl = build_sqlalchemy_url("postgres", "db.neon.tech", 5432, "app", "u", "p", ssl=True)
    assert pg_ssl == "postgresql+psycopg2://u:p@db.neon.tech:5432/app?sslmode=require"


def test_connection_crud_and_resolve():
    created = create_connection(
        name="erp_pg",
        db_type="postgres",
        host="10.0.0.10",
        port=5432,
        database="erp",
        username="readonly",
        password="secret!",
    )
    assert created["name"] == "erp_pg"
    assert created["managed"] is True
    assert created["has_password"] is True
    assert "password" not in created
    assert "erp_pg" in list_connection_names()
    assert resolve_connection_url("erp_pg") == "postgresql+psycopg2://readonly:secret%21@10.0.0.10:5432/erp"

    # Update without password preserves existing encrypted password
    updated = update_connection(
        "erp_pg",
        db_type="mysql",
        host="10.0.0.11",
        port=3306,
        database="erp_v2",
        username="etl",
        password=None,
    )
    assert updated["db_type"] == "mysql"
    assert resolve_connection_url("erp_pg") == "mysql+pymysql://etl:secret%21@10.0.0.11:3306/erp_v2"

    # Duplicate name rejected
    with pytest.raises(ValueError, match="already exists"):
        create_connection(
            name="erp_pg",
            db_type="postgres",
            host="h",
            port=5432,
            database="d",
            username="u",
            password="p",
        )

    delete_connection("erp_pg")
    assert "erp_pg" not in [c["name"] for c in list_connections()]
