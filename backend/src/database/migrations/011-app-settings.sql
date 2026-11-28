-- 011-app-settings.sql
-- Admin-managed integration keys (encrypted at rest). Idempotent.

CREATE TABLE IF NOT EXISTS app_settings (
  key              TEXT PRIMARY KEY,
  value_encrypted  TEXT,
  is_secret        BOOLEAN NOT NULL DEFAULT TRUE,
  updated_by       TEXT,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
