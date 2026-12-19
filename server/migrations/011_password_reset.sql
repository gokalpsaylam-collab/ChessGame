-- Self-service password reset: a 6-digit code mailed to the account's e-mail address.
-- Only an HMAC of the code is kept (with the server secret), for 15 minutes and 5 tries; one code per account.
CREATE TABLE IF NOT EXISTS password_resets (
  player_id  uuid PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
  code_hash  bytea NOT NULL,
  expires_at timestamptz NOT NULL,
  attempts   integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
