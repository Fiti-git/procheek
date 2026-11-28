-- 012-ai-usage-log.sql
-- Audit trail of AI actions (coach questions, lesson generations). Idempotent.

CREATE TABLE IF NOT EXISTS ai_usage_log (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID,
  kind        TEXT NOT NULL,
  input       TEXT,
  summary     TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ai_usage_log_created ON ai_usage_log (created_at);
