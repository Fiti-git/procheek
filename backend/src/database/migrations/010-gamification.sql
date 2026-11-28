-- 010-gamification.sql
-- Per-user learning gamification: XP, streak, badges. Idempotent.

CREATE TABLE IF NOT EXISTS learner_stats (
  user_id            UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  xp                 INT NOT NULL DEFAULT 0,
  streak_days        INT NOT NULL DEFAULT 0,
  last_active_date   DATE,
  lessons_completed  INT NOT NULL DEFAULT 0,
  badges             JSONB NOT NULL DEFAULT '[]',
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
