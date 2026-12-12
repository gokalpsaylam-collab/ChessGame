-- Accounts: a phone number (one account per number) and one e-mail address per account, both
-- proven with a one-time code. A player may have several sessions (one per device).

CREATE TABLE IF NOT EXISTS sessions (
  token_hash    bytea PRIMARY KEY,                 -- sha256 of the session token; the token itself is never stored
  player_id     uuid NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  created_at    timestamptz NOT NULL DEFAULT now(),
  last_seen_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sessions_player_idx ON sessions (player_id);
INSERT INTO sessions (token_hash, player_id, created_at, last_seen_at)
  SELECT token_hash, id, created_at, last_seen_at FROM players ON CONFLICT DO NOTHING;
ALTER TABLE players DROP COLUMN IF EXISTS token_hash;

ALTER TABLE players ADD COLUMN IF NOT EXISTS phone text;          -- E.164, e.g. +905321234567
ALTER TABLE players ADD COLUMN IF NOT EXISTS email text;          -- lower case
ALTER TABLE players ADD COLUMN IF NOT EXISTS account_at timestamptz;
ALTER TABLE players ADD COLUMN IF NOT EXISTS deleted_at timestamptz;
-- signing up: the phone was proven, the e-mail is next (bound to this player, for a short while)
ALTER TABLE players ADD COLUMN IF NOT EXISTS pending_phone text;
ALTER TABLE players ADD COLUMN IF NOT EXISTS pending_phone_until_ms bigint;
CREATE UNIQUE INDEX IF NOT EXISTS players_phone_key ON players (phone) WHERE phone IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS players_email_key ON players (email) WHERE email IS NOT NULL;
ALTER TABLE players ADD CONSTRAINT players_account_pair CHECK ((phone IS NULL) = (email IS NULL) AND (phone IS NULL) = (account_at IS NULL));

-- one live code per channel, address and purpose; only a keyed hash of the code is kept
CREATE TABLE IF NOT EXISTS auth_codes (
  channel        text NOT NULL CHECK (channel IN ('sms', 'email')),
  dest           text NOT NULL,
  purpose        text NOT NULL CHECK (purpose IN ('login', 'signup', 'change', 'delete')),
  player_id      uuid NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  code_hash      bytea NOT NULL,
  expires_ms     bigint NOT NULL,
  attempts       integer NOT NULL DEFAULT 0,
  sent_ms        bigint NOT NULL,
  window_ms      bigint NOT NULL,                  -- start of the hour the send count below covers
  sends          integer NOT NULL DEFAULT 1,
  PRIMARY KEY (channel, dest, purpose)
);

-- the match archive: after the retention period the moves go, the result (and rating) stays for the records
ALTER TABLE matches ADD COLUMN IF NOT EXISTS archive_purged boolean NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS matches_white_ended_idx ON matches (white_id, ended_at DESC) WHERE status = 'finished';
CREATE INDEX IF NOT EXISTS matches_black_ended_idx ON matches (black_id, ended_at DESC) WHERE status = 'finished';

CREATE TABLE IF NOT EXISTS blocks (
  player_id   uuid NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  blocked_id  uuid NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (player_id, blocked_id),
  CHECK (player_id <> blocked_id)
);
CREATE INDEX IF NOT EXISTS blocks_blocked_idx ON blocks (blocked_id);

CREATE TABLE IF NOT EXISTS reports (
  id           bigserial PRIMARY KEY,
  reporter_id  uuid NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  reported_id  uuid NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  match_id     uuid NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  reason       text NOT NULL CHECK (reason IN ('cheating', 'abuse', 'name', 'other')),
  created_at   timestamptz NOT NULL DEFAULT now(),
  handled_at   timestamptz,
  UNIQUE (reporter_id, reported_id, match_id)
);
CREATE INDEX IF NOT EXISTS reports_open_idx ON reports (reported_id) WHERE handled_at IS NULL;
