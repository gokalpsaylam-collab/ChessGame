import { createRequire } from 'node:module';
const { chromium } = createRequire('/home/user/chessgame/package.json')('playwright');
// Match backdrop: warm smoke and draped velvet curtains (left half drawn, right half mirrored).
// Run: node scripts/build-match-backdrop.mjs out.png [crimson|navy]  (then save as public/assets/ui/match/backdrop-<curtain>.webp
// and unity/ChessCivilizations/Assets/Resources/Art/Ui/match-backdrop-<curtain>.png). Crimson: Türks, Egypt, Rome; navy: Japan.
const out = process.argv[2];
const curtain = process.argv[3] || 'crimson';
// curtain colours: the drawn velvet is recoloured (hue, saturation, lightness) for each curtain; the smoke stays warm
const hex2hsl = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  const h = d === 0 ? 0 : mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
};
const hsl2hex = (h, s, l) => {
  const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = l - c / 2;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return '#' + [r, g, b].map((v) => Math.round((v + m) * 255).toString(16).padStart(2, '0')).join('');
};
const TINT = { crimson: { h: 357, s: 1.35, l: 0.78 }, navy: { h: 218, s: 0.95, l: 0.72 } }[curtain];
const tint = (hex) => { const [, s, l] = hex2hsl(hex); return hsl2hex(TINT.h, Math.min(1, s * TINT.s), Math.min(1, l * TINT.l)); };
// left half; the right half is its mirror image (the backdrop stays symmetric)
let folds = '';
// irregular velvet folds that start along the top and fall away to the outer edge
const W = [52, 30, 64, 38, 46, 70, 34, 58, 42, 66, 36, 50, 60, 40];
const C = ['#5a302b', '#311d1a', '#6a3a33', '#3a211d', '#573029', '#74423a', '#331e1b', '#633831', '#3e231f', '#6e3e36', '#351f1c', '#5c332d', '#673a33', '#371f1c'];
let x = -10;
for (let k = 0; k < W.length; k++) {
  const x0 = x + W[k] / 2, y1 = 230 + x0 * 0.62;
  folds += `<path d="M${x0},-40 C${x0 + 14},${150 + x0 * 0.12} ${x0 * 0.5},${y1 - 80} -60,${y1 + 140}" stroke="${tint(C[k])}" stroke-width="${W[k] + 6}" fill="none"/>`;
  x += W[k];
}
const half = `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="1080" viewBox="0 0 960 1080">
<defs>
 <radialGradient id="base" cx="1" cy="0.48" r="1.1"><stop offset="0" stop-color="#30261f"/><stop offset="0.6" stop-color="#261e19"/><stop offset="1" stop-color="#1d1713"/></radialGradient>
 <filter id="smoke"><feTurbulence type="fractalNoise" baseFrequency="0.006 0.009" numOctaves="4" seed="7"/><feColorMatrix values="0 0 0 0 0.24  0 0 0 0 0.19  0 0 0 0 0.15  0 0 0 0.9 -0.28"/></filter>
 <filter id="soft" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="11"/></filter>
 <filter id="velvet"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="3"/><feColorMatrix values="${curtain === 'navy' ? '0 0 0 0 0.1  0 0 0 0 0.14  0 0 0 0 0.26' : '0 0 0 0 0.34  0 0 0 0 0.08  0 0 0 0 0.08'}  0 0 0 0.25 0"/><feComposite in2="SourceGraphic" operator="in"/></filter>
 <clipPath id="drape"><path d="M-10,-10 L700,-10 C640,120 520,250 400,370 C300,470 170,600 -10,720 Z"/></clipPath>
 <linearGradient id="shade" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#000" stop-opacity="0.1"/><stop offset="0.6" stop-color="#000" stop-opacity="0.3"/><stop offset="1" stop-color="#000" stop-opacity="0.55"/></linearGradient>
 <radialGradient id="ember"><stop offset="0" stop-color="#d89048" stop-opacity="0.55"/><stop offset="1" stop-color="#e8a050" stop-opacity="0"/></radialGradient>
 <linearGradient id="valance" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#17120e" stop-opacity="0.8"/><stop offset="1" stop-color="#17120e" stop-opacity="0"/></linearGradient>
</defs>
<rect width="960" height="1080" fill="url(#base)"/>
<rect width="960" height="1080" filter="url(#smoke)" opacity="0.35"/>
<g clip-path="url(#drape)">
 <rect width="960" height="1080" fill="${tint('#3f2420')}"/>
 <g filter="url(#soft)">${folds}</g>
 <rect width="960" height="1080" fill="${tint('#4a2a25')}" filter="url(#velvet)"/>
 <rect width="960" height="1080" fill="url(#shade)"/>
</g>
<path d="M700,-10 C640,120 520,250 400,370 C300,470 170,600 -10,720" stroke="${curtain === 'navy' ? '#0b0f18' : '#1a0909'}" stroke-width="10" fill="none" filter="url(#soft)" opacity="0.7"/>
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
