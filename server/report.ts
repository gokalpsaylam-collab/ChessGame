/**
 * Error reporting without personal data.
 *
 * A report holds an event name, a short code, a match id when there is one, the error's class name,
 * a PostgreSQL error code and the top stack frames as `file:line` — never the error message (a
 * database error's message can quote stored values), a token, a cookie, an invite or watch code, a
 * player name or an IP address.
 *
 *   ERROR_WEBHOOK_URL  POST the report as JSON to this URL
 *   SENTRY_DSN         send it to Sentry (store API): https://<key>@<host>/<project>
 *   RELEASE            optional release name attached to every report
 *
 * Neither set: reports are only counted (see /metrics). At most 30 reports a minute leave the process.
 */
import { randomUUID } from 'node:crypto';
import path from 'node:path';

export interface ErrorReport {
  t: string;
  event: string;
  code: string;
  matchId?: string;
  errorType?: string;
  pgCode?: string;
  frames: string[];
  node?: string;
  release?: string;
}

interface Config {
  webhookUrl?: string;
  sentry?: { url: string; key: string };
  release?: string;
  node?: string;
}

let config: Config = {};
let windowStart = 0;
let sentThisWindow = 0;
export const reportStats = { reported: 0, sent: 0, dropped: 0, failed: 0 };
/** Test hook: every report built, before sending. */
export let lastReports: ErrorReport[] = [];

/** Parses a Sentry DSN (https://key@host/project) into its store URL and key; null if it is not one. */
export function parseSentryDsn(dsn: string): { url: string; key: string } | null {
  try {
    const u = new URL(dsn);
    const project = u.pathname.replace(/^\/+|\/+$/g, '');
    if (!u.username || !/^\d+$/.test(project) || !/^https?:$/.test(u.protocol)) return null;
    return { url: `${u.protocol}//${u.host}/api/${project}/store/`, key: u.username };
  } catch {
    return null;
  }
}

export function configureReporter(c: { webhookUrl?: string; sentryDsn?: string; release?: string; node?: string }): void {
  const sentry = c.sentryDsn ? parseSentryDsn(c.sentryDsn) : null;
  config = { webhookUrl: c.webhookUrl || undefined, sentry: sentry ?? undefined, release: c.release, node: c.node };
  lastReports = [];
}

const MATCH_ID = /^[0-9a-f-]{36}$/;
const CODE = /^[a-z0-9_]{1,40}$/;

/** `file:line` (and the function name) of the top frames: no message, no values. */
function frames(err: unknown): string[] {
  const stack = err instanceof Error && typeof err.stack === 'string' ? err.stack : '';
  const out: string[] = [];
  for (const line of stack.split('\n').slice(1)) {
    const m = /^\s*at (?:([\w$.<>\[\] ]{1,80}) \()?(?:file:\/\/)?(.+?):(\d+):\d+\)?$/.exec(line);
    if (!m) continue;
    const file = m[2].includes('node_modules') ? `node_modules/${m[2].split('node_modules/').pop()!.split('/')[0]}` : path.basename(m[2]);
    out.push(`${m[1] ? m[1].trim() + ' ' : ''}${file}:${m[3]}`);
    if (out.length === 8) break;
  }
  return out;
}

/** Builds the report (exported for tests). */
export function buildReport(event: string, err: unknown, matchId?: string, code = 'internal'): ErrorReport {
  const e = err as { name?: unknown; code?: unknown } | null;
  const r: ErrorReport = { t: new Date().toISOString(), event: CODE.test(event) ? event : 'error', code: CODE.test(code) ? code : 'internal', frames: frames(err) };
  if (matchId && MATCH_ID.test(matchId)) r.matchId = matchId;
  if (e && typeof e.name === 'string' && /^[A-Za-z]{1,40}$/.test(e.name)) r.errorType = e.name;
  if (e && typeof e.code === 'string' && /^[0-9A-Z]{5}$/.test(e.code)) r.pgCode = e.code;
  if (config.node) r.node = config.node.slice(0, 8);
  if (config.release && /^[\w.+-]{1,40}$/.test(config.release)) r.release = config.release;
  return r;
}

/** Reports an unexpected error (fire and forget; never throws). */
export function report(event: string, err: unknown, matchId?: string, code?: string): void {
  try {
    const r = buildReport(event, err, matchId, code);
    reportStats.reported++;
    lastReports.push(r);
    if (lastReports.length > 50) lastReports.shift();
    if (!config.webhookUrl && !config.sentry) return;
    const now = Date.now();
    if (now - windowStart > 60_000) {
      windowStart = now;
      sentThisWindow = 0;
    }
    if (++sentThisWindow > 30) {
      reportStats.dropped++;
      return;
    }
    if (config.webhookUrl) void post(config.webhookUrl, r, {});
    if (config.sentry) void post(config.sentry.url, sentryEvent(r), { 'x-sentry-auth': `Sentry sentry_version=7, sentry_client=chess-civilizations/1.0, sentry_key=${config.sentry.key}` });
  } catch {
    /* reporting must never break the server */
  }
}

function sentryEvent(r: ErrorReport): unknown {
  return {
    event_id: randomUUID().replace(/-/g, ''),
    timestamp: r.t,
    platform: 'node',
    level: 'error',
    logger: 'chess-server',
    ...(r.release ? { release: r.release } : {}),
    message: { formatted: `${r.event}: ${r.code}` },
    tags: { event: r.event, code: r.code, ...(r.matchId ? { match_id: r.matchId } : {}), ...(r.pgCode ? { pg_code: r.pgCode } : {}), ...(r.node ? { node: r.node } : {}) },
    exception: {
      values: [
        {
          type: r.errorType ?? 'Error',
          value: r.code,
          // Sentry lists frames oldest first
          stacktrace: { frames: [...r.frames].reverse().map((f) => ({ filename: f.split(' ').pop()!.replace(/:\d+$/, ''), function: f.includes(' ') ? f.split(' ')[0] : undefined, lineno: Number(f.split(':').pop()) })) },
        },
      ],
    },
  };
}

async function post(url: string, body: unknown, headers: Record<string, string>): Promise<void> {
  try {
    const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(3000) });
    if (res.ok) reportStats.sent++;
    else reportStats.failed++;
  } catch {
    reportStats.failed++;
  }
}
