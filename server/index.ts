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
 */
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPool, migrate } from './db';
import { createApp } from './app';
import { log } from './log';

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

const db = createPool(databaseUrl);
const applied = await migrate(db);
for (const name of applied) log('migration_applied', { code: name.replace(/\W/g, '_').toLowerCase().slice(0, 40) });
if (env.MIGRATE_ONLY === '1') {
  await db.end();
  process.exit(0);
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = env.STATIC_DIR ?? path.join(root, 'dist');
const app = createApp({
  db,
  inviteSecret,
  ...(env.SPECTATE_DELAY_MS ? { spectateDelayMs: Math.max(0, Math.min(30_000, Number(env.SPECTATE_DELAY_MS) || 0)) } : {}),
  ...(env.ABANDON_MS ? { abandonMs: Math.max(5_000, Math.min(600_000, Number(env.ABANDON_MS) || 45_000)) } : {}),
  ...(env.LAG_MAX_MS ? { lagMaxMs: Math.max(0, Math.min(5_000, Number(env.LAG_MAX_MS) || 0)) } : {}),
  ...(env.LAG_BUDGET_MS ? { lagBudgetMs: Math.max(0, Math.min(60_000, Number(env.LAG_BUDGET_MS) || 0)) } : {}),
  allowedOrigins: (env.ALLOWED_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean),
  appOrigins: (env.APP_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean),
  secureCookies: env.COOKIE_SECURE === '1',
  trustProxy: env.TRUST_PROXY === '1',
  staticDir: existsSync(dist) ? dist : null,
});
const port = await app.listen(Number(env.PORT ?? 8787), env.HOST ?? '127.0.0.1');
log('listening', { n: port });

const stop = async () => {
  await app.close().catch(() => undefined);
  await db.end().catch(() => undefined);
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
