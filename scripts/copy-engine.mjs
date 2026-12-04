// Copies the single-threaded "lite" Stockfish WASM build into public/engine so
// Vite serves it as a static Web Worker (no cross-origin isolation needed).
import { copyFileSync, mkdirSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'node_modules', 'stockfish', 'bin');
const dest = join(root, 'public', 'engine');
const files = ['stockfish-19-lite-single.js', 'stockfish-19-lite-single.wasm'];

if (!existsSync(src)) {
  console.warn('[copy-engine] stockfish package not found, skipping.');
  process.exit(0);
}
mkdirSync(dest, { recursive: true });
for (const f of files) copyFileSync(join(src, f), join(dest, f));
// GPL-3.0: ship the licence and say where the complete corresponding source is
const pkg = join(root, 'node_modules', 'stockfish');
copyFileSync(join(pkg, 'Copying.txt'), join(dest, 'COPYING.txt'));
const { version } = JSON.parse(readFileSync(join(pkg, 'package.json'), 'utf8'));
writeFileSync(
  join(dest, 'SOURCE.txt'),
  `Stockfish engine (Stockfish.js ${version}, "lite single-threaded" WASM build)\n` +
    `Licence: GNU General Public License v3 (see COPYING.txt in this folder).\n\n` +
    `Complete corresponding source code:\n` +
    `  - Stockfish.js repository (C++ source in src/, build script build.js), release ${version}:  https://github.com/nmrugg/stockfish.js\n` +
    `  - the npm package this build was taken from:  https://www.npmjs.com/package/stockfish/v/${version}\n` +
    `  - upstream engine:  https://github.com/official-stockfish/Stockfish\n` +
    `Build: see "Compiling" in the package README (emscripten, node build.js).\n`,
);
console.log('[copy-engine] Stockfish engine copied to public/engine');
