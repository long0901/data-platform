-- backend/postgres/init/005_dlt_load_metrics.sql
\c dwh;

CREATE TABLE IF NOT EXISTS raw._dlt_load_metrics (
    load_id VARCHAR(64) PRIMARY KEY,
    source_name VARCHAR(128) NOT NULL,
    pipeline_name VARCHAR(128) NOT NULL,
    dataset_name VARCHAR(64) NOT NULL,
    status BIGINT NOT NULL DEFAULT 0,
    row_counts JSONB,
    jobs JSONB,
    summary_text TEXT,
    elapsed_seconds NUMERIC(10, 3),
    started_at TIMESTAMPTZ,
    finished_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_dlt_load_metrics_source_name
    ON raw._dlt_load_metrics (source_name, created_at DESC);

GRANT SELECT, INSERT, UPDATE ON raw._dlt_load_metrics TO dlt_user;
GRANT SELECT ON raw._dlt_load_metrics TO dbt_user, platform_user;
