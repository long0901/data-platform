import pytest
from app.config import Settings, require_pg_creds


def test_pg_settings_defaults():
    s = Settings(
        pg_username="platform_user",
        pg_password="secret_password",
    )
    assert s.pg_host == "postgres"
    assert s.pg_port == 5432
    assert s.pg_database == "dwh"
    host, port, db, user, pwd = require_pg_creds(s)
    assert host == "postgres"
    assert port == 5432
    assert db == "dwh"
    assert user == "platform_user"
    assert pwd == "secret_password"


def test_require_pg_creds_raises_when_missing(monkeypatch):
    monkeypatch.delenv("PLATFORM_PG_USERNAME", raising=False)
    monkeypatch.delenv("PLATFORM_PG_PASSWORD", raising=False)
    s = Settings(pg_username=None, pg_password=None)
    with pytest.raises(RuntimeError, match="PLATFORM_PG_USERNAME / PLATFORM_PG_PASSWORD"):
        require_pg_creds(s)
