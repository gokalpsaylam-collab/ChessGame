/**
 * Server log. Only an event name and a match id (and a short error code) are ever
 * written: never session tokens, cookies, invite codes, player names or IP addresses.
 */
export interface LogFields {
  matchId?: string;
  code?: string;
  n?: number;
}

let quiet = false;
export function setQuiet(q: boolean): void {
  quiet = q;
}

export function log(event: string, fields: LogFields = {}): void {
  if (quiet) return;
  const safe: LogFields = {};
  if (fields.matchId && /^[0-9a-f-]{36}$/.test(fields.matchId)) safe.matchId = fields.matchId;
  if (fields.code && /^[a-z0-9_]{1,40}$/.test(fields.code)) safe.code = fields.code;
  if (typeof fields.n === 'number') safe.n = fields.n;
  console.log(JSON.stringify({ t: new Date().toISOString(), event, ...safe }));
}
