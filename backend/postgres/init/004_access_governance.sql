-- 004_access_governance.sql
-- Cấp quyền quản trị roles an toàn cho platform_user mà không cần superuser

-- 1. Cho phép platform_user tạo/sửa/khoá roles
ALTER ROLE platform_user CREATEROLE;

-- 2. Cho phép platform_user gán bi_user (Read-only Mart) cho người dùng mới
GRANT bi_user TO platform_user WITH ADMIN OPTION;

-- 3. Cho phép platform_user huỷ session/query của các user khác qua pg_terminate_backend
GRANT pg_signal_backend TO platform_user;
