// Online play over a slow, unreliable network: two browsers reach the real server + PostgreSQL through
// their own delaying TCP proxies (like two players on different connections), so every HTTP request and
// WebSocket frame arrives late. Checks that moves and clocks agree on both screens, that the server's lag
// compensation keeps the network delay off the slow player's clock, and that a player whose connection
// drops for a while comes back into the same game and plays on. Needs `npm run build` and PostgreSQL.
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import net from 'node:net';
import { createRequire } from 'node:module';
import { onboard } from './lib.mjs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const pg = require('pg');

const PORT = 4193;
const OUT = 'test-results';
const DB = process.env.TEST_DATABASE_URL ?? 'postgres://chess:chess-dev@localhost:5432/chess_test';
mkdirSync(OUT, { recursive: true });

/** A TCP proxy that holds every chunk for `delayMs` in each direction (order kept) and can cut the line. */
function delayProxy(listenPort, delayMs) {
  const socks = new Set();
  let down = false;
  const pipe = (from, to) => {
    let last = 0;
    from.on('data', (d) => {
      // never send earlier than the chunk before it, so the stream stays in order
      const at = Math.max(Date.now() + delayMs, last);
      last = at;
      setTimeout(() => !to.destroyed && to.write(d), at - Date.now());
    });
    from.on('close', () => setTimeout(() => to.destroy(), delayMs));
    from.on('error', () => to.destroy());
  };
  const server = net.createServer((client) => {
    if (down) return client.destroy();
    const upstream = net.connect(PORT, '127.0.0.1');
    socks.add(client).add(upstream);
    client.on('close', () => socks.delete(client));
    upstream.on('close', () => socks.delete(upstream));
    pipe(client, upstream);
    pipe(upstream, client);
  });
  server.listen(listenPort, '127.0.0.1');
  return {
    url: `http://localhost:${listenPort}/`,
    /** Drops every open connection and refuses new ones (Wi-Fi gone). */
    cut() {
      down = true;
      for (const s of socks) s.destroy();
      socks.clear();
    },
    restore() {
      down = false;
    },
    server,
  };
}

const admin = new pg.Client({ connectionString: DB });
await admin.connect();
await admin.query('DROP TABLE IF EXISTS purchases, match_commands, matches, players, schema_migrations, server_nodes, player_sockets, player_away, match_queue, spectators, rate_buckets, sessions, auth_codes, blocks, reports, password_resets, oauth_identities, oauth_states, resets CASCADE');
await admin.end();

const FAST = delayProxy(4194, 40); // a good home connection: 40 ms each way
const SLOW = delayProxy(4195, 350); // a poor mobile connection: 350 ms each way (700 ms round trip)
const logs = [];
const server = spawn(process.execPath, ['node_modules/tsx/dist/cli.mjs', 'server/index.ts'], {
  env: { ...process.env, DATABASE_URL: DB, PORT: String(PORT), HOST: '127.0.0.1', STATIC_DIR: 'dist', ABANDON_MS: '60000', ALLOWED_ORIGINS: `${FAST.url.slice(0, -1)},${SLOW.url.slice(0, -1)}` },
  stdio: 'pipe',
});
server.stdout.on('data', (d) => logs.push(String(d)));
server.stderr.on('data', (d) => logs.push(String(d)));
await new Promise((resolve, reject) => {
  const t = setTimeout(() => reject(new Error('server timeout')), 20000);
  server.stdout.on('data', (d) => String(d).includes('"listening"') && (clearTimeout(t), resolve()));
  server.on('exit', (c) => reject(new Error('server exited ' + c)));
});

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  – ' + detail : ''}`);
};
const browser = await chromium.launch();
const errors = [];
async function player(name, line) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 860 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${name}: ${e}`));
  await page.goto(line.url);
  await onboard(page, name);
  await page.goto(line.url);
  await page.waitForSelector('.screen-menu', { timeout: 20000 });
  return { ctx, page, name, line };
}
const secs = (txt) => {
  const m = /^(\d+):(\d+)$/.exec(txt.trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : Number(txt);
};
const clocks = (p) =>
  p.page.evaluate(() => ({
    mine: document.querySelector('[data-role="clock-player"] time')?.textContent ?? '',
    theirs: document.querySelector('[data-role="clock-ai"] time')?.textContent ?? '',
    moves: [...document.querySelectorAll('.move-list .mv')].map((m) => m.textContent.trim()).filter((t) => t && t !== '…'),
    net: document.querySelector('[data-role="net"]')?.hidden === false ? document.querySelector('[data-role="net"]').textContent : '',
  }));
const waitMoves = (p, n, timeout = 15000) =>
  p.page.waitForFunction((n) => [...document.querySelectorAll('.move-list .mv')].filter((m) => m.textContent.trim() && m.textContent.trim() !== '…').length >= n, n, { timeout });
const cappedClaims = async () => {
  const txt = await (await fetch(`http://127.0.0.1:${PORT}/metrics`)).text();
  return Number(/^cc_lag_claims_capped_total (\d+)/m.exec(txt)?.[1] ?? NaN);
};
async function move(p, from, to) {
  await p.page.click(`.square[data-square="${from}"]`);
  await p.page.click(`.square[data-square="${to}"]`);
}

