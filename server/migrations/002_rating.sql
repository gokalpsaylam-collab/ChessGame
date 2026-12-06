-- Ranked play: every player's rating (Elo), the highest rating reached and the number of rated games.
-- Matches from the ranked queue are rated; the rating change of both players is stored on the match,
-- written in the same transaction that finishes it.
ALTER TABLE players ADD COLUMN IF NOT EXISTS mmr integer NOT NULL DEFAULT 1000;
ALTER TABLE players ADD COLUMN IF NOT EXISTS peak_mmr integer NOT NULL DEFAULT 1000;
ALTER TABLE players ADD COLUMN IF NOT EXISTS rated_games integer NOT NULL DEFAULT 0;
ALTER TABLE matches ADD COLUMN IF NOT EXISTS rated boolean NOT NULL DEFAULT false;
-- {"w":{"before":1000,"after":1020},"b":{...}} or {"aborted":true}; null until a rated match ends
ALTER TABLE matches ADD COLUMN IF NOT EXISTS rating jsonb;
