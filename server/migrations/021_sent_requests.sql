-- A player sees the friend requests they sent and may take one back. One that was declined still looks sent for its
-- 30 days; taking it back only hides it, so the other player is not asked again sooner.
ALTER TABLE friendships ADD COLUMN IF NOT EXISTS taken_back boolean NOT NULL DEFAULT false;
