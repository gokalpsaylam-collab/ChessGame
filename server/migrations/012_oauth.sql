-- Accounts are Google or Apple identities now: no e-mail/phone/password sign-in of our own.
-- The old password accounts stop being accounts (their sign-in is closed); their rows, names, games and saved
-- progress stay, and a device still signed in to one plays on as that player, as a guest, until it signs in
-- with Google or Apple (which then turns that player into the account). The old address columns are no
-- longer read; nothing is deleted here.

CREATE TABLE IF NOT EXISTS oauth_identities (
  provider    text NOT NULL CHECK (provider IN ('google', 'apple')),
  subject     text NOT NULL,                     -- the provider's stable user id ("sub")
  player_id   uuid NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  email       text,                              -- as the provider gave it (Apple may give a relay address)
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (provider, subject)
);
CREATE INDEX IF NOT EXISTS oauth_identities_player_idx ON oauth_identities (player_id);

-- one sign-in attempt: started by a device's session, finished by the provider's callback, read once by that session
CREATE TABLE IF NOT EXISTS oauth_states (
  id             uuid PRIMARY KEY,
  state_hash     bytea NOT NULL UNIQUE,          -- sha256 of the state sent to the provider
  provider       text NOT NULL,
  player_id      uuid NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  client         text NOT NULL,                  -- 'web' (a popup) or 'app' (the system browser)
  lang           text NOT NULL DEFAULT 'en',
  nonce          text NOT NULL,
  verifier       text NOT NULL,
  expires_ms     bigint NOT NULL,
  done           boolean NOT NULL DEFAULT false,
  result_player  uuid,
  created        boolean NOT NULL DEFAULT false,
  error          text
);

ALTER TABLE players DROP CONSTRAINT IF EXISTS players_account_shape;
UPDATE players SET account_at = NULL
  WHERE account_at IS NOT NULL AND NOT EXISTS (SELECT 1 FROM oauth_identities i WHERE i.player_id = players.id);
DROP TABLE IF EXISTS password_resets;
