import { createRequire } from 'node:module';
const { chromium } = createRequire('/home/user/chessgame/package.json')('playwright');
// Match backdrop: warm smoke and two old war cloaks draped over the upper corners (left half drawn, right half mirrored):
// heavy folds, a worn woven pattern and frayed edges, matte cloth (no metal).
// Run: node scripts/build-match-backdrop.mjs out.png <curtain>  (then save as public/assets/ui/match/backdrop-<curtain>.webp
// and unity/ChessCivilizations/Assets/Resources/Art/Ui/match-backdrop-<curtain>.png).
// Curtains follow the host's civilization: navy (Japan), charcoal (Rome), crimson = faded bordeaux (Türks), teal (Egypt).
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
const TINT = {
  crimson: { h: 355, s: 0.8, l: 0.74, noise: '0.3 0.07 0.08', edge: '#1a0909' },
  navy: { h: 220, s: 0.55, l: 0.8, noise: '0.12 0.15 0.24', edge: '#0b0f18' },
  charcoal: { h: 28, s: 0.06, l: 0.9, noise: '0.2 0.19 0.18', edge: '#0d0c0b' },
  teal: { h: 178, s: 0.42, l: 0.74, noise: '0.08 0.2 0.2', edge: '#071211' },
}[curtain];
const tint = (hex) => { const [, s, l] = hex2hsl(hex); return hsl2hex(TINT.h, Math.min(1, s * TINT.s), Math.min(1, l * TINT.l)); };
// left half; the right half is its mirror image (the backdrop stays symmetric)
let folds = '', ridges = '';
// irregular velvet folds that start along the top and fall away to the outer edge
const W = [52, 30, 64, 38, 46, 70, 34, 58, 42, 66, 36, 50, 60, 40];
const C = ['#5a302b', '#311d1a', '#6a3a33', '#3a211d', '#573029', '#74423a', '#331e1b', '#633831', '#3e231f', '#6e3e36', '#351f1c', '#5c332d', '#673a33', '#371f1c'];
let x = -10;
for (let k = 0; k < W.length; k++) {
  const x0 = x + W[k] / 2, y1 = 230 + x0 * 0.62, bend = (k % 3) * 18 - 18;
  const d = `M${x0},-40 C${x0 + 14 + bend},${150 + x0 * 0.12} ${x0 * 0.5 + bend},${y1 - 80} -60,${y1 + 140}`;
  folds += `<path d="${d}" stroke="${tint(C[k])}" stroke-width="${W[k] + 6}" fill="none"/>`;
  // a heavy fold: a lit ridge on one side, a deep trough on the other
  ridges += `<path d="${d}" transform="translate(${-W[k] * 0.22},0)" stroke="#fff" stroke-opacity="${0.05 + (k % 4) * 0.025}" stroke-width="${3 + (k % 3)}" fill="none"/>`;
  ridges += `<path d="${d}" transform="translate(${W[k] * 0.42},0)" stroke="#000" stroke-opacity="0.38" stroke-width="${5 + (k % 2) * 3}" fill="none"/>`;
  x += W[k];
}
const half = `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="1080" viewBox="0 0 960 1080">
<defs>
 <radialGradient id="base" cx="1" cy="0.48" r="1.1"><stop offset="0" stop-color="#30261f"/><stop offset="0.6" stop-color="#261e19"/><stop offset="1" stop-color="#1d1713"/></radialGradient>
 <filter id="smoke"><feTurbulence type="fractalNoise" baseFrequency="0.006 0.009" numOctaves="4" seed="7"/><feColorMatrix values="0 0 0 0 0.24  0 0 0 0 0.19  0 0 0 0 0.15  0 0 0 0.9 -0.28"/></filter>
 <filter id="soft" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="11"/></filter>
 <filter id="velvet"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="3"/><feColorMatrix values="${TINT.noise.split(' ').map((v) => `0 0 0 0 ${v}`).join('  ')}  0 0 0 0.25 0"/><feComposite in2="SourceGraphic" operator="in"/></filter>
 <filter id="fray" x="-5%" y="-5%" width="110%" height="110%"><feTurbulence type="fractalNoise" baseFrequency="0.035 0.05" numOctaves="2" seed="11" result="t1"/>
  <feDisplacementMap in="SourceGraphic" in2="t1" scale="26" result="d1"/><feTurbulence type="fractalNoise" baseFrequency="0.5" numOctaves="1" seed="4" result="t2"/>
  <feDisplacementMap in="d1" in2="t2" scale="9"/></filter>
 <mask id="drape" maskUnits="userSpaceOnUse" x="-40" y="-40" width="1040" height="1160"><path d="M-30,-30 L640,-30 C600,110 500,240 390,350 C290,450 160,580 -30,690 Z" fill="#fff" filter="url(#fray)"/></mask>
 <filter id="ridge" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="3.5"/></filter>
 <pattern id="weave" width="16" height="11" patternUnits="userSpaceOnUse" patternTransform="rotate(-38)">
  <path d="M0,11 Q8,2 16,11 M-8,5.5 Q0,-3.5 8,5.5 M8,5.5 Q16,-3.5 24,5.5" stroke="#fff" stroke-opacity="0.5" stroke-width="1.3" fill="none"/></pattern>
 <linearGradient id="shade" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#000" stop-opacity="0.1"/><stop offset="0.6" stop-color="#000" stop-opacity="0.3"/><stop offset="1" stop-color="#000" stop-opacity="0.55"/></linearGradient>
 <radialGradient id="ember"><stop offset="0" stop-color="#d89048" stop-opacity="0.55"/><stop offset="1" stop-color="#e8a050" stop-opacity="0"/></radialGradient>
 <linearGradient id="valance" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#17120e" stop-opacity="0.8"/><stop offset="1" stop-color="#17120e" stop-opacity="0"/></linearGradient>
</defs>
<rect width="960" height="1080" fill="url(#base)"/>
<rect width="960" height="1080" filter="url(#smoke)" opacity="0.35"/>
<g mask="url(#drape)">
 <rect width="960" height="1080" fill="${tint('#3f2420')}"/>
 <g filter="url(#soft)">${folds}</g>
 <g filter="url(#ridge)">${ridges}</g>
 <rect width="960" height="1080" fill="url(#weave)" style="mix-blend-mode:overlay" opacity="0.85"/>
 <rect width="960" height="1080" fill="${tint('#4a2a25')}" filter="url(#velvet)"/>
 <rect width="960" height="1080" fill="url(#shade)"/>
</g>
<path d="M640,-10 C600,110 500,240 390,350 C290,450 160,580 -10,690" stroke="${TINT.edge}" stroke-width="16" fill="none" filter="url(#soft)" opacity="0.55"/>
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
