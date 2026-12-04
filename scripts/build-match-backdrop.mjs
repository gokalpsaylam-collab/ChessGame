import { createRequire } from 'node:module';
const { chromium } = createRequire('/home/user/chessgame/package.json')('playwright');
// Match backdrop, base layer only: the dark, warm, smoky hall with a few faint embers – no cloth. The worn warrior
// cloaks are a separate layer (scripts/build-match-cloaks.py → public/assets/ui/match/cloak-*.webp) and the haze on
// top of them is CSS, so the base is the same for every civilization.
// Run: node scripts/build-match-backdrop.mjs out.png  (then save as public/assets/ui/match/backdrop-base.webp and
// unity/ChessCivilizations/Assets/Resources/Art/Ui/match-backdrop-base.png).
const out = process.argv[2];
const embers = [[140, 610, 3], [380, 900, 2.5], [80, 1010, 2], [600, 760, 2], [1780, 640, 3], [1540, 880, 2.5], [1860, 980, 2], [1300, 770, 2], [930, 1040, 2], [250, 430, 1.6], [1700, 420, 1.6]];
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1920" height="1080" viewBox="0 0 1920 1080">
<defs>
 <radialGradient id="base" cx="0.5" cy="0.45" r="0.75"><stop offset="0" stop-color="#2d241e"/><stop offset="0.55" stop-color="#211a16"/><stop offset="1" stop-color="#140f0c"/></radialGradient>
 <filter id="smoke" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="0.0032 0.0055" numOctaves="5" seed="13"/>
  <feColorMatrix values="0 0 0 0 0.26  0 0 0 0 0.21  0 0 0 0 0.17  0 0 0 1.1 -0.36"/></filter>
 <filter id="smoke2" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="0.009 0.014" numOctaves="3" seed="29"/>
  <feColorMatrix values="0 0 0 0 0.05  0 0 0 0 0.04  0 0 0 0 0.03  0 0 0 1.2 -0.45"/></filter>
 <radialGradient id="ember"><stop offset="0" stop-color="#d89048" stop-opacity="0.5"/><stop offset="1" stop-color="#e8a050" stop-opacity="0"/></radialGradient>
</defs>
<rect width="1920" height="1080" fill="url(#base)"/>
<rect width="1920" height="1080" filter="url(#smoke)" opacity="0.45"/>
<rect width="1920" height="1080" filter="url(#smoke2)" opacity="0.5"/>
${embers.map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r * 3}" fill="url(#ember)"/>`).join('')}
</svg>`;
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1920, height: 1080 } });
await p.setContent(`<body style="margin:0">${svg}</body>`);
await p.locator('svg').screenshot({ path: out });
await b.close();
