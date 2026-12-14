\connect :"quality_data_db"

CREATE SCHEMA raw AUTHORIZATION :"quality_dlt_role";
CREATE SCHEMA raw_staging AUTHORIZATION :"quality_dlt_role";
CREATE SCHEMA raw_smoke AUTHORIZATION :"quality_dlt_role";
CREATE SCHEMA raw_smoke_staging AUTHORIZATION :"quality_dlt_role";
CREATE SCHEMA staging AUTHORIZATION :"quality_dbt_role";
CREATE SCHEMA dwh AUTHORIZATION :"quality_dbt_role";
CREATE SCHEMA mart AUTHORIZATION :"quality_dbt_role";

GRANT USAGE ON SCHEMA raw TO :"quality_dbt_role";
GRANT USAGE ON SCHEMA raw_staging TO :"quality_dbt_role";
GRANT USAGE ON SCHEMA raw_smoke TO :"quality_dbt_role";
GRANT USAGE ON SCHEMA raw_smoke_staging TO :"quality_dbt_role";

ALTER DEFAULT PRIVILEGES FOR ROLE :"quality_dlt_role" IN SCHEMA raw GRANT SELECT ON TABLES TO :"quality_dbt_role";
ALTER DEFAULT PRIVILEGES FOR ROLE :"quality_dlt_role" IN SCHEMA raw_staging GRANT SELECT ON TABLES TO :"quality_dbt_role";
ALTER DEFAULT PRIVILEGES FOR ROLE :"quality_dlt_role" IN SCHEMA raw_smoke GRANT SELECT ON TABLES TO :"quality_dbt_role";
ALTER DEFAULT PRIVILEGES FOR ROLE :"quality_dlt_role" IN SCHEMA raw_smoke_staging GRANT SELECT ON TABLES TO :"quality_dbt_role";
