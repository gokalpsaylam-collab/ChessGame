/**
 * The account's progress on the server ("cloud save"): one JSON document per account, the same for the
 * web game and the Unity game. The server never trusts its shape: every save is rebuilt field by field.
 *
 * Two devices may play offline and save later, so a save is MERGED into the stored one, never just
 * written over it: progress only grows (the larger count wins, sets and awards are joined), and the
 * profile block (name, civilization, looks) of the newer save wins. `processed` result ids are joined
 * too, so a result counted on one device is not counted again after a merge.
 *
 * Two offline devices that both earn game points in the same mode keep the larger total, not the sum:
 * the price of a simple, idempotent merge (documented in docs/online.md).
 */

export const CLOUD_SAVE_VERSION = 1;
export const CIVS = ['turkish', 'japanese', 'egyptian', 'roman'] as const;
export type Civ = (typeof CIVS)[number];
const MODES = ['tutorial', 'single', 'vs'] as const;
const STAT_KEYS = ['matches', 'victories', 'defeats', 'draws', 'checkmates'] as const;
const HISTORY_LIMIT = 50;
const PROCESSED_LIMIT = 1000;

export interface CloudHistoryItem {
  at: string;
  mode: 'single' | 'vsLocal' | 'ranked';
  civ: Civ;
  opponentCiv: Civ;
  color: 'w' | 'b';
  outcome: 'victory' | 'defeat' | 'draw';
  reason: string;
  moves: number;
  points: number;
}

export interface CloudSave {
  v: 1;
  /** When this device last changed the profile block (ms). */
  updatedAt: number;
  profile: {
    username: string;
    civ: Civ;
    /** 1..4, 0 = the civilization's emblem. */
    avatar: number;
    look: { board: string; hall: string; pieces: string };
    menuThemeId: string;
    /** `chosen`: the player picked this rank themselves; otherwise it rises with the level. */
    ranks: Record<Civ, { titleId: string; frameId: string; chosen?: true }>;
    onboarded: boolean;
    createdAt: string;
  };
  stats: Record<(typeof STAT_KEYS)[number], number>;
  history: CloudHistoryItem[];
  progress: {
    points: Record<(typeof MODES)[number], number>;
    awards: { achievementId: string; tier: number; points: number; at: string }[];
    counters: Record<string, number>;
    sets: Record<string, string[]>;
    lessons: Record<string, number>;
    processed: string[];
    unlocksSeen: string[];
  };
  puzzles: { solved: Record<string, boolean> };
}

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const nat = (v: unknown, max = 1e9): number => Math.max(0, Math.min(max, Math.floor(Number(v) || 0)));
const id = (v: unknown, max = 64): string => (typeof v === 'string' ? v.replace(/[\u0000-\u001f<>]/g, '').slice(0, max) : '');
const key = (k: string): boolean => /^[A-Za-z0-9._:-]{1,64}$/.test(k);
const civ = (v: unknown, fallback: Civ = 'turkish'): Civ => (CIVS as readonly string[]).includes(v as string) ? (v as Civ) : fallback;

/** A save rebuilt from anything (null when it is not a save at all). */
export function normalizeCloudSave(raw: unknown): CloudSave | null {
  const r = obj(raw);
  if (r.v !== CLOUD_SAVE_VERSION) return null;
  const p = obj(r.profile);
  const look = obj(p.look);
  const ranksIn = obj(p.ranks);
  const ranks = {} as CloudSave['profile']['ranks'];
  for (const c of CIVS) {
    const x = obj(ranksIn[c]);
    ranks[c] = { titleId: id(x.titleId) || 'recruit', frameId: id(x.frameId) || 'iron', ...(x.chosen === true ? { chosen: true as const } : {}) };
  }
  const statsIn = obj(r.stats);
  const stats = {} as CloudSave['stats'];
  for (const k of STAT_KEYS) stats[k] = nat(statsIn[k]);

  const history: CloudHistoryItem[] = [];
  for (const h of Array.isArray(r.history) ? r.history.slice(0, HISTORY_LIMIT) : []) {
    const x = obj(h);
    const mode = x.mode === 'single' || x.mode === 'vsLocal' || x.mode === 'ranked' ? x.mode : null;
    const outcome = x.outcome === 'victory' || x.outcome === 'defeat' || x.outcome === 'draw' ? x.outcome : null;
    const at = id(x.at, 40);
    if (!mode || !outcome || !at || Number.isNaN(Date.parse(at))) continue;
    history.push({ at, mode, civ: civ(x.civ), opponentCiv: civ(x.opponentCiv), color: x.color === 'b' ? 'b' : 'w', outcome, reason: id(x.reason, 40), moves: nat(x.moves, 10_000), points: nat(x.points, 100_000) });
  }

  const pr = obj(r.progress);
  const pointsIn = obj(pr.points);
  const points = {} as CloudSave['progress']['points'];
  for (const m of MODES) points[m] = nat(pointsIn[m]);
  const awards: CloudSave['progress']['awards'] = [];
  for (const a of Array.isArray(pr.awards) ? pr.awards.slice(0, 1000) : []) {
    const x = obj(a);
    const achievementId = id(x.achievementId);
    if (!achievementId || !key(achievementId)) continue;
    awards.push({ achievementId, tier: nat(x.tier, 100), points: nat(x.points, 100_000), at: id(x.at, 40) });
  }
  const numMap = (v: unknown, limit: number): Record<string, number> => {
    const out: Record<string, number> = {};
    for (const [k, n] of Object.entries(obj(v)).slice(0, limit)) if (key(k)) out[k] = nat(n);
    return out;
  };
  const sets: Record<string, string[]> = {};
  for (const [k, v] of Object.entries(obj(pr.sets)).slice(0, 200)) if (key(k) && Array.isArray(v)) sets[k] = [...new Set(v.slice(0, 500).map((s) => id(s)).filter(Boolean))];
  const strList = (v: unknown, limit: number, max = 80): string[] => [...new Set((Array.isArray(v) ? v : []).slice(-limit).map((s) => id(s, max)).filter(Boolean))];
  const solved: Record<string, boolean> = {};
  for (const [k, v] of Object.entries(obj(obj(r.puzzles).solved)).slice(0, 5000)) if (key(k) && typeof v === 'boolean') solved[k] = v;

  return {
    v: 1,
    updatedAt: nat(r.updatedAt, 1e14),
    profile: {
      username: id(p.username, 18),
      civ: civ(p.civ),
      avatar: nat(p.avatar, 4),
      look: { board: id(look.board) || 'classic', hall: id(look.hall) || 'classic', pieces: id(look.pieces) || 'ivory-ebony' },
      menuThemeId: id(p.menuThemeId),
      ranks,
      onboarded: p.onboarded === true,
      createdAt: id(p.createdAt, 40),
    },
    stats,
    history,
    progress: {
      points,
      awards,
      counters: numMap(pr.counters, 300),
      sets,
      lessons: numMap(pr.lessons, 500),
      processed: strList(pr.processed, PROCESSED_LIMIT),
      unlocksSeen: strList(pr.unlocksSeen, 50, 32),
    },
    puzzles: { solved },
  };
}

