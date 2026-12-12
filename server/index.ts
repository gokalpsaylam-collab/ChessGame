/**
 * Online server entry point.
 *
 *   DATABASE_URL     postgres://user:pass@host:5432/db           (required)
 *   INVITE_SECRET    long random string; invite codes are derived from it (required in production)
 *   PORT             default 8787
 *   HOST             default 127.0.0.1 (put a TLS reverse proxy in front; see docs/online.md)
 *   ALLOWED_ORIGINS  comma-separated exact origins for the WebSocket, e.g. https://chess.example.com
 *   APP_ORIGINS      comma-separated origins of the native app, e.g. capacitor://localhost (bearer tokens, CORS)
 *   COOKIE_SECURE    1 = Secure cookies (required behind HTTPS)
 *   TRUST_PROXY      1 = take the client IP from X-Forwarded-For (only behind your own proxy)
 *   STATIC_DIR       built client to serve (default: dist/ when it exists)
 *   MIGRATE_ONLY     1 = apply migrations and exit
 *   HEARTBEAT_MS / NODE_TIMEOUT_MS   cluster heartbeat (5 s) and when a silent process counts as dead (15 s)
 *   METRICS_TOKEN    bearer token for /metrics (without it /metrics answers loopback only)
 *   ERROR_WEBHOOK_URL / SENTRY_DSN / RELEASE   error reports without personal data (server/report.ts)
 *   AUTH_SMS=twilio  TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM or TWILIO_MESSAGING_SERVICE_SID
 *   AUTH_EMAIL=resend  RESEND_API_KEY, EMAIL_FROM
 *   SMS_COUNTRIES    comma-separated ISO countries SMS codes may go to (e.g. TR,DE; empty = any)
 *   SMS_DAILY_CAP    most SMS a day for the whole service (default 2000)
 *   PUBLIC_HOST      the game's host name, for the SMS's one-time-code line
 *   AUTH_OUTBOX_FILE development only: codes are written to this file instead of being sent
 *
 * Several processes may share one DATABASE_URL (behind a load balancer); see docs/online.md → Birden fazla süreç.
 */
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPool, migrate } from './db';
import { createApp } from './app';
import { log } from './log';
import { configureReporter, report } from './report';
import { Outbox, httpDelivery, noDelivery, type Delivery } from './auth';

const env = process.env;
const production = env.NODE_ENV === 'production';
const databaseUrl = env.DATABASE_URL;
if (!databaseUrl) {
  console.error('DATABASE_URL is not set (see docs/online.md)');
  process.exit(1);
}
const inviteSecret = env.INVITE_SECRET ?? (production ? '' : 'dev-only-invite-secret');
if (!inviteSecret || inviteSecret.length < 16) {
  console.error('INVITE_SECRET must be set to at least 16 characters');
  process.exit(1);
}

configureReporter({ webhookUrl: env.ERROR_WEBHOOK_URL, sentryDsn: env.SENTRY_DSN, release: env.RELEASE });
if (env.SENTRY_DSN && !env.SENTRY_DSN.includes('@')) console.error('SENTRY_DSN does not look like https://<key>@<host>/<project>; error reports go nowhere');
process.on('unhandledRejection', (err) => report('unhandled_rejection', err));
process.on('uncaughtException', (err) => {
  // the process state is unknown now: report, then exit (the supervisor restarts it; the others take over meanwhile)
  report('uncaught_exception', err);
  log('uncaught_exception');
  setTimeout(() => process.exit(1), 1000).unref();
});

const db = createPool(databaseUrl);
const applied = await migrate(db);
for (const name of applied) log('migration_applied', { code: name.replace(/\W/g, '_').toLowerCase().slice(0, 40) });
if (env.MIGRATE_ONLY === '1') {
  await db.end();
  process.exit(0);
}

