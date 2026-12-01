/**
 * Chess Civilizations – piece set design (SVG source for every piece).
 *
 * One shared "collector" piece family drawn as turned (lathe) forms with
 * volume shading, lit from the upper left. Ivory vs ebony bodies, antique-gold
 * bands, and a small, controlled ornament per civilization that never changes
 * the classic silhouette.
 *
 * Canvas: 512×512, centre x = 256, baseline y = 488 (shadow below). Heights are
 * fixed per piece type so every civilization has identical proportions:
 *   king 82% · queen 77% · bishop 72% · knight 70% · rook 66% · pawn 64%.
 */
export const CX = 256;
export const B = 488;
const K = 0.17; // ellipse ratio for the 2.5D view of round sections
/** Horizontal fullness of every body above the plinth (stout collector pieces). */
const W = 1.34;
const widen = (prof) => prof.map(([y, r], i) => (i < PLINTH.length ? [y, r] : [y, r * W]));
const SX = `transform="translate(${256} 0) scale(${W} 1) translate(-256 0)"`;

/* ───────── materials ───────── */
const MAT = {
  w: {
    body: [[0, '#a8916a'], [0.16, '#dcc9a5'], [0.36, '#fbf3e2'], [0.55, '#efe2c6'], [0.8, '#c9b18a'], [1, '#937b55']],
    outline: '#4f3f27',
    cap: ['#fffaf0', '#e8d9bb'],
    groove: 'rgba(92, 70, 38, 0.55)',
    gloss: 0.18,
  },
  b: {
    body: [[0, '#5b5f66'], [0.14, '#3c3f45'], [0.36, '#25272b'], [0.62, '#18191c'], [0.85, '#0e0f11'], [1, '#07080a']],
    outline: '#7a8089',
    cap: ['#4a4e55', '#1c1e21'],
    groove: 'rgba(0, 0, 0, 0.6)',
    gloss: 0.1,
  },
};
const GOLD = [[0, '#5c4318'], [0.18, '#a8833a'], [0.36, '#e6c97f'], [0.5, '#c39d4d'], [0.75, '#86642a'], [1, '#4d3712']];

const grad = (id, stops, x2 = 1, y2 = 0) =>
  `<linearGradient id="${id}" x1="0" y1="0" x2="${x2}" y2="${y2}">${stops.map(([o, c]) => `<stop offset="${o}" stop-color="${c}"/>`).join('')}</linearGradient>`;

/* ───────── geometry helpers ───────── */
/** Catmull-Rom through points → smooth cubic path segments (excluding the initial M). */
function spline(pts) {
  let d = '';
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[i + 2] ?? p2;
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += ` C${c1[0].toFixed(1)} ${c1[1].toFixed(1)} ${c2[0].toFixed(1)} ${c2[1].toFixed(1)} ${p2[0].toFixed(1)} ${p2[1].toFixed(1)}`;
  }
  return d;
}

/** Silhouette of a turned form. profile: [y, r] from bottom to top. */
function lathe(profile) {
  const right = profile.map(([y, r]) => [CX + r, y]);
  const left = [...profile].reverse().map(([y, r]) => [CX - r, y]);
  const [y0, r0] = profile[0];
  const [yt, rt] = profile[profile.length - 1];
  let d = `M${CX - r0} ${y0} A${r0} ${r0 * K} 0 0 0 ${CX + r0} ${y0}`;
  d += spline(right);
  d += rt > 0 ? ` A${rt} ${rt * K} 0 0 0 ${CX - rt} ${yt}` : '';
  d += ` L${left[0][0]} ${left[0][1]}` + spline(left) + ' Z';
  return d;
}

/** Front-facing band between y1 (top) and y2 (bottom) around radius r. */
const band = (y1, y2, r) => `M${CX - r} ${y1} A${r} ${r * K} 0 0 0 ${CX + r} ${y1} L${CX + r} ${y2} A${r} ${r * K} 0 0 1 ${CX - r} ${y2} Z`;
/** Visible top ellipse of a section. */
const topCap = (y, r) => `<ellipse cx="${CX}" cy="${y}" rx="${r}" ry="${(r * K).toFixed(1)}"`;

/* ───────── shared plinth ───────── */
const PLINTH = [[B, 132], [B - 8, 134], [B - 20, 131], [B - 26, 120], [B - 34, 114], [B - 44, 116], [B - 52, 108]];
const PLINTH_BAND = [B - 40, B - 25, 120]; // y1, y2, r

