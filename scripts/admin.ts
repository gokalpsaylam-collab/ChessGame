/**
 * Support and moderation tasks on the live database (run on the server, from the app folder).
 *
 * Accounts (phase 1 has no "forgot password" e-mail yet):
 *   npm run admin -- reset-password <e-mail or phone>
 *       prints a new temporary password for the account and signs out every device; give it to the
 *       player only after they proved it is theirs (e.g. they wrote from that e-mail address), and ask
 *       them to change it in Account → Password.
 *   npm run admin -- find <e-mail or phone>
 *       shows whether the address belongs to an account (its name, player id and since when).
 *
 * Moderation (App Store guideline 1.2: act on reports within 24 hours):
 *   npm run admin -- reports [all]
 *       the reported players with open reports (or every report with `all`): player id, name, how many
 *       reports and why, the reported games.
 *   npm run admin -- game <match id>
 *       one reported game: the players, result and moves, to judge a cheating report.
 *   npm run admin -- ban <player id>
 *       no more online play: open sockets close at once, sign-in and new sessions answer "banned",
 *       the player leaves the leaderboards; their open reports count as handled.
 *   npm run admin -- unban <player id>
 *   npm run admin -- rename <player id> [new name]
 *       replaces an offensive name (default "Guest") and keeps it: the player's own renames are ignored.
 *   npm run admin -- unlock-name <player id>
 *   npm run admin -- dismiss <player id>
 *       marks the player's open reports handled without acting (nothing wrong found).
 *
 * DATABASE_URL must be set (as for the server). Nothing here is logged; the temporary password is
 * printed once, to this terminal only. Addresses and phone numbers are never printed.
 */
import { randomInt } from 'node:crypto';
import { createPool } from '../server/db';
import { hashPassword, parseIdentifier } from '../server/auth';
import { cleanName } from '../server/validate';

const USAGE = `usage: DATABASE_URL=… npm run admin -- <command>
  reset-password <e-mail or phone>     find <e-mail or phone>
  reports [all]                        game <match id>
  ban <player id>                      unban <player id>
  rename <player id> [new name]        unlock-name <player id>
  dismiss <player id>`;

const [cmd, arg, ...rest] = process.argv.slice(2);
const url = process.env.DATABASE_URL;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const needsArg = ['reset-password', 'find', 'game', 'ban', 'unban', 'rename', 'unlock-name', 'dismiss'];
if (!url || !cmd || !['reports', ...needsArg].includes(cmd) || (needsArg.includes(cmd) && !arg)) {
  console.error(USAGE);
  process.exit(2);
}
if (['game', 'ban', 'unban', 'rename', 'unlock-name', 'dismiss'].includes(cmd) && !UUID.test(arg)) {
  console.error('write the id as `npm run admin -- reports` prints it');
  process.exit(2);
}
const day = (d: Date) => d.toISOString().slice(0, 16).replace('T', ' ');
const db = createPool(url);

try {
  if (cmd === 'reset-password' || cmd === 'find') await accountTask();
  else if (cmd === 'reports') await reports(arg === 'all');
  else if (cmd === 'game') await game(arg);
  else await moderate(cmd, arg);
} finally {
  await db.end();
}

async function accountTask(): Promise<void> {
  const id = parseIdentifier(arg);
  if (!id) {
    console.error('not an e-mail address or a mobile number (write phones as +90…)');
    process.exitCode = 2;
    return;
  }
  const r = await db.query<{ id: string; name: string; account_at: Date; banned_at: Date | null }>(
    `SELECT id, name, account_at, banned_at FROM players WHERE ${id.kind} = $1 AND deleted_at IS NULL`,
    [id.value],
  );
  const acc = r.rows[0];
  if (!acc) {
    console.log('no account with that address');
    process.exitCode = 1;
  } else if (cmd === 'find') {
    console.log(`account "${acc.name}" (${acc.id}), since ${acc.account_at.toISOString().slice(0, 10)}${acc.banned_at ? `, banned ${day(acc.banned_at)}` : ''}`);
  } else {
    // 12 characters from an alphabet without look-alikes (no 0/O, 1/l/I)
    const abc = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const temp = Array.from({ length: 12 }, () => abc[randomInt(abc.length)]).join('');
    await db.query('UPDATE players SET password_hash = $2 WHERE id = $1', [acc.id, await hashPassword(temp)]);
    await db.query('DELETE FROM sessions WHERE player_id = $1', [acc.id]);
    console.log(`temporary password for "${acc.name}": ${temp}`);
    console.log('every device was signed out; ask the player to change it in Account → Password');
  }
}

