-- Account verification flag.
-- Guest-checkout and public self-signup accounts start unverified; verification
-- (email confirmation) is required before the DC-3 certificate can be downloaded
-- from the learner's own dashboard. Public certificate verification by folio/code
-- is unaffected (that stays open, per STPS verification needs).

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS is_verified BOOLEAN NOT NULL DEFAULT FALSE;

-- Everyone who already exists at the time this runs is treated as verified, so
-- the new gate never retroactively blocks existing learners or seeded accounts.
UPDATE users SET is_verified = TRUE WHERE is_verified = FALSE;
