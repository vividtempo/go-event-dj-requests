-- Run only against the SONG REQUEST app database. Additive; safe to rerun.
CREATE TABLE IF NOT EXISTS guest_event_visits (
 event_id BIGINT UNSIGNED NOT NULL,
 guest_key CHAR(64) NOT NULL,
 first_seen BIGINT UNSIGNED NOT NULL,
 last_seen BIGINT UNSIGNED NOT NULL,
 table_tent TINYINT NOT NULL DEFAULT 0,
 tip_opened TINYINT NOT NULL DEFAULT 0,
 PRIMARY KEY(event_id,guest_key),
 CONSTRAINT fk_visit_event FOREIGN KEY(event_id) REFERENCES events(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE IF NOT EXISTS tips (
 id CHAR(32) PRIMARY KEY,
 event_id BIGINT UNSIGNED NOT NULL,
 guest_key CHAR(64) NOT NULL,
 attempt_key CHAR(32) NOT NULL,
 request_id BIGINT UNSIGNED NULL,
 guest_name VARCHAR(80) NOT NULL DEFAULT '',
 amount INT UNSIGNED NOT NULL,
 currency CHAR(3) NOT NULL DEFAULT 'usd',
 status VARCHAR(24) NOT NULL DEFAULT 'created',
 checkout_session VARCHAR(255) NULL UNIQUE,
 payment_intent VARCHAR(255) NULL UNIQUE,
 refunded_amount INT UNSIGNED NOT NULL DEFAULT 0,
 dispute_status VARCHAR(40) NOT NULL DEFAULT '',
 created_at BIGINT UNSIGNED NOT NULL,
 paid_at BIGINT UNSIGNED NULL,
 UNIQUE KEY uniq_tip_attempt(event_id,guest_key,attempt_key),
 INDEX idx_tip_event(event_id,paid_at),
 CONSTRAINT fk_tip_event FOREIGN KEY(event_id) REFERENCES events(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE IF NOT EXISTS stripe_webhook_events (
 id VARCHAR(255) PRIMARY KEY,
 processed_at BIGINT UNSIGNED NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