/** The sum of the achievement points in a save (what the achievement board shows). */
export function achievementPoints(s: CloudSave): number {
  return s.progress.awards.reduce((n, a) => n + a.points, 0);
}

/** Object keys in one order, whatever order they came in (PostgreSQL's jsonb sorts them its own way). */
function ordered(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(ordered);
  if (!v || typeof v !== 'object') return v;
  return Object.fromEntries(Object.keys(v).sort().map((k) => [k, ordered((v as Record<string, unknown>)[k])]));
}

/** Whether two saves say the same about the player. The bounded lists of counted results and seen notices are left out:
 *  two devices with long lists would otherwise find news in each other's for ever. */
export function sameProgress(a: CloudSave, b: CloudSave): boolean {
  const shape = (s: CloudSave) => JSON.stringify(ordered({ ...s, updatedAt: 0, progress: { ...s.progress, processed: [], unlocksSeen: [] } }));
  return shape(a) === shape(b);
}

/** `stored` and `incoming` joined (both already normalized). */
export function mergeCloudSaves(stored: CloudSave, incoming: CloudSave): CloudSave {
  const newer = incoming.updatedAt >= stored.updatedAt ? incoming : stored;
  const maxMap = (a: Record<string, number>, b: Record<string, number>) => {
    const out = { ...a };
    for (const [k, v] of Object.entries(b)) out[k] = Math.max(out[k] ?? 0, v);
    return out;
  };

  const stats = { ...stored.stats };
  for (const k of STAT_KEYS) stats[k] = Math.max(stored.stats[k], incoming.stats[k]);

  const seen = new Set<string>();
  const history = [...incoming.history, ...stored.history]
    .filter((h) => {
      const k = `${h.at}|${h.mode}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
    .slice(0, HISTORY_LIMIT);

  const points = { ...stored.progress.points };
  for (const m of MODES) points[m] = Math.max(stored.progress.points[m], incoming.progress.points[m]);

  const awards = new Map<string, CloudSave['progress']['awards'][number]>();
  for (const a of [...stored.progress.awards, ...incoming.progress.awards]) {
    const k = `${a.achievementId}#${a.tier}`;
    const cur = awards.get(k);
    if (!cur || (a.at && (!cur.at || a.at < cur.at))) awards.set(k, a); // the first time it was earned
  }

  const counters = maxMap(stored.progress.counters, incoming.progress.counters);
  // the daily streak belongs to the day it was last extended: taken together with that day
  const lastS = stored.progress.counters['puzzles.dailyLast'] ?? 0;
  const lastI = incoming.progress.counters['puzzles.dailyLast'] ?? 0;
  if (lastS !== lastI) {
    const from = lastI > lastS ? incoming : stored;
    counters['puzzles.dailyStreak'] = from.progress.counters['puzzles.dailyStreak'] ?? 0;
  }

  const sets: Record<string, string[]> = { ...stored.progress.sets };
  for (const [k, v] of Object.entries(incoming.progress.sets)) sets[k] = [...new Set([...(sets[k] ?? []), ...v])].slice(0, 500);

  const join = (a: string[], b: string[], limit: number) => [...new Set([...a, ...b])].slice(-limit);
  const solved = { ...stored.puzzles.solved };
  for (const [k, v] of Object.entries(incoming.puzzles.solved)) solved[k] = solved[k] === true || v;

  return {
    v: 1,
    updatedAt: Math.max(stored.updatedAt, incoming.updatedAt),
    profile: newer.profile,
    stats,
    history,
    progress: {
      points,
      awards: [...awards.values()].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0)),
      counters,
      sets,
      lessons: maxMap(stored.progress.lessons, incoming.progress.lessons),
      processed: join(stored.progress.processed, incoming.progress.processed, PROCESSED_LIMIT),
      unlocksSeen: join(stored.progress.unlocksSeen, incoming.progress.unlocksSeen, 50),
    },
    puzzles: { solved },
  };
}
