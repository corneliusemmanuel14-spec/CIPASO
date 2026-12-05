-- CIPASO database schema (MySQL 5.7+/8, MariaDB 10.3+).
-- The server runs this automatically on start (every statement is IF NOT EXISTS),
-- so you only need to create the empty database and a user. You can also run it by hand:
--   mysql -u root -p cipaso < schema.sql

CREATE TABLE IF NOT EXISTS meta (
  k VARCHAR(60) NOT NULL PRIMARY KEY,
  v TEXT NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS settings (
  k VARCHAR(60) NOT NULL PRIMARY KEY,
  v MEDIUMTEXT NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS categories (
  name VARCHAR(40) NOT NULL PRIMARY KEY,
  position INT NOT NULL DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS menu_items (
  id VARCHAR(40) NOT NULL PRIMARY KEY,
  name VARCHAR(80) NOT NULL,
  description VARCHAR(220) NOT NULL DEFAULT '',
  price INT UNSIGNED NOT NULL,
  category VARCHAR(40) NOT NULL,
  image VARCHAR(500) NOT NULL DEFAULT '',
  available TINYINT(1) NOT NULL DEFAULT 1,
  featured TINYINT(1) NOT NULL DEFAULT 0,
  available_from CHAR(5) NOT NULL DEFAULT '',
  available_to CHAR(5) NOT NULL DEFAULT '',
  position INT NOT NULL DEFAULT 0,
  KEY idx_menu_category (category)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS gallery (
  id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  url VARCHAR(500) NOT NULL,
  position INT NOT NULL DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Images uploaded from the admin dashboard (dish and gallery photos).
CREATE TABLE IF NOT EXISTS uploads (
  id VARCHAR(40) NOT NULL PRIMARY KEY,
  mime VARCHAR(40) NOT NULL,
  data MEDIUMBLOB NOT NULL,
  created_at BIGINT NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS orders (
  reference VARCHAR(20) NOT NULL PRIMARY KEY,
  name VARCHAR(80) NOT NULL,
  phone VARCHAR(20) NOT NULL,
  email VARCHAR(120) NOT NULL DEFAULT '',
  order_type VARCHAR(12) NOT NULL,
  arrival_date CHAR(10) NOT NULL,
  arrival_time CHAR(5) NOT NULL,
  arrival_at BIGINT NOT NULL,
  reserve_table TINYINT(1) NOT NULL DEFAULT 0,
  party_size INT NOT NULL DEFAULT 0,
  note VARCHAR(300) NOT NULL DEFAULT '',
  total INT UNSIGNED NOT NULL,
  status VARCHAR(20) NOT NULL,
  reject_reason VARCHAR(200) NOT NULL DEFAULT '',
  confirmation_code VARCHAR(16) NULL,
  confirmed_at BIGINT NULL,
  created_at BIGINT NOT NULL,
  UNIQUE KEY uq_orders_code (confirmation_code),
  KEY idx_orders_status (status),
  KEY idx_orders_phone (phone),
  KEY idx_orders_arrival (arrival_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Menu name and price are copied here when the order is placed, so changing
-- or deleting a dish later never alters an old order.
CREATE TABLE IF NOT EXISTS order_items (
  id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  reference VARCHAR(20) NOT NULL,
  item_id VARCHAR(40) NOT NULL,
  name VARCHAR(80) NOT NULL,
  price INT UNSIGNED NOT NULL,
  qty INT UNSIGNED NOT NULL,
  KEY idx_items_ref (reference),
  CONSTRAINT fk_items_order FOREIGN KEY (reference) REFERENCES orders (reference) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Payment receipts customers upload. The file itself lives in the data column.
CREATE TABLE IF NOT EXISTS receipts (
  id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  reference VARCHAR(20) NOT NULL,
  mime VARCHAR(40) NOT NULL,
  data MEDIUMBLOB NOT NULL,
  payer_name VARCHAR(80) NOT NULL DEFAULT '',
  bank_used VARCHAR(60) NOT NULL DEFAULT '',
  uploaded_at BIGINT NOT NULL,
  KEY idx_receipts_ref (reference),
  CONSTRAINT fk_receipts_order FOREIGN KEY (reference) REFERENCES orders (reference) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS order_history (
  id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  reference VARCHAR(20) NOT NULL,
  status VARCHAR(20) NOT NULL,
  note VARCHAR(250) NOT NULL DEFAULT '',
  at BIGINT NOT NULL,
  KEY idx_hist_ref (reference),
  CONSTRAINT fk_hist_order FOREIGN KEY (reference) REFERENCES orders (reference) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
