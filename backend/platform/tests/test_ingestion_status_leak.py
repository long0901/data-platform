"""Test that ingestion_status does not leak connections on repeated execution."""
from app.ingestion_status import get_ingestion_runtime_status


def test_ingestion_status_no_connection_leak():
    # Run repeated queries (exceeding pool size)
    for _ in range(25):
        res = get_ingestion_runtime_status()
        assert "sources" in res
        assert "summary" in res
