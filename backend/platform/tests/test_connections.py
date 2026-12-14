from app.connections import list_connection_names, env_var_for


def test_names_from_env():
    # conftest set PLATFORM_CONNECTION_NAMES=navision_prod,mysql_orders
    assert set(list_connection_names()) == {"navision_prod", "mysql_orders"}


def test_env_var_for():
    assert env_var_for("navision_prod") == "PLATFORM_CONN_NAVISION_PROD"
