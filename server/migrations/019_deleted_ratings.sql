-- A deleted player's rating goes too (server/accounts.ts deletePlayer); it was kept, without the name, before this version.
UPDATE players SET mmr = DEFAULT, peak_mmr = DEFAULT, rated_games = 0 WHERE deleted_at IS NOT NULL;
