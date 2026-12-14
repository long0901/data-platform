-- Deterministic data contract for the isolated quality runtime.
-- The quality compose intentionally does not start external source databases, so
-- integration tests receive a small, local dataset with the same RLS shape as
-- the production marts.  This never runs against the production compose project.
\connect dwh

INSERT INTO dwh.dim_entity (entity_code, entity_name)
VALUES
    ('VN_NORTH', 'Vietnam North'),
    ('VN_SOUTH', 'Vietnam South'),
    ('VN_CENTRAL', 'Vietnam Central')
ON CONFLICT (entity_code) DO NOTHING;

INSERT INTO dwh.dim_users (email, display_name)
VALUES ('executive@retail.example.com', 'Executive')
ON CONFLICT (email) DO NOTHING;

INSERT INTO dwh.dim_user_entity_access (user_id, entity_code, user_email, access_role)
VALUES
    ('executive', 'VN_NORTH', 'executive@retail.example.com', 'manager'),
    ('executive', 'VN_SOUTH', 'executive@retail.example.com', 'manager'),
    ('executive', 'VN_CENTRAL', 'executive@retail.example.com', 'manager')
ON CONFLICT (user_id, entity_code) DO UPDATE
SET user_email = EXCLUDED.user_email, access_role = EXCLUDED.access_role, is_active = TRUE;

CREATE TABLE IF NOT EXISTS raw.oms_orders (
    order_id integer PRIMARY KEY,
    customer_id integer NOT NULL,
    order_date date NOT NULL,
    entity_code varchar(64) NOT NULL,
    order_status varchar(32) NOT NULL,
    total_amount numeric(18, 2) NOT NULL
);
CREATE TABLE IF NOT EXISTS raw.crm_customers (
    customer_id integer PRIMARY KEY,
    entity_code varchar(64) NOT NULL,
    email varchar(320) NOT NULL
);

INSERT INTO raw.oms_orders (order_id, customer_id, order_date, entity_code, order_status, total_amount)
SELECT i, ((i - 1) % 8) + 1, DATE '2026-01-01' + ((i - 1) % 5),
       CASE WHEN i % 3 = 0 THEN 'VN_SOUTH' WHEN i % 3 = 1 THEN 'VN_NORTH' ELSE 'VN_CENTRAL' END,
       'completed', 52.00
FROM generate_series(1, 20) AS s(i)
ON CONFLICT (order_id) DO NOTHING;

INSERT INTO raw.crm_customers (customer_id, entity_code, email)
SELECT i, CASE WHEN i % 3 = 0 THEN 'VN_SOUTH' WHEN i % 3 = 1 THEN 'VN_NORTH' ELSE 'VN_CENTRAL' END,
       format('customer-%s@retail.example.com', i)
FROM generate_series(1, 8) AS s(i)
ON CONFLICT (customer_id) DO NOTHING;

CREATE TABLE IF NOT EXISTS mart.mart_regional_sales (
    order_date date NOT NULL,
    entity_code varchar(64) NOT NULL,
    region varchar(64) NOT NULL,
    sales_channel varchar(64) NOT NULL,
    category_name varchar(128) NOT NULL,
    units_sold integer NOT NULL,
    completed_orders integer NOT NULL,
    gross_revenue numeric(18, 2) NOT NULL,
    PRIMARY KEY (order_date, entity_code, region, sales_channel, category_name)
);
CREATE TABLE IF NOT EXISTS mart.mart_sales_target_attainment (
    order_date date NOT NULL,
    entity_code varchar(64) NOT NULL,
    region varchar(64) NOT NULL,
    target_vnd numeric(18, 2) NOT NULL,
    actual_revenue_vnd numeric(18, 2) NOT NULL,
    attainment_rate_pct numeric(8, 2) NOT NULL,
    PRIMARY KEY (order_date, entity_code, region)
);
CREATE TABLE IF NOT EXISTS mart.mart_product_performance (
    entity_code varchar(64) NOT NULL,
    product_id integer NOT NULL,
    product_name varchar(128) NOT NULL,
    revenue numeric(18, 2) NOT NULL,
    PRIMARY KEY (entity_code, product_id)
);
CREATE TABLE IF NOT EXISTS mart.mart_customer_retention (
    entity_code varchar(64) NOT NULL,
    customer_id integer NOT NULL,
    retention_segment varchar(64) NOT NULL,
    PRIMARY KEY (entity_code, customer_id)
);
CREATE TABLE IF NOT EXISTS mart.mart_executive_daily_kpis (
    order_date date NOT NULL,
    entity_code varchar(64) NOT NULL,
    completed_orders integer NOT NULL,
    gross_revenue numeric(18, 2) NOT NULL,
    PRIMARY KEY (order_date, entity_code)
);

