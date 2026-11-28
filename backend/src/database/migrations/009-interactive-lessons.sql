-- 009-interactive-lessons.sql
-- Interactive lesson blocks, per-block completion tracking, and AI Coach history.
-- All statements idempotent.

-- Ordered content blocks inside a course module.
CREATE TABLE IF NOT EXISTS module_blocks (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  module_id     UUID NOT NULL REFERENCES course_modules(id) ON DELETE CASCADE,
  position      INT  NOT NULL,
  block_type    TEXT NOT NULL CHECK (block_type IN
                  ('text','reveal_card','hotspot','question','image','video','callout')),
  narration_es  TEXT,
  payload       JSONB NOT NULL,
  required      BOOLEAN NOT NULL DEFAULT TRUE
);
CREATE INDEX IF NOT EXISTS idx_module_blocks_module_pos
  ON module_blocks(module_id, position);

-- Per-enrollment, per-block completion. One row per (enrollment, block).
CREATE TABLE IF NOT EXISTS block_completions (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  enrollment_id  UUID NOT NULL REFERENCES enrollments(id) ON DELETE CASCADE,
  block_id       UUID NOT NULL REFERENCES module_blocks(id) ON DELETE CASCADE,
  module_id      UUID NOT NULL REFERENCES course_modules(id) ON DELETE CASCADE,
  result         JSONB,
  completed_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_block_completions_unique
  ON block_completions(enrollment_id, block_id);
CREATE INDEX IF NOT EXISTS idx_block_completions_module
  ON block_completions(enrollment_id, module_id);

-- AI Coach conversation history, scoped per user per module.
CREATE TABLE IF NOT EXISTS ai_coach_messages (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  module_id   UUID NOT NULL REFERENCES course_modules(id) ON DELETE CASCADE,
  course_id   UUID NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  role        TEXT NOT NULL CHECK (role IN ('user','assistant','system')),
  content     TEXT NOT NULL,
  usage       JSONB,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_ai_coach_messages_scope
  ON ai_coach_messages(user_id, module_id, created_at);
