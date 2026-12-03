import { createRequire } from 'node:module';
const { chromium } = createRequire('/home/user/chessgame/package.json')('playwright');
// Match backdrop: warm smoke and draped velvet curtains (left half drawn, right half mirrored).
// Run: node scripts/build-match-backdrop.mjs out.png  (then save as public/assets/ui/match/backdrop.webp and
// unity/ChessCivilizations/Assets/Resources/Art/Ui/match-backdrop.png)
const out = process.argv[2];
// left half; the right half is its mirror image (the backdrop stays symmetric)
let folds = '';
// irregular velvet folds that start along the top and fall away to the outer edge
const W = [52, 30, 64, 38, 46, 70, 34, 58, 42, 66, 36, 50, 60, 40];
const C = ['#5a302b', '#311d1a', '#6a3a33', '#3a211d', '#573029', '#74423a', '#331e1b', '#633831', '#3e231f', '#6e3e36', '#351f1c', '#5c332d', '#673a33', '#371f1c'];
let x = -10;
for (let k = 0; k < W.length; k++) {
  const x0 = x + W[k] / 2, y1 = 230 + x0 * 0.62;
  folds += `<path d="M${x0},-40 C${x0 + 14},${150 + x0 * 0.12} ${x0 * 0.5},${y1 - 80} -60,${y1 + 140}" stroke="${C[k]}" stroke-width="${W[k] + 6}" fill="none"/>`;
  x += W[k];
}
const half = `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="1080" viewBox="0 0 960 1080">
<defs>
 <radialGradient id="base" cx="1" cy="0.48" r="1.1"><stop offset="0" stop-color="#30261f"/><stop offset="0.6" stop-color="#261e19"/><stop offset="1" stop-color="#1d1713"/></radialGradient>
 <filter id="smoke"><feTurbulence type="fractalNoise" baseFrequency="0.006 0.009" numOctaves="4" seed="7"/><feColorMatrix values="0 0 0 0 0.24  0 0 0 0 0.19  0 0 0 0 0.15  0 0 0 0.9 -0.28"/></filter>
 <filter id="soft" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="11"/></filter>
 <filter id="velvet"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="3"/><feColorMatrix values="0 0 0 0 0.3  0 0 0 0 0.12  0 0 0 0 0.1  0 0 0 0.25 0"/><feComposite in2="SourceGraphic" operator="in"/></filter>
 <clipPath id="drape"><path d="M-10,-10 L700,-10 C640,120 520,250 400,370 C300,470 170,600 -10,720 Z"/></clipPath>
 <linearGradient id="shade" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#000" stop-opacity="0.1"/><stop offset="0.6" stop-color="#000" stop-opacity="0.3"/><stop offset="1" stop-color="#000" stop-opacity="0.55"/></linearGradient>
 <radialGradient id="ember"><stop offset="0" stop-color="#d89048" stop-opacity="0.55"/><stop offset="1" stop-color="#e8a050" stop-opacity="0"/></radialGradient>
 <linearGradient id="valance" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#17120e" stop-opacity="0.8"/><stop offset="1" stop-color="#17120e" stop-opacity="0"/></linearGradient>
</defs>
<rect width="960" height="1080" fill="url(#base)"/>
<rect width="960" height="1080" filter="url(#smoke)" opacity="0.35"/>
<g clip-path="url(#drape)">
 <rect width="960" height="1080" fill="#3f2420"/>
 <g filter="url(#soft)">${folds}</g>
 <rect width="960" height="1080" fill="#4a2a25" filter="url(#velvet)"/>
 <rect width="960" height="1080" fill="url(#shade)"/>
</g>
<path d="M700,-10 C640,120 520,250 400,370 C300,470 170,600 -10,720" stroke="#1a0c0c" stroke-width="10" fill="none" filter="url(#soft)" opacity="0.7"/>
<rect width="960" height="110" fill="url(#valance)"/>
${[[70, 610, 3], [190, 900, 2.5], [40, 1010, 2], [300, 760, 2]].map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r * 3}" fill="url(#ember)"/>`).join('')}
</svg>`;
const html = `<body style="margin:0;background:#000"><div id="bd" style="display:flex;width:1920px;height:1080px">
 <div style="width:960px;height:1080px">${half}</div><div style="width:960px;height:1080px;transform:scaleX(-1)">${half}</div></div></body>`;
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1920, height: 1080 } });
await p.setContent(html);
await p.locator('#bd').screenshot({ path: out });
await b.close();
