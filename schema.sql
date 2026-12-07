-- Family Hub Pro schema for MySQL 5.7+ / MariaDB 10.3+ (InnoDB, utf8mb4).
-- Import this file once from cPanel → phpMyAdmin, with the family database selected.
-- Safe to re-import: existing rows are left in place (INSERT IGNORE).
--
-- There is no plaintext PIN in this file. pin_hash is password_hash() output.
-- After import, the first login must change each PIN before the rest of the app opens. See README.md.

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
  must_change_pin TINYINT NOT NULL DEFAULT 1,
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

-- Initial password_hash for all four roles. The first login must change the PIN.
-- Re-importing this file does not add columns to a table that already exists.
-- The API adds must_change_pin on the next request if it is missing.
INSERT IGNORE INTO users (id, pin_hash, fail_count, locked_until, name, tagline, avatar, nick, photo_id, must_change_pin, updated_at) VALUES
('dad', '$2y$10$gXSTpsD2ptcX5iVIRH/yxOanrM20IzR69YX2cvy/fdJV2IKZHs9QW', 0, NULL, '爸爸', '科技 & AI 爱好者 · 家庭大厨', '👨🏻', '', NULL, 1, UTC_TIMESTAMP()),
('mom', '$2y$10$gXSTpsD2ptcX5iVIRH/yxOanrM20IzR69YX2cvy/fdJV2IKZHs9QW', 0, NULL, '妈妈', 'AI 产品创业者 · 家庭总管', '👩🏻', '', NULL, 1, UTC_TIMESTAMP()),
('older', '$2y$10$gXSTpsD2ptcX5iVIRH/yxOanrM20IzR69YX2cvy/fdJV2IKZHs9QW', 0, NULL, '姐姐', '三年级 · 钢琴 & 啦啦操', '👧🏻', '', NULL, 1, UTC_TIMESTAMP()),
('younger', '$2y$10$gXSTpsD2ptcX5iVIRH/yxOanrM20IzR69YX2cvy/fdJV2IKZHs9QW', 0, NULL, '妹妹', '一年级 · 架子鼓小鼓手', '🧒🏻', '', NULL, 1, UTC_TIMESTAMP());

INSERT IGNORE INTO documents (id, revision, body, updated_at, updated_by) VALUES
(1, 1, '{}', UTC_TIMESTAMP(), NULL);

-- Parent news archive. Not part of the family document, so saves and wipes do not remove it.
-- The fetch job also creates these with CREATE TABLE IF NOT EXISTS. Re-importing does not delete rows.
-- Items older than 30 days are deleted by api/news_fetch.php.
CREATE TABLE IF NOT EXISTS news_items (
  id CHAR(32) NOT NULL,
  dedupe_key CHAR(64) NOT NULL,
  channel VARCHAR(16) NOT NULL,
  source VARCHAR(40) NOT NULL,
  title VARCHAR(200) NOT NULL,
  summary VARCHAR(400) NOT NULL,
  url VARCHAR(500) NOT NULL,
  published_at DATETIME NOT NULL,
  fetched_at DATETIME NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uniq_news_dedupe (dedupe_key),
  KEY idx_news_published (published_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS news_meta (
  id TINYINT UNSIGNED NOT NULL,
  finished_at DATETIME NULL,
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
