-- 013-ai-cost-and-course-rules.sql
-- Adds cost/token tracking to the AI usage log and per-course AI rules.
-- Idempotent.

ALTER TABLE ai_usage_log
  ADD COLUMN IF NOT EXISTS course_id     UUID,
  ADD COLUMN IF NOT EXISTS input_tokens  INT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS output_tokens INT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS est_cost_usd  NUMERIC(12,6) NOT NULL DEFAULT 0;

ALTER TABLE courses
  ADD COLUMN IF NOT EXISTS ai_rules TEXT;
