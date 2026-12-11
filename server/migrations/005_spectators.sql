-- Spectators: each match has a watch code (its hash is stored, like the invite code; the code itself is
-- derived from the match id with the server secret). Either player can close the match to spectators.
ALTER TABLE matches ADD COLUMN IF NOT EXISTS watch_code_hash bytea;
ALTER TABLE matches ADD COLUMN IF NOT EXISTS watch_closed_creator boolean NOT NULL DEFAULT false;
ALTER TABLE matches ADD COLUMN IF NOT EXISTS watch_closed_opponent boolean NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS matches_watch_code ON matches (watch_code_hash) WHERE watch_code_hash IS NOT NULL;
