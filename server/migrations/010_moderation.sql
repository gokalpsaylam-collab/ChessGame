-- Moderation (App Store guideline 1.2): the operator can ban a player and lock an offensive name.
-- A banned player's sessions stay (so the device cannot just start over as the same player) but every
-- online request answers `banned`; signing out, the data export and deleting the account still work.
ALTER TABLE players ADD COLUMN IF NOT EXISTS banned_at timestamptz;
-- set when the operator replaced the name: the player's own renames are ignored from then on
ALTER TABLE players ADD COLUMN IF NOT EXISTS name_locked boolean NOT NULL DEFAULT false;
