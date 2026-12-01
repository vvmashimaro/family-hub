-- Family Hub Pro schema for MySQL 5.7+ / MariaDB 10.3+ (InnoDB, utf8mb4).
-- Import this file once from cPanel → phpMyAdmin, with the family database selected.
-- Safe to re-import: existing rows are left in place (INSERT IGNORE).
--
-- There is no plaintext PIN in this file. pin_hash is password_hash() output.
-- After import, log in and change each PIN in 设置. See README.md → 部署.

SET NAMES utf8mb4;
SET time_zone = '+00:00';

CREATE TABLE IF NOT EXISTS users (
  id VARCHAR(16) NOT NULL,
  pin_hash VARCHAR(255) NOT NULL,
  fail_count INT NOT NULL DEFAULT 0,
  locked_until DATETIME NULL,
  name VARCHAR(32) NOT NULL,
  tagline VARCHAR(80) NOT NULL DEFAULT '',
  avatar VARCHAR(64) NOT NULL,
  nick VARCHAR(32) NOT NULL DEFAULT '',
  photo_id CHAR(32) NULL,
  updated_at DATETIME NOT NULL,
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS sessions (
  token_hash CHAR(64) NOT NULL,
  user_id VARCHAR(16) NOT NULL,
  created_at DATETIME NOT NULL,
  expires_at DATETIME NOT NULL,
  last_seen DATETIME NOT NULL,
  ip VARCHAR(64) NOT NULL DEFAULT '',
  PRIMARY KEY (token_hash),
  KEY idx_sessions_user (user_id),
  KEY idx_sessions_exp (expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS login_attempts (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id VARCHAR(16) NOT NULL DEFAULT '',
  ip VARCHAR(64) NOT NULL DEFAULT '',
  ok TINYINT NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL,
  PRIMARY KEY (id),
  KEY idx_attempts_user (user_id, created_at),
  KEY idx_attempts_ip (ip, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- One family document. revision increments on every successful write.
CREATE TABLE IF NOT EXISTS documents (
  id TINYINT UNSIGNED NOT NULL,
  revision INT UNSIGNED NOT NULL,
  body LONGTEXT NOT NULL,
  updated_at DATETIME NOT NULL,
  updated_by VARCHAR(16) NULL,
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS files (
  id CHAR(32) NOT NULL,
  kind VARCHAR(16) NOT NULL,
  ref_id VARCHAR(64) NOT NULL DEFAULT '',
  filename VARCHAR(255) NOT NULL,
  mime VARCHAR(127) NOT NULL,
  size INT UNSIGNED NOT NULL,
  created_at DATETIME NOT NULL,
  created_by VARCHAR(16) NOT NULL,
  PRIMARY KEY (id),
  KEY idx_files_kind_ref (kind, ref_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Initial password_hash for all four roles. Change the PIN in the app after the first login.
INSERT IGNORE INTO users (id, pin_hash, fail_count, locked_until, name, tagline, avatar, nick, photo_id, updated_at) VALUES
('dad', '$2y$10$gXSTpsD2ptcX5iVIRH/yxOanrM20IzR69YX2cvy/fdJV2IKZHs9QW', 0, NULL, '爸爸', '科技 & AI 爱好者 · 家庭大厨', '👨🏻', '', NULL, UTC_TIMESTAMP()),
('mom', '$2y$10$gXSTpsD2ptcX5iVIRH/yxOanrM20IzR69YX2cvy/fdJV2IKZHs9QW', 0, NULL, '妈妈', 'AI 产品创业者 · 家庭总管', '👩🏻', '', NULL, UTC_TIMESTAMP()),
('older', '$2y$10$gXSTpsD2ptcX5iVIRH/yxOanrM20IzR69YX2cvy/fdJV2IKZHs9QW', 0, NULL, '姐姐', '三年级 · 钢琴 & 啦啦操', '👧🏻', '', NULL, UTC_TIMESTAMP()),
('younger', '$2y$10$gXSTpsD2ptcX5iVIRH/yxOanrM20IzR69YX2cvy/fdJV2IKZHs9QW', 0, NULL, '妹妹', '一年级 · 架子鼓小鼓手', '🧒🏻', '', NULL, UTC_TIMESTAMP());

INSERT IGNORE INTO documents (id, revision, body, updated_at, updated_by) VALUES
(1, 1, '{}', UTC_TIMESTAMP(), NULL);