let delivery: Delivery = noDelivery;
if (env.AUTH_OUTBOX_FILE) {
  if (production) {
    console.error('AUTH_OUTBOX_FILE is for development only; set AUTH_SMS / AUTH_EMAIL instead');
    process.exit(1);
  }
  delivery = new Outbox(env.AUTH_OUTBOX_FILE);
} else {
  const twilio =
    env.AUTH_SMS === 'twilio' && env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN && (env.TWILIO_FROM || env.TWILIO_MESSAGING_SERVICE_SID)
      ? { sid: env.TWILIO_ACCOUNT_SID, token: env.TWILIO_AUTH_TOKEN, from: env.TWILIO_FROM, service: env.TWILIO_MESSAGING_SERVICE_SID }
      : undefined;
  const resend = env.AUTH_EMAIL === 'resend' && env.RESEND_API_KEY && env.EMAIL_FROM ? { key: env.RESEND_API_KEY, from: env.EMAIL_FROM } : undefined;
  if (env.AUTH_SMS && !twilio) console.error('AUTH_SMS is set but the Twilio settings are incomplete: no SMS codes');
  if (env.AUTH_EMAIL && !resend) console.error('AUTH_EMAIL is set but RESEND_API_KEY / EMAIL_FROM are missing: no e-mail codes');
  if (twilio || resend) delivery = httpDelivery({ twilio, resend, host: env.PUBLIC_HOST });
}
if (!delivery.sms || !delivery.email) log('accounts_off', { code: delivery.sms ? 'no_email' : delivery.email ? 'no_sms' : 'no_delivery' });

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = env.STATIC_DIR ?? path.join(root, 'dist');
const app = createApp({
  db,
  inviteSecret,
  ...(env.SPECTATE_DELAY_MS ? { spectateDelayMs: Math.max(0, Math.min(30_000, Number(env.SPECTATE_DELAY_MS) || 0)) } : {}),
  ...(env.ABANDON_MS ? { abandonMs: Math.max(5_000, Math.min(600_000, Number(env.ABANDON_MS) || 45_000)) } : {}),
  ...(env.LAG_MAX_MS ? { lagMaxMs: Math.max(0, Math.min(5_000, Number(env.LAG_MAX_MS) || 0)) } : {}),
  ...(env.HEARTBEAT_MS ? { heartbeatMs: Math.max(500, Math.min(60_000, Number(env.HEARTBEAT_MS) || 5_000)) } : {}),
  ...(env.NODE_TIMEOUT_MS ? { nodeTimeoutMs: Math.max(3 * Math.max(500, Number(env.HEARTBEAT_MS) || 5_000), Math.min(600_000, Number(env.NODE_TIMEOUT_MS) || 15_000)) } : {}),
  ...(env.LAG_BUDGET_MS ? { lagBudgetMs: Math.max(0, Math.min(60_000, Number(env.LAG_BUDGET_MS) || 0)) } : {}),
  allowedOrigins: (env.ALLOWED_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean),
  appOrigins: (env.APP_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean),
  secureCookies: env.COOKIE_SECURE === '1',
  trustProxy: env.TRUST_PROXY === '1',
  staticDir: existsSync(dist) ? dist : null,
  metricsToken: env.METRICS_TOKEN || undefined,
  delivery,
  smsCountries: (env.SMS_COUNTRIES ?? '').split(',').map((s) => s.trim().toUpperCase()).filter(Boolean),
  ...(env.SMS_DAILY_CAP ? { smsDailyCap: Math.max(1, Number(env.SMS_DAILY_CAP) || 2000) } : {}),
  ...(env.ARCHIVE_DAYS ? { archiveDays: Math.max(30, Number(env.ARCHIVE_DAYS) || 365) } : {}),
});
configureReporter({ webhookUrl: env.ERROR_WEBHOOK_URL, sentryDsn: env.SENTRY_DSN, release: env.RELEASE, node: app.service.nodeId });
const port = await app.listen(Number(env.PORT ?? 8787), env.HOST ?? '127.0.0.1');
log('listening', { n: port });

const stop = async () => {
  await app.close().catch(() => undefined);
  await db.end().catch(() => undefined);
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
