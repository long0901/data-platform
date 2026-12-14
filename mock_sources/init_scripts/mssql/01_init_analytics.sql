IF DB_ID('analytics') IS NULL CREATE DATABASE analytics;
GO
USE analytics;
GO
IF OBJECT_ID(N'dbo.user_entity_access', N'U') IS NOT NULL DROP TABLE dbo.user_entity_access;
IF OBJECT_ID(N'dbo.stores', N'U') IS NOT NULL DROP TABLE dbo.stores;
IF OBJECT_ID(N'dbo.customers', N'U') IS NOT NULL DROP TABLE dbo.customers;
GO
CREATE TABLE dbo.customers (
  customer_id NVARCHAR(24) PRIMARY KEY, full_name NVARCHAR(120) NOT NULL, email NVARCHAR(160) NOT NULL,
  city NVARCHAR(80) NOT NULL, customer_tier NVARCHAR(20) NOT NULL, registered_at DATETIME2 NOT NULL, updated_at DATETIME2 NOT NULL
);
CREATE TABLE dbo.stores (
  store_id NVARCHAR(24) PRIMARY KEY, store_name NVARCHAR(120) NOT NULL, city NVARCHAR(80) NOT NULL,
  region NVARCHAR(20) NOT NULL, entity_code NVARCHAR(24) NOT NULL, opened_at DATE NOT NULL, updated_at DATETIME2 NOT NULL
);
CREATE TABLE dbo.user_entity_access (
  access_id NVARCHAR(24) PRIMARY KEY, viewer_username NVARCHAR(80) NOT NULL, entity_code NVARCHAR(24) NOT NULL,
  is_active BIT NOT NULL, updated_at DATETIME2 NOT NULL
);
GO
DECLARE @n int = 1;
WHILE @n <= 200
BEGIN
 INSERT INTO dbo.customers VALUES (CONCAT('CUS-',FORMAT(@n,'0000')), CONCAT(N'Khách hàng ',@n), CONCAT('customer',@n,'@retail.vn'),
   CHOOSE(1+(@n%6),N'Hà Nội',N'Hải Phòng',N'Đà Nẵng',N'Hồ Chí Minh',N'Cần Thơ',N'Nha Trang'),
   CHOOSE(1+(@n%4),'standard','standard','vip','business'), DATEADD(day,-@n*3,'2026-06-01'), '2026-09-08 12:00:00');
 SET @n += 1;
END;
INSERT INTO dbo.stores VALUES
('STR-HN-01',N'Ba Đình Flagship',N'Hà Nội','north','VN_NORTH','2021-01-01','2026-08-30'),
('STR-HN-02',N'Cầu Giấy Store',N'Hà Nội','north','VN_NORTH','2022-03-01','2026-08-30'),
('STR-DN-01',N'Hải Châu Store',N'Đà Nẵng','central','VN_CENTRAL','2021-08-01','2026-08-30'),
('STR-HCM-01',N'Quận 1 Flagship',N'Hồ Chí Minh','south','VN_SOUTH','2020-11-01','2026-08-30'),
('STR-HCM-02',N'Thủ Đức Store',N'Hồ Chí Minh','south','VN_SOUTH','2023-02-01','2026-08-30'),
('STR-CT-01',N'Ninh Kiều Store',N'Cần Thơ','south','VN_SOUTH','2024-01-01','2026-08-30');
INSERT INTO dbo.user_entity_access VALUES
('ACC-001','north_analyst','VN_NORTH',1,'2026-08-30'),('ACC-002','central_analyst','VN_CENTRAL',1,'2026-08-30'),
('ACC-003','south_analyst','VN_SOUTH',1,'2026-08-30'),('ACC-004','executive','VN_NORTH',1,'2026-08-30'),
('ACC-005','executive','VN_CENTRAL',1,'2026-08-30'),('ACC-006','executive','VN_SOUTH',1,'2026-08-30');
GO
