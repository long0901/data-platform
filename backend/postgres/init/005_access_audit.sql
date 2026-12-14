\connect dwh

ALTER TABLE dwh.dim_user_entity_access
    ADD COLUMN IF NOT EXISTS notes TEXT;

CREATE TABLE IF NOT EXISTS dwh.access_audit_events (
    event_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    action VARCHAR(64) NOT NULL,
    actor VARCHAR(128) NOT NULL,
    target VARCHAR(255) NOT NULL,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    result VARCHAR(32) NOT NULL DEFAULT 'success',
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_access_audit_events_created_at
    ON dwh.access_audit_events (created_at DESC);

GRANT USAGE ON SCHEMA dwh TO platform_user;
GRANT INSERT ON dwh.access_audit_events TO platform_user;

REVOKE EXECUTE ON FUNCTION dwh.get_current_user_entities() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION dwh.get_current_user_entities() TO bi_user, dbt_user;
