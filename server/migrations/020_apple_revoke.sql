-- Deleting an account also ends the game's permission at Apple (App Store rule 5.1.1(v)): Apple's /auth/revoke wants the
-- refresh token it gave at sign-in. Kept encrypted (server/oauth.ts seal), only for this; identities from before have none
-- until their next sign-in.
ALTER TABLE oauth_identities ADD COLUMN IF NOT EXISTS refresh_token text;

-- Permissions still to be ended at Apple, without the player: a row goes when Apple confirmed it (retried every hour, 30 days at most).
CREATE TABLE IF NOT EXISTS oauth_revocations (
  id          bigserial PRIMARY KEY,
  token       text NOT NULL,                     -- encrypted, as in oauth_identities
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- The app shows the provider's page in a sheet of its own (iOS): the return goes straight to the app's link, which closes it.
ALTER TABLE oauth_states ADD COLUMN IF NOT EXISTS sheet boolean NOT NULL DEFAULT false;
