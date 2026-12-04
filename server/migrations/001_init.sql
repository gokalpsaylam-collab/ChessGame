-- Chess Civilizations online play: guest players, matches and the command log.
CREATE TABLE IF NOT EXISTS players (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token_hash    bytea NOT NULL UNIQUE,          -- sha256 of the session token; the token itself is never stored
  name          text NOT NULL,
  civ           text NOT NULL DEFAULT 'turkish',
  created_at    timestamptz NOT NULL DEFAULT now(),
  last_seen_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS matches (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind               text NOT NULL CHECK (kind IN ('invite', 'queue')),
  status             text NOT NULL CHECK (status IN ('open', 'pending', 'active', 'finished', 'cancelled')),
  invite_code_hash   bytea UNIQUE,              -- sha256 of the invite code; the code itself is never stored
  invite_expires_at  timestamptz,
  creator_id         uuid NOT NULL REFERENCES players(id),
  opponent_id        uuid REFERENCES players(id),
  color_pref         text NOT NULL DEFAULT 'random' CHECK (color_pref IN ('w', 'b', 'random')),
  white_id           uuid REFERENCES players(id),
  black_id           uuid REFERENCES players(id),
  tc_initial_ms      integer NOT NULL CHECK (tc_initial_ms > 0),
  tc_increment_ms    integer NOT NULL CHECK (tc_increment_ms >= 0),
  start_fen          text NOT NULL,
  moves              text[] NOT NULL DEFAULT '{}', -- UCI, replayed on restore (keeps repetition history)
  version            integer NOT NULL DEFAULT 0,
  clock_w_ms         integer NOT NULL,
  clock_b_ms         integer NOT NULL,
  turn_started_at    timestamptz,                -- when the side to move's clock started running
  ready_creator      boolean NOT NULL DEFAULT false,
  ready_opponent     boolean NOT NULL DEFAULT false,
  draw_offer_by      char(1) CHECK (draw_offer_by IN ('w', 'b')),
  result             text CHECK (result IN ('1-0', '0-1', '1/2-1/2')),
  reason             text,
  rematch_creator    boolean NOT NULL DEFAULT false,
  rematch_opponent   boolean NOT NULL DEFAULT false,
  rematch_of         uuid REFERENCES matches(id),
  next_match_id      uuid REFERENCES matches(id),
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  started_at         timestamptz,
  ended_at           timestamptz
);
CREATE INDEX IF NOT EXISTS matches_live_idx ON matches (status) WHERE status IN ('open', 'pending', 'active');
CREATE INDEX IF NOT EXISTS matches_creator_idx ON matches (creator_id);
CREATE INDEX IF NOT EXISTS matches_opponent_idx ON matches (opponent_id);

-- Idempotency: the response of every accepted command, keyed by the client's request id.
CREATE TABLE IF NOT EXISTS match_commands (
  player_id   uuid NOT NULL REFERENCES players(id),
  request_id  text NOT NULL,
  match_id    uuid REFERENCES matches(id),
  response    jsonb NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (player_id, request_id)
);
