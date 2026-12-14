-- 004_ai_init.sql: pgvector extension & AI assistant metadata tables
\connect dwh

-- 1. Schema AI
CREATE SCHEMA IF NOT EXISTS ai;

-- 2. Enable extension pgvector in schema ai
CREATE EXTENSION IF NOT EXISTS vector WITH SCHEMA ai;

SET search_path = ai, dwh, mart, pg_catalog;

-- 3. Bảng lưu trữ vector embedding của metadata schema & dbt models
CREATE TABLE IF NOT EXISTS ai.schema_metadata_embeddings (
    id SERIAL PRIMARY KEY,
    collection_slug TEXT NOT NULL DEFAULT 'schema-metadata',
    resource_type VARCHAR(32) NOT NULL, -- 'dbt_model', 'source_table', 'column_semantic', 'sql_example'
    resource_name VARCHAR(128) NOT NULL, -- 'mart.mart_sales_summary', 'dwh.dim_customers'
    layer VARCHAR(32) NOT NULL, -- 'raw', 'staging', 'dwh', 'mart'
    content TEXT NOT NULL, -- Văn bản mô tả schema, ý nghĩa nghiệp vụ, danh sách cột
    embedding ai.vector(1536), -- Kích thước vector 1536
    metadata JSONB DEFAULT '{}'::jsonb,
    source_fingerprint TEXT,
    embedding_model TEXT DEFAULT 'text-embedding-3-small',
    embedding_dimensions INT DEFAULT 1536,
    sync_run_id TEXT,
    last_embedded_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Unique index to support ON CONFLICT upsert
CREATE UNIQUE INDEX IF NOT EXISTS unq_schema_embeddings_identity 
ON ai.schema_metadata_embeddings (collection_slug, resource_type, resource_name);

-- Index HNSW phục vụ tìm kiếm tương đồng cosine tốc độ cực cao
CREATE INDEX IF NOT EXISTS idx_schema_embeddings_hnsw 
ON ai.schema_metadata_embeddings 
USING hnsw (embedding ai.vector_cosine_ops)
WITH (m = 16, ef_construction = 64);

-- 4. Bảng Registry Vector Collections
CREATE TABLE IF NOT EXISTS ai.vector_collections (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    slug TEXT UNIQUE NOT NULL,
    display_name TEXT NOT NULL,
    description TEXT,
    relation_schema NAME NOT NULL,
    relation_name NAME NOT NULL,
    embedding_column NAME NOT NULL,
    id_column NAME NOT NULL DEFAULT 'id',
    content_column NAME DEFAULT 'content',
    metadata_columns JSONB DEFAULT '[]'::jsonb,
    embedding_provider TEXT NOT NULL DEFAULT 'mock',
    embedding_model TEXT NOT NULL DEFAULT 'text-embedding-3-small',
    dimensions INT NOT NULL DEFAULT 1536,
    distance_metric TEXT NOT NULL DEFAULT 'cosine', -- 'cosine', 'l2', 'inner_product'
    index_name NAME,
    rls_mode TEXT NOT NULL DEFAULT 'metadata_admin_only', -- 'inherit_relation', 'metadata_admin_only'
    is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Default system collection for schema-metadata
INSERT INTO ai.vector_collections (
    slug, display_name, description, relation_schema, relation_name,
    embedding_column, id_column, content_column, metadata_columns,
    embedding_provider, embedding_model, dimensions, distance_metric,
    index_name, rls_mode, is_enabled
) VALUES (
    'schema-metadata',
    'Schema & dbt Models Catalog',
    'Semantic embeddings of all active dbt models, data warehouse schemas, and raw landing sources for NL-to-SQL and search.',
    'ai',
    'schema_metadata_embeddings',
    'embedding',
    'id',
    'content',
    '["resource_type", "resource_name", "layer"]'::jsonb,
    'mock',
    'text-embedding-3-small',
    1536,
    'cosine',
    'idx_schema_embeddings_hnsw',
    'metadata_admin_only',
    true
) ON CONFLICT (slug) DO UPDATE SET
    display_name = EXCLUDED.display_name,
    description = EXCLUDED.description,
    updated_at = NOW();

-- 5. Bảng Telemetry Sync Runs
CREATE TABLE IF NOT EXISTS ai.embedding_sync_runs (
    id SERIAL PRIMARY KEY,
    collection_slug TEXT NOT NULL,
    status VARCHAR(32) NOT NULL DEFAULT 'running', -- 'running', 'success', 'failed'
    started_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    finished_at TIMESTAMP WITH TIME ZONE,
    scanned_count INT DEFAULT 0,
    upserted_count INT DEFAULT 0,
    skipped_count INT DEFAULT 0,
    failed_count INT DEFAULT 0,
    error_message TEXT,
    source_fingerprint TEXT,
    sync_run_id TEXT
);

-- 6. Bảng lưu lịch sử hỏi đáp AI
CREATE TABLE IF NOT EXISTS ai.query_history (
    id SERIAL PRIMARY KEY,
    user_id VARCHAR(128) NOT NULL,
    question TEXT NOT NULL,
    generated_sql TEXT NOT NULL,
    explanation TEXT,
    execution_status VARCHAR(32) DEFAULT 'success', -- 'success', 'error', 'skipped'
    row_count INT DEFAULT 0,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- 7. Phân quyền cho roles
GRANT USAGE, CREATE ON SCHEMA ai TO dbt_user, bi_user, platform_user, public;
GRANT ALL ON ALL TABLES IN SCHEMA ai TO postgres, dbt_user, platform_user;
GRANT SELECT ON TABLE ai.vector_collections TO bi_user, public;
GRANT SELECT ON TABLE ai.embedding_sync_runs TO bi_user, public;
GRANT SELECT, INSERT ON ai.query_history TO bi_user;
GRANT SELECT ON ai.schema_metadata_embeddings TO bi_user;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA ai TO postgres, dbt_user, bi_user, platform_user;
