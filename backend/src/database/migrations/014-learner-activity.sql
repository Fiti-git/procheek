-- 014-learner-activity.sql
-- Daily activity log powering the study-streak calendar. Idempotent.

CREATE TABLE IF NOT EXISTS learner_activity (
  id       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id  UUID NOT NULL,
  day      DATE NOT NULL,
  actions  INT NOT NULL DEFAULT 0
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_learner_activity_user_day
  ON learner_activity (user_id, day);
