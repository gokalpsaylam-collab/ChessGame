// Gold laurel ring around the match portraits (transparent centre); used by the web game and Unity.
import { createRequire } from 'node:module';
const { chromium } = createRequire('/home/user/chessgame/package.json')('playwright');
// Run: node scripts/build-match-laurel.mjs out.png  (-> public/assets/ui/match/laurel-ring.webp, Unity Art/Ui/laurel-ring.png)
const out = process.argv[2];
const R = 250, C = 256;
let leaves = '';
const N = 60;
for (let i = 0; i < N; i++) {
  const a = (i / N) * 360;
  for (const side of [-1, 1]) {
    // two rows of leaves along the band, tilted along the ring like a wreath
    leaves += `<g transform="rotate(${a} ${C} ${C}) translate(${C} ${C - R + 21}) rotate(${side * 38})"><ellipse cx="${side * 6}" cy="0" rx="13" ry="5.6" fill="url(#leaf)" stroke="#5a3e18" stroke-width="0.8"/><path d="M${side * 6 - 11},0 L${side * 6 + 11},0" stroke="#7a5a28" stroke-width="0.8"/></g>`;
  }
}
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
<defs>
 <linearGradient id="band" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f0d9a2"/><stop offset="0.35" stop-color="#b08a4e"/><stop offset="0.6" stop-color="#e3c58a"/><stop offset="1" stop-color="#7a5a2c"/></linearGradient>
 <linearGradient id="leaf" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f3dfaa"/><stop offset="0.5" stop-color="#c9a466"/><stop offset="1" stop-color="#86642f"/></linearGradient>
 <filter id="sh"><feDropShadow dx="0" dy="2" stdDeviation="2" flood-color="#000" flood-opacity="0.55"/></filter>
</defs>
<g filter="url(#sh)">
 <circle cx="${C}" cy="${C}" r="${R - 4}" fill="none" stroke="url(#band)" stroke-width="8"/>
 <circle cx="${C}" cy="${C}" r="${R - 38}" fill="none" stroke="url(#band)" stroke-width="7"/>
 <circle cx="${C}" cy="${C}" r="${R - 21}" fill="none" stroke="#3a2812" stroke-width="26" opacity="0.55"/>
 ${leaves}
</g></svg>`;
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 512, height: 512 } });
await p.setContent(`<body style="margin:0;background:transparent"><div id="r" style="width:512px;height:512px">${svg}</div></body>`);
await p.locator('#r').screenshot({ path: out, omitBackground: true });
await b.close();
