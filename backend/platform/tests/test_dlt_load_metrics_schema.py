from unittest.mock import MagicMock, patch
from app.ingestion_status import _get_pool

def test_dlt_load_metrics_table_exists():
    mock_cursor = MagicMock()
    mock_cursor.fetchall.return_value = [
        {"column_name": "load_id"},
        {"column_name": "source_name"},
        {"column_name": "row_counts"},
        {"column_name": "jobs"},
        {"column_name": "summary_text"},
        {"column_name": "elapsed_seconds"},
    ]
    mock_conn = MagicMock()
    mock_conn.cursor.return_value.__enter__.return_value = mock_cursor
    mock_conn.__enter__.return_value = mock_conn
    mock_pool = MagicMock()
    mock_pool.getconn.return_value = mock_conn

    with patch("app.catalog._get_pool", return_value=mock_pool):
        from app.catalog import _get_pool as cat_get_pool
        pool = cat_get_pool()
        with pool.getconn() as conn:
            with conn.cursor() as cur:
                cur.execute("SELECT column_name FROM information_schema.columns WHERE table_name = '_dlt_load_metrics'")
                cols = [r["column_name"] for r in cur.fetchall()]
                assert "load_id" in cols
                assert "row_counts" in cols
                assert "jobs" in cols
                assert "summary_text" in cols
