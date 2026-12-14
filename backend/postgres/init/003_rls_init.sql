-- 003_rls_init.sql: PostgreSQL Native RLS & Multi-Entity Entitlement Core Infrastructure
\connect dwh

-- 1. Bảng Danh mục Pháp nhân / Đơn vị (Dynamic Multi-Entity)
CREATE TABLE IF NOT EXISTS dwh.dim_entity (
    entity_code VARCHAR(64) PRIMARY KEY,
    entity_name VARCHAR(255) NOT NULL,
    source_system VARCHAR(64) DEFAULT 'navision',
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- 2. Identity directory. Email is the external identity; UUID is the stable
-- internal key used by entitlement relationships.
CREATE TABLE IF NOT EXISTS dwh.dim_users (
    user_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email VARCHAR(320) NOT NULL,
    display_name VARCHAR(255),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    CONSTRAINT dim_users_email_lowercase CHECK (email = lower(trim(email)))
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_dim_users_email ON dwh.dim_users (email);

-- 3. Bảng Ma trận Phân quyền Động (User -> Entity Access Matrix)
CREATE TABLE IF NOT EXISTS dwh.dim_user_entity_access (
    user_id VARCHAR(128) NOT NULL,
    entity_code VARCHAR(64) NOT NULL REFERENCES dwh.dim_entity(entity_code) ON DELETE CASCADE,
    access_role VARCHAR(64) DEFAULT 'viewer',
    is_active BOOLEAN DEFAULT TRUE,
    valid_from TIMESTAMP WITH TIME ZONE,
    valid_to TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    notes TEXT,
    PRIMARY KEY (user_id, entity_code)
);

-- Compatibility migration for installations created before email identity.
ALTER TABLE dwh.dim_user_entity_access ADD COLUMN IF NOT EXISTS user_uuid UUID;
ALTER TABLE dwh.dim_user_entity_access ADD COLUMN IF NOT EXISTS user_email VARCHAR(320);
INSERT INTO dwh.dim_users (email, display_name)
SELECT lower(trim(user_id)) || CASE WHEN position('@' in user_id) = 0 THEN '@retail.example.com' ELSE '' END,
       user_id
FROM dwh.dim_user_entity_access
WHERE user_id IS NOT NULL
ON CONFLICT (email) DO NOTHING;
UPDATE dwh.dim_user_entity_access a
SET user_email = u.email, user_uuid = u.user_id
FROM dwh.dim_users u
WHERE u.email = lower(trim(a.user_id))
   OR u.email = lower(trim(a.user_id)) || '@retail.example.com';
CREATE UNIQUE INDEX IF NOT EXISTS uq_user_entity_access_email_entity
ON dwh.dim_user_entity_access (user_email, entity_code);

CREATE INDEX IF NOT EXISTS idx_user_entity_access_lookup 
ON dwh.dim_user_entity_access (user_id, entity_code) 
WHERE is_active = TRUE;

-- 3. Hàm Helper Security Definer trích xuất entities hợp lệ theo session context
CREATE OR REPLACE FUNCTION dwh.get_current_user_entities()
RETURNS TABLE (entity_code VARCHAR(64)) 
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = dwh, pg_temp
AS $$
  SELECT entity_code 
  FROM dwh.dim_user_entity_access
    WHERE (
      (COALESCE(NULLIF(current_setting('app.user_email', true), ''),
                CASE current_setting('role', true)
                  WHEN 'mb_executive' THEN 'executive@retail.example.com'
                  WHEN 'mb_north_analyst' THEN 'north_analyst@retail.example.com'
                  WHEN 'mb_south_analyst' THEN 'south_analyst@retail.example.com'
                  WHEN 'mb_central_analyst' THEN 'central_analyst@retail.example.com'
                END) IS NOT NULL
       AND user_email = lower(trim(COALESCE(NULLIF(current_setting('app.user_email', true), ''),
                CASE current_setting('role', true)
                  WHEN 'mb_executive' THEN 'executive@retail.example.com'
                  WHEN 'mb_north_analyst' THEN 'north_analyst@retail.example.com'
                  WHEN 'mb_south_analyst' THEN 'south_analyst@retail.example.com'
                  WHEN 'mb_central_analyst' THEN 'central_analyst@retail.example.com'
                END))))
      OR
      (COALESCE(NULLIF(current_setting('app.user_email', true), ''),
                CASE current_setting('role', true) WHEN 'mb_executive' THEN 'x' WHEN 'mb_north_analyst' THEN 'x' WHEN 'mb_south_analyst' THEN 'x' WHEN 'mb_central_analyst' THEN 'x' END) IS NULL
       AND user_id = COALESCE(
         NULLIF(current_setting('app.user_id', true), ''),
         NULLIF(current_setting('app.current_user', true), '')
       ))
    )
    AND is_active = TRUE
    AND (valid_from IS NULL OR valid_from <= NOW())
    AND (valid_to IS NULL OR valid_to >= NOW());
$$;

-- 4. Phân quyền cho roles
GRANT USAGE ON SCHEMA dwh TO bi_user;
GRANT SELECT ON dwh.dim_users TO bi_user;
GRANT SELECT, INSERT, UPDATE, DELETE ON dwh.dim_users TO dbt_user;
GRANT SELECT, INSERT, UPDATE, DELETE ON dwh.dim_entity TO dbt_user;
GRANT SELECT, INSERT, UPDATE, DELETE ON dwh.dim_user_entity_access TO dbt_user;
GRANT EXECUTE ON FUNCTION dwh.get_current_user_entities() TO bi_user, dbt_user;
GRANT SELECT ON dwh.dim_entity TO bi_user;
GRANT SELECT ON dwh.dim_user_entity_access TO bi_user;

-- ETL/ELT Pipeline roles bypass RLS to perform global transformations
ALTER ROLE dbt_user BYPASSRLS;
ALTER ROLE dlt_user BYPASSRLS;
ALTER ROLE airflow_user BYPASSRLS;