/* ───────── piece forms ───────── */
// Each returns { body: path (main material), parts: [svg strings drawn after body], bands: [[y1,y2,r]], clip: path, rBand: radius of the collar for motifs }
const FORMS = {
  p: () => {
    const prof = [...PLINTH, [430, 82], [404, 64], [366, 52], [326, 46], [300, 50], [290, 66], [281, 66], [274, 46]];
    return {
      body: lathe(widen(prof)),
      sphere: { cx: CX, cy: 218, r: 66 },
      bands: [PLINTH_BAND, [287, 283, 91]],
      collar: [287, 283, 91],
      flutes: [430, 300],
      top: 162,
    };
  },
  r: () => {
    const prof = [...PLINTH, [430, 94], [404, 88], [330, 82], [254, 84], [232, 96], [218, 108]];
    const merlons = `M146 220 L146 150 L190 150 L190 174 L232 174 L232 150 L280 150 L280 174 L322 174 L322 150 L366 150 L366 220 Z`;
    return {
      body: lathe(widen(prof)),
      extra: merlons,
      bands: [PLINTH_BAND, [233, 227, 134]],
      collar: [233, 227, 134],
      flutes: [430, 250],
      window: true,
      top: 150,
    };
  },
  b: () => {
    const prof = [...PLINTH, [430, 80], [402, 62], [350, 52], [302, 56], [288, 74], [276, 74], [266, 54]];
    const mitre = `M${CX} 140 C${CX + 54} 170 ${CX + 70} 220 ${CX + 52} 262 C${CX + 30} 274 ${CX - 30} 274 ${CX - 52} 262 C${CX - 70} 220 ${CX - 54} 170 ${CX} 140 Z`;
    return {
      body: lathe(widen(prof)),
      extra: mitre,
      ball: { cx: CX, cy: 132, r: 15 },
      slit: true,
      bands: [PLINTH_BAND, [285, 279, 102]],
      collar: [285, 279, 102],
      flutes: [430, 300],
      top: 117,
    };
  },
  n: () => {
    const prof = [...PLINTH, [430, 92], [414, 84], [404, 86]];
    const k = 3.9;
    const m = (x, y) => `${(CX + (x - 50) * k).toFixed(1)} ${(128 + (y - 10) * k).toFixed(1)}`;
    const head = `M${m(68, 85.5)} L${m(31, 85.5)} C${m(31, 73)} ${m(38, 64)} ${m(45, 57)} C${m(40, 57.5)} ${m(33, 58.5)} ${m(28, 54)} C${m(24.5, 50.5)} ${m(26, 44)} ${m(30.5, 40)} L${m(38, 33)} C${m(40, 25)} ${m(45, 19.5)} ${m(52, 17.5)} L${m(54.5, 10)} L${m(59.5, 17.5)} C${m(70, 23)} ${m(74.5, 38)} ${m(73, 57)} C${m(72.3, 68)} ${m(70, 77)} ${m(68, 85.5)} Z`;
    const mane = `M${m(59.5, 17.5)} C${m(70, 23)} ${m(74.5, 38)} ${m(73, 57)} C${m(72.3, 68)} ${m(70, 77)} ${m(68, 85.5)} L${m(62, 85.5)} C${m(65, 70)} ${m(67, 50)} ${m(63, 34)} C${m(61, 27)} ${m(59, 22)} ${m(57, 19)} Z`;
    return {
      body: lathe(widen(prof)),
      head,
      mane,
      eye: m(43.5, 32),
      nostril: m(29.5, 49),
      bridle: [m(44, 56), m(60, 40)],
      bands: [PLINTH_BAND, [409, 405, 118]],
      collar: [409, 405, 118],
      top: 128,
    };
  },
  q: () => {
    const prof = [...PLINTH, [430, 84], [402, 64], [340, 54], [290, 58], [272, 76], [262, 82], [252, 76], [236, 66], [214, 66], [198, 80], [186, 92]];
    const pts = [[164, 186], [176, 122], [212, 160], [234, 112], [256, 150], [278, 112], [300, 160], [336, 122], [348, 186]];
    const crown = `M${pts.map(([x, y]) => `${x} ${y}`).join(' L')} Z`;
    return {
      body: lathe(widen(prof)),
      extra: crown,
      balls: [[173, 117, 15], [231, 107, 15], [253, 113, 17], [275, 107, 15], [333, 117, 15]],
      bands: [PLINTH_BAND, [269, 265, 110], [191, 185, 126]],
      collar: [269, 265, 110],
      flutes: [430, 290],
      top: 97,
    };
  },
  k: () => {
    const prof = [...PLINTH, [430, 86], [402, 66], [334, 58], [276, 62], [258, 80], [248, 86], [238, 78], [222, 76], [204, 86], [188, 98], [178, 100]];
    const dome = `M${CX - 62} 180 C${CX - 58} 150 ${CX - 30} 138 ${CX} 136 C${CX + 30} 138 ${CX + 58} 150 ${CX + 62} 180 Z`;
    const cross = `M${CX - 14} 140 L${CX - 14} 118 L${CX - 40} 118 L${CX - 40} 96 L${CX - 14} 96 L${CX - 14} 72 L${CX + 14} 72 L${CX + 14} 96 L${CX + 40} 96 L${CX + 40} 118 L${CX + 14} 118 L${CX + 14} 140 Z`;
    return {
      body: lathe(widen(prof)),
      extra: dome,
      cross,
      bands: [PLINTH_BAND, [255, 251, 115], [189, 183, 134]],
      collar: [255, 251, 115],
      flutes: [430, 270],
      top: 72,
    };
  },
};

