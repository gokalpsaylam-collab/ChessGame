-- In-app purchases. One row = one "civilization change" bought in the App Store: a right that is used once.
-- The store's transaction id is unique, so the same purchase sent again (a retry, another device) gives nothing twice.

CREATE TABLE IF NOT EXISTS purchases (
  id              bigserial PRIMARY KEY,
  store           text NOT NULL CHECK (store IN ('apple')),
  transaction_id  text NOT NULL,
  product         text NOT NULL,
  sandbox         boolean NOT NULL DEFAULT false,    -- TestFlight and App Review purchases (no money is taken)
  player_id       uuid REFERENCES players(id) ON DELETE SET NULL,
  bought_at       timestamptz NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  used_at         timestamptz,
  used_civ        text,
  refunded_at     timestamptz,
  UNIQUE (store, transaction_id)
);
CREATE INDEX IF NOT EXISTS purchases_player_idx ON purchases (player_id);
