/**
 * A player name belongs to one account. It is taken with the account's first save and is free again when the account is
 * deleted or joined to another one. A guest's name is not reserved, but a guest cannot use an account's: others see "Guest".
 *
 * Two names are the same whatever their case, spaces, signs and accents: "Boz Kurt", "BOZKURT" and "bozkurt" are one name,
 * and so are "Işık" and "isik" (they would be easy to mistake for each other). Digits count: "Kurt1" and "Kurt2" differ.
 */
import type { Db, Tx } from './db';
import { nameAllowed } from './validate';

export const NAME_MAX = 18; // src/profile/ProfileStore.ts USERNAME_MAX

export function nameKey(name: string): string {
  const plain = name.toLocaleLowerCase('tr').normalize('NFKD').replace(/\p{M}/gu, '').replace(/ı/g, 'i');
  return plain.replace(/[^\p{L}\p{N}]/gu, '') || plain.replace(/\s/g, '');
}

/** What the game itself calls players: nobody's name. */
const OWN = new Set(['guest', 'misafir', 'deleted']);

/** Whether an account other than `except` has the name. */
export async function nameTaken(q: Db | Tx, name: string, except: string | null = null): Promise<boolean> {
  const key = nameKey(name);
  if (OWN.has(key)) return true;
  return !!(await q.query('SELECT 1 FROM players WHERE name_key = $1 AND id IS DISTINCT FROM $2::uuid', [key, except])).rowCount;
}

/** One change of names at a time, across every server process (the unique index is the last guard). */
const lock = (tx: Tx) => tx.query("SELECT pg_advisory_xact_lock(hashtextextended('names', 0))");

/** Gives the name to the account; false when somebody else has it. */
export async function takeName(tx: Tx, playerId: string, name: string): Promise<boolean> {
  await lock(tx);
  if (await nameTaken(tx, name, playerId)) return false;
  await tx.query('UPDATE players SET name_key = $2, name_open = false WHERE id = $1', [playerId, nameKey(name)]);
  return true;
}

/** The name of an account's first save: the wanted one or, when it is somebody else's, a free one like it until the
 *  player chooses (name_open). */
export async function firstName(tx: Tx, playerId: string, wanted: string): Promise<string> {
  if (await takeName(tx, playerId, wanted)) return wanted;
  for (let n = 2; ; n++) {
    const end = n < 100 ? String(n) : String(Math.floor(1000 + Math.random() * 9_000_000));
    const name = (n < 200 ? wanted : 'Player').slice(0, NAME_MAX - end.length).trimEnd() + end;
    if (!nameAllowed(name) || !(await takeName(tx, playerId, name))) continue;
    await tx.query('UPDATE players SET name_open = true WHERE id = $1', [playerId]);
    return name;
  }
}
