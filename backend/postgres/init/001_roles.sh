#!/bin/bash
set -euo pipefail

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<-EOSQL
    CREATE ROLE airflow_user LOGIN PASSWORD '${AIRFLOW_DB_PASSWORD}';
    CREATE ROLE dlt_user     LOGIN PASSWORD '${DLT_DB_PASSWORD}';
    CREATE ROLE dbt_user     LOGIN PASSWORD '${DBT_DB_PASSWORD}';
    CREATE ROLE bi_user      LOGIN PASSWORD '${BI_DB_PASSWORD}';
    CREATE ROLE platform_user LOGIN PASSWORD '${PLATFORM_DB_PASSWORD}';
    CREATE ROLE monitoring_user LOGIN PASSWORD '${MONITORING_DB_PASSWORD:-monitoring_secret}';
    GRANT pg_monitor TO monitoring_user;

    CREATE DATABASE dwh;
    CREATE DATABASE airflow OWNER airflow_user;
    CREATE DATABASE metabase OWNER postgres;
EOSQL