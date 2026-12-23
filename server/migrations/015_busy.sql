-- "Busy": friends still see the player online and may watch, but cannot call them to a room.
ALTER TABLE players ADD COLUMN IF NOT EXISTS presence_busy boolean NOT NULL DEFAULT false;
