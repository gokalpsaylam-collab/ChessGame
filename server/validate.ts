/**
 * Schema validation for every client → server message. Anything that does not match
 * exactly (unknown type, extra/missing field, wrong format) is rejected before it
 * reaches the match logic.
 */
import { nameProblem, publicName } from '../src/moderation/nameFilter';
import { isQuickPhrase, type QuickPhrase } from '../src/online/phrases';

export const INVITE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 32 symbols, no I/O/0/1
export const INVITE_CODE_LEN = 8;
/** Watch codes are longer: they stay valid for the whole match and are shared more widely. */
export const WATCH_CODE_LEN = 10;

export const TIME_CONTROLS = {
  '3+2': { initialMs: 180_000, incrementMs: 2_000 },
  '5+3': { initialMs: 300_000, incrementMs: 3_000 },
  '10+0': { initialMs: 600_000, incrementMs: 0 },
  '15+10': { initialMs: 900_000, incrementMs: 10_000 },
} as const;
export type TcId = keyof typeof TIME_CONTROLS;
/** Time controls offered for automatic pairing (unrated). */
export const QUEUE_TCS: readonly TcId[] = ['5+3', '10+0'];

export type ColorPref = 'w' | 'b' | 'random';
export type DrawClaimId = 'threefold_repetition' | 'fifty_moves';

export type Command =
  | { type: 'session.sync'; requestId: string }
  | { type: 'room.create'; requestId: string; tc: TcId; color: ColorPref }
  | { type: 'room.join'; requestId: string; code: string }
  | { type: 'queue.join'; requestId: string; tc: TcId }
  | { type: 'queue.leave'; requestId: string }
  | { type: 'match.sync'; requestId: string; matchId: string }
  | { type: 'match.leave'; requestId: string; matchId: string }
  | { type: 'match.rematch'; requestId: string; matchId: string }
  | { type: 'match.ready'; requestId: string; matchId: string; version: number }
  | { type: 'match.resign'; requestId: string; matchId: string; version: number }
  | { type: 'match.offerDraw'; requestId: string; matchId: string; version: number }
  | { type: 'match.acceptDraw'; requestId: string; matchId: string; version: number }
  | { type: 'match.declineDraw'; requestId: string; matchId: string; version: number }
  | { type: 'match.claimDraw'; requestId: string; matchId: string; version: number; claim: DrawClaimId }
  | { type: 'match.move'; requestId: string; matchId: string; version: number; from: string; to: string; promotion?: 'q' | 'r' | 'b' | 'n'; elapsedMs?: number }
  | { type: 'match.claimAbandon'; requestId: string; matchId: string; version: number; outcome: 'win' | 'draw' }
  | { type: 'match.say'; requestId: string; matchId: string; phrase: QuickPhrase }
  | { type: 'match.watch'; requestId: string; code: string }
  | { type: 'friend.watch'; requestId: string; playerId: string }
  | { type: 'friend.invite'; requestId: string; matchId: string; playerId: string }
  | { type: 'friend.join'; requestId: string; matchId: string }
  | { type: 'match.unwatch'; requestId: string; matchId: string }
  | { type: 'match.spectators'; requestId: string; matchId: string; allow: boolean };

