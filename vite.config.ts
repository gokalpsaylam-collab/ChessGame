import { defineConfig, type Plugin } from 'vite';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

/** Writes dist/sw.js from src/pwa/sw-template.js with this build's file lists (see the template). */
function serviceWorker(): Plugin {
  let outDir = 'dist';
  return {
    name: 'chess-civilizations-sw',
    apply: 'build',
    configResolved(c) {
      outDir = c.build.outDir;
    },
    closeBundle() {
      const files: string[] = [];
      const walk = (dir: string) => {
        for (const name of readdirSync(dir)) {
          const p = join(dir, name);
          if (statSync(p).isDirectory()) walk(p);
          else files.push(relative(outDir, p).split(sep).join('/'));
        }
      };
      walk(outDir);
      // the opening film and the music are not stored offline (large; iOS fetches them in byte ranges, which a cached copy cannot answer)
      const skip = (f: string) => f === 'sw.js' || f.endsWith('.woff') || f === 'assets/brand/piyon.png' || f.startsWith('assets/intro/') || f.startsWith('assets/music/');
      const shell = (f: string) =>
        f === 'index.html' || f === 'manifest.webmanifest' || /^assets\/[^/]+\.(js|css|woff2)$/.test(f) || f.startsWith('assets/brand/');
      const list = files.filter((f) => !skip(f)).sort();
      const hash = createHash('sha256');
      for (const f of list) hash.update(f + ':' + statSync(join(outDir, f)).size + '\n');
      const url = (f: string) => './' + f;
      const sw = readFileSync('src/pwa/sw-template.js', 'utf8')
        .replace('__VERSION__', hash.digest('hex').slice(0, 12))
        .replace('__SHELL__', JSON.stringify(list.filter(shell).map(url)))
        .replace('__REST__', JSON.stringify(list.filter((f) => !shell(f)).map(url)));
      writeFileSync(join(outDir, 'sw.js'), sw);
    },
  };
}

// The online server (npm run server, port 8787) answers /api and /ws; in development Vite forwards them.
const api = process.env.ONLINE_SERVER ?? 'http://127.0.0.1:8787';
const proxy = { '/api': api, '/health': api, '/ws': { target: api.replace(/^http/, 'ws'), ws: true } };

export default defineConfig({
  base: './',
  plugins: [serviceWorker()],
  server: { proxy },
  preview: { proxy },
  build: { target: 'es2022', chunkSizeWarningLimit: 800 },
  worker: { format: 'es' },
  test: { include: ['tests/unit/**/*.test.ts'], testTimeout: 30000 },
} as any);
