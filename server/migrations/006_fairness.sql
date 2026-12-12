-- Lag compensation: how much of each side's per-game compensation budget is used (ms).
ALTER TABLE matches ADD COLUMN IF NOT EXISTS lag_used_w_ms integer NOT NULL DEFAULT 0;
ALTER TABLE matches ADD COLUMN IF NOT EXISTS lag_used_b_ms integer NOT NULL DEFAULT 0;
