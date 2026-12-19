// The online server for the browser tests: server/index.ts's setup, with a stand-in for Google's and Apple's
// token endpoints (tests/server/helpers.ts) so that "Sign in with Google / Apple" works without the providers.
// The browser tests answer the providers' sign-in pages themselves (Playwright routes), sending the
// player back to the callback with a code that carries the identity.
import { createPool, migrate } from '../../server/db';
import { createApp } from '../../server/app';
import { log } from '../../server/log';
import { TEST_OAUTH } from '../server/helpers';

const env = process.env;
const db = createPool(env.DATABASE_URL!);
await migrate(db);
const port = Number(env.PORT);
const app = createApp({
  db,
  inviteSecret: 'e2e-invite-secret-0123456789',
  ...(env.SPECTATE_DELAY_MS ? { spectateDelayMs: Number(env.SPECTATE_DELAY_MS) } : {}),
  ...(env.ABANDON_MS ? { abandonMs: Number(env.ABANDON_MS) } : {}),
  allowedOrigins: (env.ALLOWED_ORIGINS ?? '').split(',').filter(Boolean),
  appOrigins: (env.APP_ORIGINS ?? '').split(',').filter(Boolean),
  staticDir: env.STATIC_DIR ?? 'dist',
  oauth: { ...TEST_OAUTH, publicUrl: `http://localhost:${port}` },
});
log('listening', { n: await app.listen(port, env.HOST ?? '127.0.0.1') });
const stop = async () => {
  await app.close().catch(() => undefined);
  await db.end().catch(() => undefined);
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
