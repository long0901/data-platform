import os
import pytest
from app.config import Settings
import app.catalog as catalog

PG_DSN = os.getenv("PLATFORM_TEST_PG_DSN")


@pytest.mark.skipif(not PG_DSN, reason="Cần PLATFORM_TEST_PG_DSN để chạy integration test live DB")
def test_live_catalog_roundtrip():
    schemas = catalog.list_schemas()
    assert any(s["name"] == "raw" for s in schemas)