/* ───────── civilization ornaments (small, readable, gold or carved) ───────── */
function ornaments(civ, f, side, simple) {
  if (simple) return '';
  { const [a, b, r] = f.collar; const mid = (a + b) / 2; f = { ...f, collar: [mid - 7, mid + 7, r + 3] }; }
  const [py1, py2, pr] = PLINTH_BAND;
  const plY = B - 13; // plinth face centre
  const out = [];
  const gold = 'url(#gold)';
  const carve = MAT[side].groove;
  if (civ === 'turkish') {
    // geometric carving: a chain of diamonds on the plinth face + engraved zig-zag on the collar band
    for (let i = -3; i <= 3; i++) {
      const x = CX + i * 30;
      out.push(`<path d="M${x} ${plY - 7} L${x + 9} ${plY} L${x} ${plY + 7} L${x - 9} ${plY} Z" fill="${gold}" stroke="#3a2a0e" stroke-width="1.4"/>`);
    }
    const [cy1, cy2, cr] = f.collar;
    let z = `M${CX - cr + 8} ${cy2 - 2}`;
    for (let x = CX - cr + 8, up = true; x < CX + cr - 8; x += 12, up = !up) z += ` L${x + 12} ${up ? cy1 + 3 : cy2 - 2}`;
    out.push(`<path d="${z}" fill="none" stroke="#4d3712" stroke-width="2.2" stroke-linejoin="round"/>`);
  }
  if (civ === 'japanese') {
    // lacquer gloss streak + seigaiha waves on the plinth + rivet fittings on the collar
    out.push(`<path d="${f.body}" fill="url(#lacquer)" clip-path="url(#bodyclip)"/>`);
    for (let i = -3; i <= 3; i++) {
      const x = CX + i * 30;
      for (const r of [11, 6]) out.push(`<path d="M${x - r} ${plY + 6} A${r} ${r} 0 0 1 ${x + r} ${plY + 6}" fill="none" stroke="${carve}" stroke-width="2.6"/>`);
    }
    const [cy1, cy2, cr] = f.collar;
    for (const x of [CX - cr * 0.62, CX, CX + cr * 0.62]) out.push(`<circle cx="${x}" cy="${(cy1 + cy2) / 2 + 2}" r="3.6" fill="#f3dc9c" stroke="#4d3712" stroke-width="1.2"/>`);
  }
  if (civ === 'roman') {
    // classical fluting on the shaft + laurel leaves on the plinth
    if (f.flutes) {
      const [yb, yt] = f.flutes;
      for (let i = -3; i <= 3; i++) out.push(`<line x1="${CX + i * 13}" y1="${yb}" x2="${CX + i * 11}" y2="${yt}" stroke="${carve}" stroke-width="3" clip-path="url(#bodyclip)"/>`);
    }
    for (let i = -4; i <= 4; i++) {
      const x = CX + i * 24;
      const rot = i < 0 ? -35 : i > 0 ? 35 : 0;
      out.push(`<ellipse cx="${x}" cy="${plY}" rx="5" ry="10" transform="rotate(${rot} ${x} ${plY})" fill="${gold}" stroke="#4d3712" stroke-width="1"/>`);
    }
  }
  if (civ === 'egyptian') {
    // lotus petals rising from the plinth band + papyrus stripes on the collar band
    for (let i = -2; i <= 2; i++) {
      const x = CX + i * 34;
      const h = i === 0 ? 34 : 28;
      out.push(`<path d="M${x - 13} ${py1 + 2} C${x - 12} ${py1 - h * 0.6} ${x - 4} ${py1 - h} ${x} ${py1 - h} C${x + 4} ${py1 - h} ${x + 12} ${py1 - h * 0.6} ${x + 13} ${py1 + 2} Z" fill="${gold}" stroke="#4d3712" stroke-width="1.4"/>`);
    }
    const [cy1, cy2, cr] = f.collar;
    for (let x = CX - cr + 12; x < CX + cr - 8; x += 14) out.push(`<rect x="${x}" y="${cy1 + 2}" width="5" height="${cy2 - cy1 - 3}" fill="#4d3712" opacity=".75"/>`);
  }
  return out.join('');
}