INSERT INTO mart.mart_regional_sales
    (order_date, entity_code, region, sales_channel, category_name, units_sold, completed_orders, gross_revenue)
VALUES
    ('2026-01-01', 'VN_NORTH', 'North', 'online', 'General', 10, 5, 260.00),
    ('2026-01-02', 'VN_SOUTH', 'South', 'store', 'General', 10, 5, 260.00),
    ('2026-01-03', 'VN_CENTRAL', 'Central', 'online', 'General', 10, 5, 260.00)
ON CONFLICT DO NOTHING;
INSERT INTO mart.mart_sales_target_attainment
    (order_date, entity_code, region, target_vnd, actual_revenue_vnd, attainment_rate_pct)
VALUES
    ('2026-01-01', 'VN_NORTH', 'North', 300.00, 260.00, 86.67),
    ('2026-01-02', 'VN_SOUTH', 'South', 300.00, 260.00, 86.67),
    ('2026-01-03', 'VN_CENTRAL', 'Central', 300.00, 260.00, 86.67)
ON CONFLICT DO NOTHING;
INSERT INTO mart.mart_product_performance VALUES ('VN_NORTH', 1, 'Demo Product', 260.00) ON CONFLICT DO NOTHING;
INSERT INTO mart.mart_customer_retention VALUES ('VN_NORTH', 1, 'active') ON CONFLICT DO NOTHING;
INSERT INTO mart.mart_executive_daily_kpis VALUES ('2026-01-01', 'VN_NORTH', 5, 260.00) ON CONFLICT DO NOTHING;

GRANT USAGE ON SCHEMA mart TO platform_user, bi_user;
GRANT SELECT ON ALL TABLES IN SCHEMA mart TO platform_user, bi_user;
GRANT USAGE ON SCHEMA raw TO dbt_user, platform_user;
GRANT SELECT ON ALL TABLES IN SCHEMA raw TO dbt_user, platform_user;

ALTER TABLE mart.mart_regional_sales ENABLE ROW LEVEL SECURITY;
ALTER TABLE mart.mart_sales_target_attainment ENABLE ROW LEVEL SECURITY;
ALTER TABLE mart.mart_product_performance ENABLE ROW LEVEL SECURITY;
ALTER TABLE mart.mart_customer_retention ENABLE ROW LEVEL SECURITY;
ALTER TABLE mart.mart_executive_daily_kpis ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS p_entity_isolation ON mart.mart_regional_sales;
DROP POLICY IF EXISTS p_entity_isolation ON mart.mart_sales_target_attainment;
DROP POLICY IF EXISTS p_entity_isolation ON mart.mart_product_performance;
DROP POLICY IF EXISTS p_entity_isolation ON mart.mart_customer_retention;
DROP POLICY IF EXISTS p_entity_isolation ON mart.mart_executive_daily_kpis;

CREATE POLICY p_entity_isolation ON mart.mart_regional_sales
    USING (entity_code IN (SELECT entity_code FROM dwh.get_current_user_entities()) OR current_user = 'postgres');
CREATE POLICY p_entity_isolation ON mart.mart_sales_target_attainment
    USING (entity_code IN (SELECT entity_code FROM dwh.get_current_user_entities()) OR current_user = 'postgres');
CREATE POLICY p_entity_isolation ON mart.mart_product_performance
    USING (entity_code IN (SELECT entity_code FROM dwh.get_current_user_entities()) OR current_user = 'postgres');
CREATE POLICY p_entity_isolation ON mart.mart_customer_retention
    USING (entity_code IN (SELECT entity_code FROM dwh.get_current_user_entities()) OR current_user = 'postgres');
CREATE POLICY p_entity_isolation ON mart.mart_executive_daily_kpis
    USING (entity_code IN (SELECT entity_code FROM dwh.get_current_user_entities()) OR current_user = 'postgres');
