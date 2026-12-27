-- One account may be reached with Google and with Apple: an identity with the same proven address joins the account that
-- has it, and a signed-in player can connect the other one (also when it already has an account of its own: the two are joined).
CREATE INDEX IF NOT EXISTS oauth_identities_email_idx ON oauth_identities (email) WHERE email IS NOT NULL;
ALTER TABLE oauth_states ADD COLUMN IF NOT EXISTS link boolean NOT NULL DEFAULT false;   -- started by a signed-in player
ALTER TABLE oauth_states ADD COLUMN IF NOT EXISTS other_player uuid;                      -- the account that already has the identity

-- The account's profile was reset by the player: a device that still has the progress from before it must not bring it back.
ALTER TABLE players ADD COLUMN IF NOT EXISTS save_restarted boolean NOT NULL DEFAULT false;

-- When every player was removed (npm run reset-players): devices drop the progress they kept from before it.
CREATE TABLE IF NOT EXISTS resets (
  at       timestamptz PRIMARY KEY DEFAULT now(),
  players  integer NOT NULL,
  accounts integer NOT NULL
);