/* ───────── assemble ───────── */
export function pieceSvg(civ, side, type, { simple = false } = {}) {
  const f = FORMS[type]();
  const m = MAT[side];
  const outline = `stroke="${m.outline}" stroke-width="${simple ? 8 : side === 'b' ? 3.5 : 4}" stroke-linejoin="round"`;
  const rim = side === 'b' ? `<path d="${f.body}" fill="none" stroke="url(#rim)" stroke-width="5"/>` : '';
  const body = `<path d="${f.body}" fill="url(#body)" ${outline}/>`;
  const gloss = `<path d="${f.body}" fill="url(#toplight)" clip-path="url(#bodyclip)"/>`;
  const parts = [];
  // shapes drawn on top of the turned body
  if (f.extra) {
    parts.push(`<path d="${f.extra}" ${SX} fill="url(#body)" ${outline}/>`);
    if (side === 'b') parts.push(`<path d="${f.extra}" ${SX} fill="none" stroke="url(#rim)" stroke-width="4"/>`);
  }
  if (f.sphere) {
    const { cx, cy, r } = f.sphere;
    parts.push(`<circle cx="${cx}" cy="${cy}" r="${r}" fill="url(#sphere)" ${outline}/>`);
    if (side === 'b') parts.push(`<circle cx="${cx}" cy="${cy}" r="${r - 2}" fill="none" stroke="url(#rim)" stroke-width="4"/>`);
  }
  if (f.head) {
    parts.push(`<g ${SX}>`);
    // knight: a darker extruded copy behind, then the head, mane and details
    parts.push(`<path d="${f.head}" transform="translate(12 5)" fill="${side === 'w' ? '#8e7650' : '#060607'}" ${outline}/>`);
    parts.push(`<path d="${f.head}" fill="url(#body)" ${outline}/>`);
    parts.push(`<path d="${f.head}" fill="url(#toplight)"/>`);
    parts.push(`<path d="${f.mane}" fill="${side === 'w' ? 'rgba(120,95,58,.45)' : 'rgba(110,116,124,.35)'}"/>`);
    if (side === 'b') parts.push(`<path d="${f.head}" fill="none" stroke="url(#rim)" stroke-width="4"/>`);
    const [ex, ey] = f.eye.split(' ').map(Number);
    parts.push(`<ellipse cx="${ex}" cy="${ey}" rx="8" ry="6" fill="${side === 'w' ? '#3b2f1d' : '#c9a24e'}"/>`);
    const [nx, ny] = f.nostril.split(' ').map(Number);
    parts.push(`<ellipse cx="${nx}" cy="${ny}" rx="5" ry="4" fill="${m.groove}"/>`);
    const [[ax, ay], [bx, by]] = f.bridle.map((p) => p.split(' ').map(Number));
    parts.push(`<path d="M${ax} ${ay} L${bx} ${by}" stroke="#4d3712" stroke-width="13" stroke-linecap="round"/><path d="M${ax} ${ay} L${bx} ${by}" stroke="url(#gold)" stroke-width="8" stroke-linecap="round"/>`);
    parts.push('</g>');
  }
  if (f.window) parts.push(`<path d="M${CX - 20} 340 L${CX - 20} 296 A20 20 0 0 1 ${CX + 20} 296 L${CX + 20} 340 Z" fill="${m.groove}" stroke="url(#gold)" stroke-width="4"/>`);
  if (f.ball) parts.push(`<circle cx="${f.ball.cx}" cy="${f.ball.cy}" r="${f.ball.r}" fill="url(#gold)" stroke="#4d3712" stroke-width="2"/>`);
  if (f.slit) parts.push(`<path d="M${CX + 30} 176 L${CX - 16} 228" stroke="${side === 'w' ? '#3b2f1d' : '#000'}" stroke-width="11" stroke-linecap="round"/><path d="M${CX + 34} 180 L${CX - 12} 232" stroke="${side === 'w' ? 'rgba(255,255,255,.55)' : 'rgba(170,176,184,.45)'}" stroke-width="3" stroke-linecap="round"/>`);
  if (f.balls) for (const [x, y, r] of f.balls) parts.push(`<circle cx="${CX + (x - CX) * W}" cy="${y}" r="${r}" fill="url(#gold)" stroke="#4d3712" stroke-width="2"/>`);
  if (f.cross) parts.push(`<path d="${f.cross}" fill="url(#body)" ${outline}/><path d="${f.cross}" fill="none" stroke="url(#gold)" stroke-width="3" opacity=".9"/>`);
  // gold bands (antique, thin) – drawn over the body
  // normalise every band to a readable thickness (top < bottom)
  const bands = (f.bands ?? [])
    .map(([a, b, r]) => {
      const mid = (a + b) / 2;
      const h = r === PLINTH_BAND[2] ? 16 : 14;
      return `<path d="${band(mid - h / 2, mid + h / 2, r + 3)}" fill="url(#gold)" stroke="#3a2a0e" stroke-width="1.6"/>`;
    })
    .join('');
  // visible top of the plinth step for the 2.5D read
  const capY = PLINTH[PLINTH.length - 1][0];
  const cap = `${topCap(capY, 96)} fill="url(#cap)" opacity="${side === 'w' ? 0.55 : 0.35}"/>`;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
<defs>
  ${grad('body', m.body)}
  ${grad('gold', GOLD)}
  ${grad('cap', [[0, m.cap[0]], [1, m.cap[1]]])}
  <linearGradient id="toplight" x1="0" y1="0" x2="0.35" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="${m.gloss}"/><stop offset=".45" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="${side === 'w' ? 0.12 : 0.2}"/></linearGradient>
  <linearGradient id="rim" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#b9c0c8" stop-opacity=".85"/><stop offset=".25" stop-color="#7d838b" stop-opacity=".25"/><stop offset="1" stop-color="#000" stop-opacity="0"/></linearGradient>
  <linearGradient id="lacquer" x1="0" y1="0" x2="1" y2="0"><stop offset=".22" stop-color="#fff" stop-opacity="0"/><stop offset=".3" stop-color="#fff" stop-opacity="${side === 'w' ? 0.45 : 0.32}"/><stop offset=".36" stop-color="#fff" stop-opacity="0"/></linearGradient>
  <radialGradient id="sphere" cx=".36" cy=".32" r=".75">${m.body.map(([o, c], i) => `<stop offset="${[0, 0.25, 0.5, 0.7, 0.88, 1][i]}" stop-color="${m.body[[2, 3, 4, 4, 5, 5][i]][1]}"/>`).join('')}</radialGradient>
  <clipPath id="bodyclip"><path d="${f.body}"/></clipPath>
  <filter id="soft" x="-20%" y="-200%" width="140%" height="500%"><feGaussianBlur stdDeviation="6"/></filter>
</defs>
<ellipse cx="${CX}" cy="${B + 4}" rx="122" ry="13" fill="#000" opacity=".38" filter="url(#soft)"/>
${body}${gloss}${rim}${cap}${bands}${parts.join('')}${ornaments(civ, f, side, simple)}
</svg>`;
}

export const CIVS = ['turkish', 'japanese', 'egyptian', 'roman'];
export const TYPES = ['k', 'q', 'b', 'n', 'r', 'p'];
export const TYPE_NAME = { k: 'king', q: 'queen', b: 'bishop', n: 'knight', r: 'rook', p: 'pawn' };
export const TOPS = Object.fromEntries(TYPES.map((t) => [t, FORMS[t]().top]));
