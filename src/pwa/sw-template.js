/* Chess Civilizations service worker (built by vite.config.ts → dist/sw.js; the lists below are filled in at build).
 *
 * - install: the app shell (page, scripts, styles, fonts, the engine worker) is cached; a failure here keeps the old worker.
 * - activate: caches of older builds are removed.
 * - the page sends "fill" once it has loaded: the rest of the game's files (art) are then fetched in
 *   the background, one at a time, so the whole game opens without a network (the page skips it when the browser
 *   asks to save data). A stopped worker picks it up at the next "fill".
 * - fetch: same-origin GETs only. The page itself goes to the network first (a new build shows up at once) and falls
 *   back to the cache offline; everything else is cache-first (file names carry a content hash or never change).
 *   The online server (/api, /ws, /health) is never cached.
 * Files that go into the cache are asked for with 'no-cache': the server lets browsers keep a picture for an hour, and
 * a new build must not store the old one.
 * A new worker waits until every tab of the old build is closed, so a running game never mixes two builds.
 */
const VERSION = '__VERSION__';
const SHELL = __SHELL__;
const REST = __REST__;
const CACHE = `chess-civilizations-${VERSION}`;
const ONLINE = /\/(api|ws|health)(\/|$)/;
// the opening film and the music go straight to the network (byte-range requests; never cached)
const DIRECT = /\/assets\/(intro|music)\//;

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL.map((url) => new Request(url, { cache: 'no-cache' })))));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) if (key.startsWith('chess-civilizations-') && key !== CACHE) await caches.delete(key);
      await self.clients.claim();
    })(),
  );
});

async function fillRest() {
  const cache = await caches.open(CACHE);
  for (const url of REST) {
    try {
      if (await cache.match(url, { ignoreVary: true })) continue;
      const res = await fetch(url, { credentials: 'same-origin', cache: 'no-cache' });
      if (res.ok) await cache.put(url, res);
    } catch {
      if (!self.navigator.onLine) return; // offline again: stop, the files come on demand
    }
  }
}

let filling = null;
self.addEventListener('message', (event) => {
  if (event.data === 'fill') {
    filling ??= fillRest().finally(() => (filling = null));   // one run at a time, however many tabs ask
    event.waitUntil(filling);
  }
  if (event.data === 'cache-status') {
    event.waitUntil(
      (async () => {
        const cache = await caches.open(CACHE);
        const missing = [];
        for (const url of [...SHELL, ...REST]) if (!(await cache.match(url, { ignoreVary: true }))) missing.push(url);
        const total = SHELL.length + REST.length;
        event.source?.postMessage({ type: 'cache-status', have: total - missing.length, total, missing: missing.slice(0, 20), version: VERSION });
      })(),
    );
  }
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || ONLINE.test(url.pathname) || DIRECT.test(url.pathname)) return;
  if (req.mode === 'navigate') {
    event.respondWith(
      (async () => {
        try {
          const res = await fetch(req);
          if (res.ok) (await caches.open(CACHE)).put('./index.html', res.clone());
          return res;
        } catch {
          return (await caches.match('./index.html', { ignoreSearch: true, ignoreVary: true })) || Response.error();
        }
      })(),
    );
    return;
  }
  event.respondWith(
    (async () => {
      const hit = await caches.match(req, { ignoreSearch: true, ignoreVary: true });
      if (hit) return hit;
      const res = await fetch(req, { cache: 'no-cache' });
      if (res.ok && res.type === 'basic') (await caches.open(CACHE)).put(req, res.clone());
      return res;
    })(),
  );
});
