-- Retail OMS source: orders, items and payments. Re-created on each mock reset.
CREATE DATABASE IF NOT EXISTS analytics;
USE analytics;
CREATE USER IF NOT EXISTS 'dataplatform'@'%' IDENTIFIED BY '123456';
GRANT ALL PRIVILEGES ON analytics.* TO 'dataplatform'@'%';

DROP TABLE IF EXISTS order_payments;
DROP TABLE IF EXISTS order_items;
DROP TABLE IF EXISTS sales_orders;

CREATE TABLE sales_orders (
  order_id VARCHAR(24) PRIMARY KEY, customer_id VARCHAR(24) NOT NULL,
  store_id VARCHAR(24) NOT NULL, order_at DATETIME NOT NULL,
  status VARCHAR(20) NOT NULL, sales_channel VARCHAR(32) NOT NULL DEFAULT 'POS_Store',
  discount_amount DECIMAL(14,2) NOT NULL DEFAULT 0,
  shipping_fee DECIMAL(14,2) NOT NULL DEFAULT 0, created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL, KEY ix_orders_updated_at (updated_at), KEY ix_orders_customer (customer_id),
  KEY ix_orders_channel (sales_channel)
);
CREATE TABLE order_items (
  order_item_id VARCHAR(24) PRIMARY KEY, order_id VARCHAR(24) NOT NULL,
  product_id VARCHAR(24) NOT NULL, quantity INT NOT NULL, unit_price DECIMAL(14,2) NOT NULL,
  line_discount DECIMAL(14,2) NOT NULL DEFAULT 0, created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL, KEY ix_items_updated_at (updated_at), KEY ix_items_order (order_id)
);
CREATE TABLE order_payments (
  payment_id VARCHAR(24) PRIMARY KEY, order_id VARCHAR(24) NOT NULL,
  payment_method VARCHAR(24) NOT NULL, payment_status VARCHAR(20) NOT NULL,
  paid_amount DECIMAL(14,2) NOT NULL, paid_at DATETIME NULL, created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL, KEY ix_payments_updated_at (updated_at), KEY ix_payments_order (order_id)
);

DELIMITER //
CREATE PROCEDURE seed_retail_oms()
BEGIN
  DECLARE n INT DEFAULT 1;
  DECLARE v_order VARCHAR(24);
  DECLARE v_customer VARCHAR(24);
  DECLARE v_store VARCHAR(24);
  DECLARE v_at DATETIME;
  DECLARE v_channel VARCHAR(32);
  DECLARE v_status VARCHAR(20);
  DECLARE v_price DECIMAL(14,2);
  DECLARE v_qty1 INT;
  DECLARE v_disc1 DECIMAL(14,2);
  DECLARE v_ship DECIMAL(14,2);
  DECLARE v_has_item2 INT;
  DECLARE v_price2 DECIMAL(14,2);
  DECLARE v_gmv DECIMAL(14,2);
  DECLARE v_paid DECIMAL(14,2);

  WHILE n <= 1000 DO
    SET v_order = CONCAT('ORD-', LPAD(n, 5, '0'));
    SET v_customer = CONCAT('CUS-', LPAD(1 + MOD(n * 7, 200), 4, '0'));
    SET v_store = ELT(1 + MOD(n, 6), 'STR-HN-01','STR-HN-02','STR-DN-01','STR-HCM-01','STR-HCM-02','STR-CT-01');
    SET v_at = DATE_ADD('2026-06-01 08:00:00', INTERVAL n * 143 MINUTE);
    
    SET v_channel = CASE 
      WHEN MOD(n, 10) < 4 THEN 'POS_Store'
      WHEN MOD(n, 10) < 7 THEN 'Shopee'
      WHEN MOD(n, 10) < 9 THEN 'Ecom_Web'
      ELSE 'TikTok_Shop'
    END;

    SET v_status = IF(MOD(n, 17) = 0, 'cancelled', IF(MOD(n, 11) = 0, 'returned', 'completed'));
    SET v_price = 150000 + MOD(n * 137, 12) * 425000;
    SET v_qty1 = 1 + MOD(n, 3);
    SET v_disc1 = IF(MOD(n, 5) = 0, 50000, 0);
    SET v_ship = IF(MOD(n, 3) = 0, 30000, 0);
    SET v_has_item2 = IF(MOD(n, 4) = 0, 1, 0);
    SET v_price2 = ROUND(v_price * 0.45, 2);

    SET v_gmv = (v_qty1 * v_price - v_disc1) + IF(v_has_item2 = 1, v_price2, 0);
    SET v_paid = IF(v_status = 'cancelled', 0, v_gmv - v_disc1 + v_ship);

    INSERT INTO sales_orders VALUES (
      v_order, v_customer, v_store, v_at, v_status, v_channel,
      v_disc1, v_ship, v_at, DATE_ADD(v_at, INTERVAL 2 HOUR)
    );

    INSERT INTO order_items VALUES (
      CONCAT(v_order, '-01'), v_order, CONCAT('PRD-', LPAD(1 + MOD(n, 24), 3, '0')),
      v_qty1, v_price, v_disc1, v_at, DATE_ADD(v_at, INTERVAL 2 HOUR)
    );

    IF v_has_item2 = 1 THEN
      INSERT INTO order_items VALUES (
        CONCAT(v_order, '-02'), v_order, CONCAT('PRD-', LPAD(1 + MOD(n + 5, 24), 3, '0')),
        1, v_price2, 0, v_at, DATE_ADD(v_at, INTERVAL 2 HOUR)
      );
    END IF;

    INSERT INTO order_payments VALUES (
      CONCAT('PAY-', LPAD(n, 5, '0')), v_order,
      ELT(1 + MOD(n, 3), 'cod', 'credit_card', 'bank_transfer'),
      IF(v_status = 'cancelled', 'voided', 'paid'),
      v_paid,
      IF(v_status = 'cancelled', NULL, DATE_ADD(v_at, INTERVAL 1 HOUR)),
      v_at, DATE_ADD(v_at, INTERVAL 2 HOUR)
    );

    SET n = n + 1;
  END WHILE;
END //
DELIMITER ;
CALL seed_retail_oms();
DROP PROCEDURE seed_retail_oms;