async function reports(all: boolean): Promise<void> {
  const r = await db.query<{ id: string; name: string; account: boolean; banned_at: Date | null; n: number; reporters: number; reasons: string[]; last: Date; games: string[] }>(
    `SELECT p.id, p.name, p.account_at IS NOT NULL AS account, p.banned_at, count(*)::int AS n,
            count(DISTINCT r.reporter_id)::int AS reporters, array_agg(DISTINCT r.reason) AS reasons,
            max(r.created_at) AS last, (array_agg(DISTINCT r.match_id::text))[1:5] AS games
       FROM reports r JOIN players p ON p.id = r.reported_id
      WHERE ${all ? 'true' : 'r.handled_at IS NULL'} AND p.deleted_at IS NULL
      GROUP BY p.id ORDER BY count(DISTINCT r.reporter_id) DESC, max(r.created_at) DESC LIMIT 100`,
  );
  if (!r.rows.length) {
    console.log(all ? 'no reports' : 'no open reports');
    return;
  }
  for (const x of r.rows) {
    const state = x.banned_at ? `banned ${day(x.banned_at)}` : x.account ? 'account' : 'guest';
    console.log(`${x.id}  "${x.name}"  (${state})`);
    console.log(`    ${x.n} report(s) from ${x.reporters} player(s): ${x.reasons.join(', ')}; last ${day(x.last)}`);
    console.log(`    games: ${x.games.join(' ')}`);
  }
  console.log('\nnext: `game <match id>` to look, then `ban`, `rename` or `dismiss` with the player id');
}

async function game(matchId: string): Promise<void> {
  const r = await db.query<{ w: string; b: string; result: string | null; reason: string | null; moves: string[]; ended_at: Date | null; kind: string }>(
    `SELECT w.name AS w, b.name AS b, m.result, m.reason, m.moves, m.ended_at, m.kind
       FROM matches m LEFT JOIN players w ON w.id = m.white_id LEFT JOIN players b ON b.id = m.black_id WHERE m.id = $1`,
    [matchId],
  );
  const g = r.rows[0];
  if (!g) {
    console.log('no such game');
    process.exitCode = 1;
    return;
  }
  console.log(`${g.kind === 'queue' ? 'ranked' : 'friend'} game, white "${g.w}" – black "${g.b}": ${g.result ?? 'unfinished'} ${g.reason ?? ''}${g.ended_at ? `, ${day(g.ended_at)}` : ''}`);
  const pairs: string[] = [];
  for (let i = 0; i < g.moves.length; i += 2) pairs.push(`${i / 2 + 1}. ${g.moves[i]}${g.moves[i + 1] ? ' ' + g.moves[i + 1] : ''}`);
  console.log(pairs.join('  ') || '(no moves)');
}

async function moderate(what: string, playerId: string): Promise<void> {
  const who = await db.query<{ name: string }>('SELECT name FROM players WHERE id = $1 AND deleted_at IS NULL', [playerId]);
  if (!who.rows[0]) {
    console.log('no such player');
    process.exitCode = 1;
    return;
  }
  const name = who.rows[0].name;
  const handled = () => db.query('UPDATE reports SET handled_at = now() WHERE reported_id = $1 AND handled_at IS NULL', [playerId]);
  if (what === 'ban') {
    await db.query('UPDATE players SET banned_at = coalesce(banned_at, now()) WHERE id = $1', [playerId]);
    await db.query('DELETE FROM match_queue WHERE player_id = $1', [playerId]);
    await handled();
    // every server process closes this player's sockets now (they cannot reconnect while banned)
    await db.query('SELECT pg_notify($1, $2)', ['cc_bus', JSON.stringify({ n: 'admin', k: 'to', p: playerId, m: { type: 'banned' } })]);
    console.log(`"${name}" is banned; their open reports are handled`);
  } else if (what === 'unban') {
    await db.query('UPDATE players SET banned_at = NULL WHERE id = $1', [playerId]);
    console.log(`"${name}" may play online again`);
  } else if (what === 'rename') {
    const fresh = cleanName(rest.length ? rest.join(' ') : 'Guest');
    await db.query('UPDATE players SET name = $2, name_locked = true WHERE id = $1', [playerId, fresh]);
    await handled();
    console.log(`"${name}" is now "${fresh}" (locked); their open reports are handled`);
  } else if (what === 'unlock-name') {
    await db.query('UPDATE players SET name_locked = false WHERE id = $1', [playerId]);
    console.log(`"${name}" may choose a name again`);
  } else if (what === 'dismiss') {
    const r = await handled();
    console.log(`${r.rowCount} report(s) on "${name}" marked handled`);
  }
}
