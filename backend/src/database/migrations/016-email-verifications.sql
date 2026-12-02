-- One-time email-verification tokens. Verifying unlocks DC-3 download for
-- guest-checkout / self-signup accounts (users.is_verified).

CREATE TABLE IF NOT EXISTS email_verifications (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    UUID NOT NULL,
  token_hash TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at    TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS email_verifications_token_hash_key
  ON email_verifications (token_hash);

CREATE INDEX IF NOT EXISTS email_verifications_user_id_idx
  ON email_verifications (user_id);
