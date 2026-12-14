-- ==============================================================================
-- MySQL Fixture Seed for Local Quality Gate Dataflow Test
-- ==============================================================================
CREATE DATABASE IF NOT EXISTS orders_db;
USE orders_db;

CREATE TABLE IF NOT EXISTS customers (
    customer_id INT PRIMARY KEY AUTO_INCREMENT,
    full_name VARCHAR(150) NOT NULL,
    country_code VARCHAR(10) NOT NULL,
    created_at DATETIME NOT NULL,
    updated_at DATETIME NOT NULL
);

CREATE TABLE IF NOT EXISTS orders (
    order_id INT PRIMARY KEY AUTO_INCREMENT,
    customer_id INT NOT NULL,
    amount DECIMAL(14, 2) NOT NULL,
    status VARCHAR(50) NOT NULL,
    ordered_at DATETIME NOT NULL,
    updated_at DATETIME NOT NULL,
    INDEX idx_orders_customer (customer_id),
    INDEX idx_orders_updated (updated_at)
);

-- Seed 8 Initial Customers
INSERT INTO customers (customer_id, full_name, country_code, created_at, updated_at) VALUES
(1, 'Nguyen Van An', 'VN', '2026-08-01 08:00:00', '2026-08-01 08:00:00'),
(2, 'Tran Thi Binh', 'VN', '2026-08-01 08:30:00', '2026-08-01 08:30:00'),
(3, 'Le Hoang Cuong', 'VN', '2026-08-02 09:00:00', '2026-08-02 09:00:00'),
(4, 'John Doe', 'US', '2026-08-02 10:00:00', '2026-08-02 10:00:00'),
(5, 'Jane Smith', 'US', '2026-08-03 11:00:00', '2026-08-03 11:00:00'),
(6, 'Michael Jordan', 'US', '2026-08-03 14:00:00', '2026-08-03 14:00:00'),
(7, 'Kenji Sato', 'JP', '2026-08-04 09:00:00', '2026-08-04 09:00:00'),
(8, 'Yuki Tanaka', 'JP', '2026-08-04 10:00:00', '2026-08-04 10:00:00')
ON DUPLICATE KEY UPDATE full_name=VALUES(full_name), updated_at=VALUES(updated_at);

-- Seed 20 Initial Orders
INSERT INTO orders (order_id, customer_id, amount, status, ordered_at, updated_at) VALUES
(1, 1, 10.00, 'completed', '2026-08-10 09:00:00', '2026-08-10 09:00:00'),
(2, 1, 30.00, 'completed', '2026-08-10 14:30:00', '2026-08-10 14:30:00'),
(3, 2, 80.00, 'completed', '2026-08-11 10:15:00', '2026-08-11 10:15:00'),
(4, 2, 20.00, 'completed', '2026-08-11 16:20:00', '2026-08-11 16:20:00'),
(5, 3, 100.00, 'completed', '2026-08-12 08:45:00', '2026-08-12 08:45:00'),
(6, 4, 25.00, 'completed', '2026-08-12 11:00:00', '2026-08-12 11:00:00'),
(7, 4, 45.00, 'completed', '2026-08-12 15:30:00', '2026-08-12 15:30:00'),
(8, 5, 15.00, 'completed', '2026-08-13 09:10:00', '2026-08-13 09:10:00'),
(9, 5, 60.00, 'completed', '2026-08-13 13:40:00', '2026-08-13 13:40:00'),
(10, 6, 120.00, 'completed', '2026-08-13 17:00:00', '2026-08-13 17:00:00'),
(11, 7, 35.00, 'completed', '2026-08-14 08:30:00', '2026-08-14 08:30:00'),
(12, 7, 75.00, 'completed', '2026-08-14 11:15:00', '2026-08-14 11:15:00'),
(13, 8, 40.00, 'completed', '2026-08-14 14:00:00', '2026-08-14 14:00:00'),
(14, 8, 55.00, 'completed', '2026-08-14 18:20:00', '2026-08-14 18:20:00'),
(15, 1, 65.00, 'completed', '2026-08-15 09:00:00', '2026-08-15 09:00:00'),
(16, 2, 45.00, 'completed', '2026-08-15 10:30:00', '2026-08-15 10:30:00'),
(17, 3, 35.00, 'completed', '2026-08-15 14:15:00', '2026-08-15 14:15:00'),
(18, 4, 40.00, 'completed', '2026-08-15 16:45:00', '2026-08-15 16:45:00'),
(19, 6, 80.00, 'completed', '2026-08-16 09:30:00', '2026-08-16 09:30:00'),
(20, 7, 70.00, 'completed', '2026-08-16 11:00:00', '2026-08-16 11:00:00')
ON DUPLICATE KEY UPDATE amount=VALUES(amount), updated_at=VALUES(updated_at);
