\connect dwh

GRANT CREATE ON DATABASE dwh TO platform_user;
GRANT dlt_user TO platform_user;
GRANT dbt_user TO platform_user;
ALTER SCHEMA public OWNER TO platform_user;

-- Bảng do platform_user tạo qua UI vẫn phải theo đúng luồng quyền phân tầng:
ALTER DEFAULT PRIVILEGES FOR ROLE platform_user IN SCHEMA raw GRANT SELECT ON TABLES TO dbt_user;
ALTER DEFAULT PRIVILEGES FOR ROLE platform_user IN SCHEMA mart GRANT SELECT ON TABLES TO bi_user;
