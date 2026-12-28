/**
 * Removes every player from the live database, so everybody starts anew: accounts and guests, their progress, ratings,
 * games, friends, stars, blocks, reports, bans and sessions. For the owner of the server only; it cannot be undone without a backup.
 *
 *   DATABASE_URL=… npm run reset-players                    shows what would go, changes nothing
 *   DATABASE_URL=… npm run reset-players -- --erase-all     does it (the game server must be stopped)
 *
 * What stays: the stores' transactions, without their player (so none can be used twice, and for refunds).
 * The time of the reset is kept (table `resets`): devices drop the progress they still have from before it, and the server
 * takes no such progress from an app that does not know of it. Take a backup first: scripts/db-backup.sh.
 */
import { createPool, withTx } from '../server/db';

const url = process.env.DATABASE_URL;
const args = process.argv.slice(2);
if (!url || args.some((a) => a !== '--erase-all')) {
  console.error('usage: DATABASE_URL=… npm run reset-players [-- --erase-all]');
  process.exit(2);
}
const db = createPool(url);
try {
  const n = (
    await db.query<{ players: number; accounts: number; matches: number; banned: number; unused: number; beat: boolean; known: boolean }>(
      `SELECT (SELECT count(*)::int FROM players WHERE deleted_at IS NULL) AS players,
              (SELECT count(*)::int FROM players WHERE deleted_at IS NULL AND account_at IS NOT NULL) AS accounts,
              (SELECT count(*)::int FROM matches) AS matches,
              (SELECT count(*)::int FROM players WHERE banned_at IS NOT NULL) AS banned,
              (SELECT count(*)::int FROM purchases WHERE player_id IS NOT NULL AND used_at IS NULL AND refunded_at IS NULL AND NOT sandbox) AS unused,
              EXISTS (SELECT 1 FROM server_nodes WHERE heartbeat_at > now() - interval '20 seconds') AS beat,
              to_regclass('oauth_revocations') IS NOT NULL AS known`,
    )
  ).rows[0];
  console.log(`players: ${n.players} (signed in with Google or Apple: ${n.accounts}), games: ${n.matches}, banned: ${n.banned}, paid changes not used yet: ${n.unused}`);
  if (!args.length) console.log('nothing was changed; to remove them all: npm run reset-players -- --erase-all');
  else if (!n.known) fail('the database is older than this version: start the updated server once, then stop it');
  else if (n.beat) fail('the game server is running (or stopped less than 20 seconds ago): stop it and wait a little');
  else {
    await withTx(db, async (tx) => {
      await tx.query('UPDATE purchases SET player_id = NULL WHERE player_id IS NOT NULL');
      await tx.query('DELETE FROM match_commands');
      await tx.query('DELETE FROM matches');
      // the server ends the game's permission at Apple when it starts again (server/accounts.ts revokeAtApple)
      await tx.query('INSERT INTO oauth_revocations (token) SELECT refresh_token FROM oauth_identities WHERE refresh_token IS NOT NULL');
      await tx.query('DELETE FROM players');
      await tx.query('INSERT INTO resets (players, accounts) VALUES ($1, $2)', [n.players, n.accounts]);
    });
    const left = (await db.query<{ n: number }>('SELECT count(*)::int AS n FROM players')).rows[0].n;
    console.log(`done: every player was removed (${left} left); everybody starts anew`);
  }
} finally {
  await db.end();
}

function fail(why: string): void {
  console.error(`not done: ${why}`);
  process.exitCode = 1;
}
