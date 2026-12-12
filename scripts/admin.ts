/**
 * Support tasks on the live database (phase 1 has no "forgot password" e-mail yet).
 *
 *   DATABASE_URL=… npm run admin -- reset-password <e-mail or phone>
 *       prints a new temporary password for the account and signs out every device; give it to the
 *       player only after they proved it is theirs (e.g. they wrote from that e-mail address), and ask
 *       them to change it in Account → Password.
 *   DATABASE_URL=… npm run admin -- find <e-mail or phone>
 *       shows whether the address belongs to an account (its name and since when), nothing else.
 *
 * Nothing here is logged; the temporary password is printed once, to this terminal only.
 */
import { randomInt } from 'node:crypto';
import { createPool } from '../server/db';
import { hashPassword, parseIdentifier } from '../server/auth';

const [cmd, who] = process.argv.slice(2);
const url = process.env.DATABASE_URL;
if (!url || !cmd || !who || !['reset-password', 'find'].includes(cmd)) {
  console.error('usage: DATABASE_URL=… npm run admin -- reset-password|find <e-mail or phone>');
  process.exit(2);
}
const id = parseIdentifier(who);
if (!id) {
  console.error('not an e-mail address or a mobile number (write phones as +90…)');
  process.exit(2);
}
const db = createPool(url);
try {
  const r = await db.query<{ id: string; name: string; account_at: Date }>(`SELECT id, name, account_at FROM players WHERE ${id.kind} = $1 AND deleted_at IS NULL`, [id.value]);
  const acc = r.rows[0];
  if (!acc) {
    console.log('no account with that address');
    process.exitCode = 1;
  } else if (cmd === 'find') {
    console.log(`account "${acc.name}", since ${acc.account_at.toISOString().slice(0, 10)}`);
  } else {
    // 12 characters from an alphabet without look-alikes (no 0/O, 1/l/I)
    const abc = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const temp = Array.from({ length: 12 }, () => abc[randomInt(abc.length)]).join('');
    await db.query('UPDATE players SET password_hash = $2 WHERE id = $1', [acc.id, await hashPassword(temp)]);
    await db.query('DELETE FROM sessions WHERE player_id = $1', [acc.id]);
    console.log(`temporary password for "${acc.name}": ${temp}`);
    console.log('every device was signed out; ask the player to change it in Account → Password');
  }
} finally {
  await db.end();
}
