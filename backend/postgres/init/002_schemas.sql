\connect dwh

CREATE SCHEMA IF NOT EXISTS raw          AUTHORIZATION dlt_user;
-- dlt dùng schema tạm này khi thực hiện merge; vẫn thuộc ingestion layer.
CREATE SCHEMA IF NOT EXISTS raw_staging  AUTHORIZATION dlt_user;

-- Smoke test (Test Run trên UI / dag_run.conf {"test": true}): source compiled chạy với
-- dataset_name="raw_smoke" để KHÔNG chạm dữ liệu thật ở raw.
-- Phải tạo sẵn ở đây vì dlt_user KHÔNG có quyền CREATE trên database dwh (đúng chủ ý
-- least-privilege, mục 9) nên dlt không tự tạo được dataset mới. Trước khi có 2 dòng này,
-- mọi lần bấm "Test Run" đều fail: InsufficientPrivilege "permission denied for database
-- dwh" -> dlt SchemaUpdateTerminalError, và schema raw_smoke chưa bao giờ tồn tại.
CREATE SCHEMA IF NOT EXISTS raw_smoke         AUTHORIZATION dlt_user;
-- dlt cần dataset staging riêng khi write_disposition=merge
CREATE SCHEMA IF NOT EXISTS raw_smoke_staging AUTHORIZATION dlt_user;
CREATE SCHEMA IF NOT EXISTS staging      AUTHORIZATION dbt_user;
CREATE SCHEMA IF NOT EXISTS dwh          AUTHORIZATION dbt_user;
CREATE SCHEMA IF NOT EXISTS mart         AUTHORIZATION dbt_user;

-- dbt_user nhìn được raw để transform (bảng raw do dlt_user tạo -> FOR ROLE dlt_user)
GRANT USAGE ON SCHEMA raw TO dbt_user;
ALTER DEFAULT PRIVILEGES FOR ROLE dlt_user IN SCHEMA raw GRANT SELECT ON TABLES TO dbt_user;

-- bi_user đọc mart (read-only serving cho Power BI, bảng mart do dbt_user tạo -> FOR ROLE dbt_user)
GRANT USAGE ON SCHEMA mart TO bi_user;
ALTER DEFAULT PRIVILEGES FOR ROLE dbt_user IN SCHEMA mart GRANT SELECT ON TABLES TO bi_user;