type FieldCheck = (v: unknown) => boolean;
const isStr = (re: RegExp): FieldCheck => (v) => typeof v === 'string' && re.test(v);
const UUID = isStr(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
const VERSION: FieldCheck = (v) => Number.isInteger(v) && (v as number) >= 0 && (v as number) < 1_000_000;
const SQUARE = isStr(/^[a-h][1-8]$/);
const oneOf = (...vals: string[]): FieldCheck => (v) => typeof v === 'string' && vals.includes(v);

const SCHEMAS: Record<Command['type'], { req: Record<string, FieldCheck>; opt?: Record<string, FieldCheck> }> = {
  'session.sync': { req: {} },
  'room.create': { req: { tc: oneOf(...Object.keys(TIME_CONTROLS)), color: oneOf('w', 'b', 'random') } },
  'room.join': { req: { code: isStr(/^[A-Za-z0-9-]{4,16}$/) } },
  'queue.join': { req: { tc: oneOf(...QUEUE_TCS) } },
  'queue.leave': { req: {} },
  'match.sync': { req: { matchId: UUID } },
  'match.leave': { req: { matchId: UUID } },
  'match.rematch': { req: { matchId: UUID } },
  'match.ready': { req: { matchId: UUID, version: VERSION } },
  'match.resign': { req: { matchId: UUID, version: VERSION } },
  'match.offerDraw': { req: { matchId: UUID, version: VERSION } },
  'match.acceptDraw': { req: { matchId: UUID, version: VERSION } },
  'match.declineDraw': { req: { matchId: UUID, version: VERSION } },
  'match.claimDraw': { req: { matchId: UUID, version: VERSION, claim: oneOf('threefold_repetition', 'fifty_moves') } },
  // elapsedMs: how long the player thought, measured on their device (lag compensation, capped by the server)
  'match.move': { req: { matchId: UUID, version: VERSION, from: SQUARE, to: SQUARE }, opt: { promotion: oneOf('q', 'r', 'b', 'n'), elapsedMs: (v) => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 86_400_000 } },
  // the opponent has been gone long enough: the player still here takes the win (or a draw)
  'match.claimAbandon': { req: { matchId: UUID, version: VERSION, outcome: oneOf('win', 'draw') } },
  // a quick phrase: an id from the fixed list, never free text
  'match.say': { req: { matchId: UUID, phrase: isQuickPhrase } },
  // spectators: a watch code opens a read-only, delayed view; either player can close the match to them
  'match.watch': { req: { code: isStr(/^[A-Za-z0-9-]{4,16}$/) } },
  // friends (server/social.ts): watch a friend's game, call a friend to an own open room, answer such a call
  'friend.watch': { req: { playerId: UUID } },
  'friend.invite': { req: { matchId: UUID, playerId: UUID } },
  'friend.join': { req: { matchId: UUID } },
  'match.unwatch': { req: { matchId: UUID } },
  'match.spectators': { req: { matchId: UUID, allow: (v) => typeof v === 'boolean' } },
};

const REQUEST_ID = isStr(/^[A-Za-z0-9_-]{8,64}$/);

export type ParseResult = { ok: true; cmd: Command } | { ok: false; requestId?: string; error: string };

/** Parses and validates one raw WebSocket message. */
export function parseCommand(raw: string): ParseResult {
  if (raw.length > 2048) return { ok: false, error: 'too_large' };
  let msg: unknown;
  try {
    msg = JSON.parse(raw);
  } catch {
    return { ok: false, error: 'bad_json' };
  }
  if (!msg || typeof msg !== 'object' || Array.isArray(msg)) return { ok: false, error: 'bad_message' };
  const m = msg as Record<string, unknown>;
  const requestId = REQUEST_ID(m.requestId) ? (m.requestId as string) : undefined;
  if (!requestId) return { ok: false, error: 'bad_request_id' };
  const schema = typeof m.type === 'string' && Object.hasOwn(SCHEMAS, m.type) ? SCHEMAS[m.type as Command['type']] : null;
  if (!schema) return { ok: false, requestId, error: 'unknown_type' };
  for (const key of Object.keys(m)) {
    if (key === 'type' || key === 'requestId') continue;
    if (!(key in schema.req) && !(schema.opt && key in schema.opt)) return { ok: false, requestId, error: 'unexpected_field' };
  }
  for (const [key, check] of Object.entries(schema.req)) if (!check(m[key])) return { ok: false, requestId, error: 'invalid_field' };
  for (const [key, check] of Object.entries(schema.opt ?? {})) if (m[key] !== undefined && !check(m[key])) return { ok: false, requestId, error: 'invalid_field' };
  return { ok: true, cmd: m as unknown as Command };
}

/** Upper-cases and strips separators so "abcd-2345" and "ABCD2345" are the same code. */
export function normalizeInviteCode(code: string, len = INVITE_CODE_LEN): string | null {
  const c = code.toUpperCase().replace(/-/g, '');
  if (c.length !== len) return null;
  for (const ch of c) if (!INVITE_ALPHABET.includes(ch)) return null;
  return c;
}

/** Player display name: printable, trimmed, 1–24 characters; a name the language filter flags
 *  (offensive or posing as staff) is never stored and becomes "Guest". */
export function cleanName(v: unknown): string {
  if (typeof v !== 'string') return 'Guest';
  // eslint-disable-next-line no-control-regex
  const s = v.replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, 24);
  return s && !nameProblem(s) ? s : 'Guest';
}

/** A name that is there and passes the filter. */
export const nameAllowed = (name: string): boolean => name.trim().length > 0 && !nameProblem(name);

/** A stored name as other players see it: names saved before the filter flagged them show as "Guest". */
export const shownName = (name: string): string => publicName(name, 'Guest');

export const CIVS = ['japanese', 'roman', 'turkish', 'egyptian'] as const;
export function cleanCiv(v: unknown): string {
  return typeof v === 'string' && (CIVS as readonly string[]).includes(v) ? v : 'turkish';
}

/** A leaderboard portrait: one of the civilization's own avatars ("turkish-2"), else none (the board shows the emblem). */
export function cleanAvatar(v: unknown, civ: string): string | null {
  if (typeof v !== 'string') return null;
  const m = /^([a-z]+)-([1-9])$/.exec(v);
  return m && m[1] === civ ? v : null;
}

/** The rank a player shows (src/profile/catalog.ts TITLES); anything else is not stored. */
export function cleanTitle(v: unknown): string | null {
  return typeof v === 'string' && ['recruit', 'novice', 'tactician', 'sentinel', 'regent', 'sovereign'].includes(v) ? v : null;
}
