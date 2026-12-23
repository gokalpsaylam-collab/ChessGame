-- Friends, and the sportsmanship stars opponents give each other after a game.

ALTER TABLE players ADD COLUMN IF NOT EXISTS title text;                              -- the rank the player shows (guests; an account's is in its save)
ALTER TABLE players ADD COLUMN IF NOT EXISTS friend_code text UNIQUE;                  -- made when first asked for
ALTER TABLE players ADD COLUMN IF NOT EXISTS presence_hidden boolean NOT NULL DEFAULT false;
-- kept with every new star: the mean over the players who gave stars (each counts once), how many they are,
-- and the board's order (the mean pulled toward 4 while few have voted)
ALTER TABLE players ADD COLUMN IF NOT EXISTS fair_score double precision;
ALTER TABLE players ADD COLUMN IF NOT EXISTS fair_votes integer NOT NULL DEFAULT 0;
ALTER TABLE players ADD COLUMN IF NOT EXISTS fair_weight double precision;
CREATE INDEX IF NOT EXISTS players_fair_idx ON players (fair_weight DESC) WHERE fair_weight IS NOT NULL;

-- one row per game and giver
CREATE TABLE IF NOT EXISTS opponent_ratings (
  match_id    uuid NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  rater_id    uuid NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  rated_id    uuid NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  stars       smallint NOT NULL CHECK (stars BETWEEN 1 AND 5),
  created_ms  bigint NOT NULL,
  PRIMARY KEY (match_id, rater_id),
  CHECK (rater_id <> rated_id)
);
CREATE INDEX IF NOT EXISTS opponent_ratings_rated_idx ON opponent_ratings (rated_id, rater_id);
CREATE INDEX IF NOT EXISTS opponent_ratings_rater_idx ON opponent_ratings (rater_id);

-- one row per pair (a_id < b_id): a request, a friendship, or a request that was declined
CREATE TABLE IF NOT EXISTS friendships (
  a_id          uuid NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  b_id          uuid NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  status        text NOT NULL CHECK (status IN ('pending', 'accepted', 'declined')),
  requested_by  uuid NOT NULL,
  updated_ms    bigint NOT NULL,
  PRIMARY KEY (a_id, b_id),
  CHECK (a_id < b_id)
);
CREATE INDEX IF NOT EXISTS friendships_b_idx ON friendships (b_id);
