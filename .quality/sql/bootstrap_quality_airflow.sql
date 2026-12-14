\connect :"quality_airflow_db"

GRANT ALL ON DATABASE :"quality_airflow_db" TO :"quality_airflow_role";
GRANT ALL ON SCHEMA public TO :"quality_airflow_role";
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO :"quality_airflow_role";
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO :"quality_airflow_role";
