-- Phase 1 accounts: an e-mail address OR a phone number (each used once) and a password; no codes.
-- The account's progress is kept on the server as one JSON document (server/cloudSave.ts).

ALTER TABLE players DROP CONSTRAINT IF EXISTS players_account_pair;
ALTER TABLE players DROP COLUMN IF EXISTS pending_phone;
ALTER TABLE players DROP COLUMN IF EXISTS pending_phone_until_ms;
ALTER TABLE players ADD COLUMN IF NOT EXISTS password_hash text;
-- accounts made with codes (development only) have no password: they become guests again
UPDATE players SET phone = NULL, email = NULL, account_at = NULL WHERE account_at IS NOT NULL AND password_hash IS NULL;
ALTER TABLE players ADD CONSTRAINT players_account_shape CHECK (
  (account_at IS NULL AND phone IS NULL AND email IS NULL AND password_hash IS NULL)
  OR (account_at IS NOT NULL AND password_hash IS NOT NULL AND (phone IS NOT NULL OR email IS NOT NULL))
);
DROP TABLE IF EXISTS auth_codes;

ALTER TABLE players ADD COLUMN IF NOT EXISTS cloud_save jsonb;
ALTER TABLE players ADD COLUMN IF NOT EXISTS cloud_saved_at timestamptz;