try {
  const A = await player('Ayla', FAST);
  const B = await player('Bulut', SLOW);

  // ── a friend room across the two connections, 10+0 (no increment, so every lost second shows) ──
  await A.page.click('.mm-mode[data-mode="friend"]');
  await A.page.click('.mm-band [data-act="play"]');
  await A.page.waitForSelector('.lobby-friend [data-act="create"]:not([disabled])', { timeout: 15000 });
  await A.page.click('[data-tc="10+0"]');
  await A.page.click('[data-color="w"]');
  await A.page.click('[data-act="create"]');
  await A.page.waitForSelector('.lb-code');
  const code = (await A.page.locator('.lb-code').textContent()).trim().replace('-', '');
  await B.page.goto(`${SLOW.url}#join=${code}`);
  await B.page.waitForSelector('.lb-room .lb-player:nth-child(2)', { timeout: 20000 });
  await A.page.waitForSelector('.lb-room .lb-player:nth-child(2) b', { timeout: 20000 });
  await A.page.click('[data-act="ready"]');
  await B.page.click('[data-act="ready"]');
  await Promise.all([A.page.waitForSelector('.screen-game .piece', { timeout: 20000 }), B.page.waitForSelector('.screen-game .piece', { timeout: 20000 })]);
  check('a friend game starts across a 40 ms and a 350 ms connection', true);

  // ── eight moves, each answered as soon as it arrives ──
  const game = [
    [A, 'e2', 'e4'], [B, 'e7', 'e5'], [A, 'g1', 'f3'], [B, 'b8', 'c6'],
    [A, 'f1', 'c4'], [B, 'f8', 'c5'], [A, 'c2', 'c3'], [B, 'g8', 'f6'],
  ];
  let n = 0;
  for (const [p, from, to] of game) {
    if (n > 0) await waitMoves(p, n);
    await move(p, from, to);
    n++;
  }
  await Promise.all([waitMoves(A, n), waitMoves(B, n)]);
  await A.page.waitForTimeout(1200); // the last clock update crosses the slow line
  const a = await clocks(A);
  const b = await clocks(B);
  check('both screens list the same eight moves', a.moves.join(' ') === b.moves.join(' ') && a.moves.length === 8, a.moves.join(' '));
  const aW = secs(a.mine), bW = secs(b.theirs), aB = secs(a.theirs), bB = secs(b.mine);
  check('both screens show the same clocks (within 2 s)', Math.abs(aW - bW) <= 2 && Math.abs(aB - bB) <= 2, `white ${a.mine}/${b.theirs}  black ${a.theirs}/${b.mine}`);
  // four black replies on a 700 ms round trip: without lag compensation black would lose ≥ 4 × 0.7 s to the network alone
  check('lag compensation: the slow player is not charged for the network (≤ 3 s lost in 4 instant replies)', 600 - bB <= 3, `black ${b.mine} (lost ${600 - bB} s)`);
  await B.page.screenshot({ path: `${OUT}/network-slow-player.png` });

  // ── the slow player's connection drops for 8 s, then comes back ──
  SLOW.cut();
  await B.page.waitForFunction(() => document.querySelector('[data-role="net"]')?.hidden === false, null, { timeout: 15000 });
  check('the player who lost the connection is told (and that the clock keeps running)', /reconnect|offline|bağlan/i.test((await clocks(B)).net), (await clocks(B)).net);
  await A.page.waitForTimeout(8000);
  SLOW.restore();
  await B.page.waitForFunction(() => document.querySelector('[data-role="net"]')?.hidden !== false, null, { timeout: 30000 });
  const back = await clocks(B);
  check('after the drop the player is back in the same game with the same moves', back.moves.join(' ') === a.moves.join(' '), back.moves.join(' '));
  // from here white's page records the clocks the server sends, and can lie about its thinking time
  await A.page.evaluate(() => {
    window.__cheat = false;
    window.__clk = null;
    window.__turnAt = null;
    window.__think = 0;
    const send = WebSocket.prototype.send;
    WebSocket.prototype.send = function (d) {
      if (!this.__hooked) {
        this.__hooked = true;
        this.addEventListener('message', (e) => {
          try {
            const m = JSON.parse(e.data);
            const c = m.match?.clocks ?? m.clocks;
            if (c) window.__clk = { w: c.w, b: c.b };
            // white's turn began on this screen: its real thinking time starts here
            if (c?.running === 'w' && window.__turnAt == null) window.__turnAt = performance.now();
          } catch {}
        });
      }
      if (typeof d === 'string' && d.includes('"match.move"') && window.__turnAt != null) {
        if (window.__cheat) window.__think += performance.now() - window.__turnAt;
        window.__turnAt = null;
      }
      return send.call(this, window.__cheat && typeof d === 'string' ? d.replace(/"elapsedMs":\d+/, '"elapsedMs":0') : d);
    };
  });
  // play on: white moves, the returning player sees it and answers
  await move(A, 'd2', 'd4');
  await waitMoves(B, 9, 20000);
  await move(B, 'e5', 'd4');
  await waitMoves(A, 10, 20000);
  const a2 = await clocks(A);
  const b2 = await clocks(B);
  check('the game goes on after the reconnect (moves 9 and 10 on both screens)', a2.moves.length === 10 && a2.moves.join(' ') === b2.moves.join(' '), a2.moves.slice(-2).join(' '));
  check('clocks still agree after the drop (within 2 s)', Math.abs(secs(a2.theirs) - secs(b2.mine)) <= 2 && Math.abs(secs(a2.mine) - secs(b2.theirs)) <= 2, `white ${a2.mine}/${b2.theirs}  black ${a2.theirs}/${b2.mine}`);
  await B.page.screenshot({ path: `${OUT}/network-after-drop.png` });

  // ── a modified client: white thinks 5 s per move but tells the server it took no time at all ──
  await A.page.waitForTimeout(600);
  const capped0 = await cappedClaims();
  const before = await A.page.evaluate(() => window.__clk?.w);
  await A.page.evaluate(() => {
    window.__cheat = true;
    window.__think = 0;
  });
  await A.page.waitForTimeout(5000);
  await move(A, 'c3', 'd4');
  await waitMoves(B, 11, 20000);
  await move(B, 'c5', 'b4');
  await waitMoves(A, 12, 20000);
  await A.page.waitForTimeout(5000);
  await move(A, 'c1', 'd2');
  await waitMoves(B, 13, 20000);
  await A.page.waitForTimeout(600);
  const after = await A.page.evaluate(() => window.__clk?.w);
  const think = (await A.page.evaluate(() => window.__think)) / 1000;
  const charged = (before - after) / 1000;
  // the server charges the real thinking time plus the network, minus what it gives back. The old rule
  // gave back up to 1 s a move on the client's word (≈ 2 s less than the thinking over two moves);
  // now at most the measured round trip + 0.1 s a move (40 ms line: well under 0.5 s over two)
  check('a client claiming no thinking time gets back only the measured round trip', typeof before === 'number' && think > 9.5 && charged >= think - 0.5, `thought ${think.toFixed(2)} s, charged ${charged.toFixed(2)} s`);
  check('the server counts the inflated claims (metrics, no player data)', (await cappedClaims()) >= capped0 + 2, `${capped0} → ${await cappedClaims()}`);
  check('no page errors', errors.length === 0, errors.join(' | '));
} catch (e) {
  check('network run completed', false, String(e?.stack ?? e));
  for (const [i, c] of browser.contexts().entries()) await c.pages()[0]?.screenshot({ path: `${OUT}/network-fail-${i}.png` }).catch(() => undefined);
} finally {
  await browser.close();
  FAST.cut();
  SLOW.cut();
  FAST.server.close();
  SLOW.server.close();
  server.kill('SIGTERM');
}
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
if (failed) console.log(logs.slice(-20).join(''));
process.exit(failed ? 1 : 0);
