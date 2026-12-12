-- Several server processes on one database: what used to live in one process's memory.

-- Every running server process; a process whose heartbeat stops is taken out by the others.
CREATE TABLE IF NOT EXISTS server_nodes (
  id            uuid PRIMARY KEY,
  started_at    timestamptz NOT NULL DEFAULT now(),
  heartbeat_at  timestamptz NOT NULL DEFAULT now(),
  -- the same moment on the game clock: when the last process of a stopped cluster was last alive
  heartbeat_ms  bigint
);

-- Open WebSockets per player and process (a player is online while any live process has one).
CREATE TABLE IF NOT EXISTS player_sockets (
  player_id  uuid NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  node_id    uuid NOT NULL REFERENCES server_nodes(id) ON DELETE CASCADE,
  n          integer NOT NULL CHECK (n > 0),
  PRIMARY KEY (player_id, node_id)
);

-- Since when a player has been gone (game clock ms), for claiming a game against them.
CREATE TABLE IF NOT EXISTS player_away (
  player_id  uuid PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
  since_ms   bigint NOT NULL
);

-- The ranked pairing queue.
CREATE TABLE IF NOT EXISTS match_queue (
  player_id  uuid PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
  tc         text NOT NULL,
  since_ms   bigint NOT NULL
);

-- Who watches which match, through which process.
CREATE TABLE IF NOT EXISTS spectators (
  player_id  uuid PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
  match_id   uuid NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  node_id    uuid NOT NULL REFERENCES server_nodes(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS spectators_match_idx ON spectators (match_id);

-- Shared token buckets (session creation per IP, invite / watch code attempts per player).
-- The key is an HMAC of the IP or player id: no address is stored.
CREATE TABLE IF NOT EXISTS rate_buckets (
  key     bytea PRIMARY KEY,
  tokens  double precision NOT NULL,
  at_ms   bigint NOT NULL
);

-- When the player last sent a quick phrase (game clock ms).
ALTER TABLE players ADD COLUMN IF NOT EXISTS last_phrase_ms bigint;
