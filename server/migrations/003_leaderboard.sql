-- Main-menu leaderboards: the top ten by rating (players with rated games) and by achievement points.
-- Achievement points are earned in the game itself and reported by the player's own session.
ALTER TABLE players ADD COLUMN IF NOT EXISTS ach_points integer NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS players_rank_board ON players (mmr DESC, rated_games DESC) WHERE rated_games > 0;
CREATE INDEX IF NOT EXISTS players_ach_board ON players (ach_points DESC) WHERE ach_points > 0;
