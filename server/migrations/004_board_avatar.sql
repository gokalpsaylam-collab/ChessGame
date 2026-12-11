-- Leaderboard portraits: the avatar the player chose in the game (an id such as "turkish-2"), sent with the
-- session. Null until the player's game sends one; the board then shows the civilization's emblem.
ALTER TABLE players ADD COLUMN IF NOT EXISTS avatar text;
