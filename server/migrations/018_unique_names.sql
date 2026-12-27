-- A name belongs to one account: the form of the name that is compared (server/names.ts nameKey), empty for guests.
ALTER TABLE players ADD COLUMN IF NOT EXISTS name_key text;
CREATE UNIQUE INDEX IF NOT EXISTS players_name_key_idx ON players (name_key) WHERE name_key IS NOT NULL;
-- The wanted name was somebody else's when the account was made: it has a free one for now, and may choose its own once.
ALTER TABLE players ADD COLUMN IF NOT EXISTS name_open boolean NOT NULL DEFAULT false;
