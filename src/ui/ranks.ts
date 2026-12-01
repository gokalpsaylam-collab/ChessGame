/**
 * Rank insignia – one distinct badge per title, built from its catalog
 * definition: outline shape, metal, chess emblem, pips and laurel. Pure SVG,
 * so it stays crisp at any size.
 */
import { TITLES, findById, type RankEmblem, type RankMetal, type RankShape, type TitleDef } from '../profile/catalog';

const METALS: Record<RankMetal, [string, string, string]> = {
  // [highlight, mid, shadow]
  iron: ['#a3a9b0', '#5d636b', '#2a2e33'],
  bronze: ['#e2b48a', '#a2683c', '#4e2c14'],
  silver: ['#f4f6f8', '#aeb5bd', '#5d646c'],
  titanium: ['#d3dde6', '#7d8a97', '#323a43'],
  gold: ['#f6e3ad', '#c59a4a', '#6a4c1c'],
};

function starPath(cx: number, cy: number, points: number, outer: number, inner: number): string {
  let d = '';
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 ? inner : outer;
    const a = (Math.PI * i) / points - Math.PI / 2;
    d += `${i ? 'L' : 'M'}${(cx + r * Math.cos(a)).toFixed(2)} ${(cy + r * Math.sin(a)).toFixed(2)}`;
  }
  return d + 'Z';
}

/** Outline of the badge; `k` scales it (inner field = smaller copy). */
function shapePath(shape: RankShape, k: number): string {
  const cx = 32;
  const cy = 31;
  const s = (v: number) => (v * k).toFixed(2);
  switch (shape) {
    case 'round':
      return `M${cx - 26 * k} ${cy}a${s(26)} ${s(26)} 0 1 0 ${s(52)} 0a${s(26)} ${s(26)} 0 1 0 ${s(-52)} 0Z`;
    case 'shield':
      return `M${cx} ${cy - 28 * k}L${cx + 24 * k} ${cy - 20 * k}V${cy + 1 * k}C${cx + 24 * k} ${cy + 15 * k} ${cx + 13 * k} ${cy + 24 * k} ${cx} ${cy + 29 * k}C${cx - 13 * k} ${cy + 24 * k} ${cx - 24 * k} ${cy + 15 * k} ${cx - 24 * k} ${cy + 1 * k}V${cy - 20 * k}Z`;
    case 'hex': {
      const pts = Array.from({ length: 6 }, (_, i) => {
        const a = (Math.PI / 3) * i - Math.PI / 2;
        return `${(cx + 28 * k * Math.cos(a)).toFixed(2)},${(cy + 28 * k * Math.sin(a)).toFixed(2)}`;
      });
      return `M${pts.join('L')}Z`;
    }
    case 'star':
      return starPath(cx, cy, 8, 30 * k, 24 * k);
  }
}

/** Chess emblems drawn in a 64×64 box around (32, 29). */
const EMBLEMS: Record<RankEmblem, string> = {
  pawn: '<circle cx="32" cy="20" r="5.2"/><path d="M28.5 25.5h7c-.6 3 1.8 6.4 3.2 10.5H25.3c1.4-4.1 3.8-7.5 3.2-10.5Z"/><rect x="23" y="36.5" width="18" height="4" rx="1.5"/>',
  knight:
    '<path d="M24.5 40.5h17c.4-6.6-.4-12.4-3.6-16.6-2.3-3-5.4-4.9-8.6-5.5l-1-3.2-2.2 3.6c-3 1.6-5 4.4-5.6 8l4.4-.6c.9 2.2-.4 4.2-1.8 6.4-1.3 2.1-1.4 4.6 1.4 7.9Z"/><circle cx="28.8" cy="22.8" r="1.1" fill="#000" fill-opacity=".55"/>',
  bishop:
    '<circle cx="32" cy="13.5" r="2.4"/><path d="M32 16c-4.6 3.6-7 8.2-5.8 12.5h11.6C39 24.2 36.6 19.6 32 16Z"/><path d="M33.8 19.5l-3.6 5.4" stroke="#000" stroke-opacity=".45" stroke-width="1.6"/><path d="M27.8 30h8.4l1.4 6.8H26.4Z"/><rect x="23" y="37" width="18" height="4" rx="1.5"/>',
  rook: '<path d="M23.5 14h4v3.2h2.6V14h3.8v3.2h2.6V14h4v8h-2.8l1.2 14.5H25.1L26.3 22h-2.8Z"/><rect x="22.5" y="37" width="19" height="4" rx="1.5"/>',
  queen:
    '<circle cx="22.5" cy="15.5" r="2"/><circle cx="32" cy="12.5" r="2"/><circle cx="41.5" cy="15.5" r="2"/><path d="M22.5 17.5l3.6 12h11.8l3.6-12-5.4 6.2L32 14.5l-4.1 9.2Z"/><path d="M26.6 30.5h10.8l1.4 6.5H25.2Z"/><rect x="23" y="37.5" width="18" height="4" rx="1.5"/>',
  king: '<path d="M30.8 9h2.4v3h3v2.4h-3v3h-2.4v-3h-3V12h3Z"/><path d="M26 19.5c1.6-1.8 3.8-2.4 6-2.4s4.4.6 6 2.4c1.2 3.4-.6 7-1.8 10.5H27.8C26.6 26.5 24.8 22.9 26 19.5Z"/><path d="M27.2 31h9.6l1.4 6H25.8Z"/><rect x="23" y="37.5" width="18" height="4" rx="1.5"/>',
  crown:
    '<path d="M19.5 33.5 17 17.5l8 6.4L32 12l7 11.9 8-6.4-2.5 16Z"/><rect x="19" y="35" width="26" height="4.5" rx="1.6"/><circle cx="32" cy="26" r="2.6" fill="#7a1f2a"/><circle cx="24.5" cy="28.4" r="1.6" fill="#1f4f7a"/><circle cx="39.5" cy="28.4" r="1.6" fill="#1f4f7a"/>',
};

function laurel(m: [string, string, string]): string {
  const leaf = (x: number, y: number, rot: number) => `<ellipse cx="${x}" cy="${y}" rx="2.1" ry="4.6" transform="rotate(${rot} ${x} ${y})"/>`;
  const side = [leaf(15, 55, -55), leaf(9.5, 49, -40), leaf(6, 41.5, -22), leaf(4.6, 33, -6), leaf(5, 24.5, 10), leaf(7.4, 16.5, 26)].join('');
  return `<g fill="${m[1]}" stroke="${m[2]}" stroke-width=".6">${side}<g transform="translate(64 0) scale(-1 1)">${side}</g></g>`;
}

function pips(n: number, m: [string, string, string]): string {
  if (!n) return '';
  const gap = 6.5;
  const start = 32 - ((n - 1) * gap) / 2;
  return Array.from({ length: n }, (_, i) => `<rect x="${(start + i * gap - 2).toFixed(1)}" y="45.5" width="4" height="4" transform="rotate(45 ${(start + i * gap).toFixed(1)} 47.5)" fill="${m[0]}" stroke="${m[2]}" stroke-width=".6"/>`).join('');
}

/** SVG insignia for a title id (falls back to the first rank). */
export function rankInsignia(titleId: string, size = 40, extraClass = ''): string {
  const t: TitleDef = findById(TITLES, titleId) ?? TITLES[0];
  const m = METALS[t.metal];
  const id = `rk-${t.metal}`;
  return `<svg class="rank-insignia rank-${t.id} ${extraClass}" width="${size}" height="${size}" viewBox="0 0 64 64" role="img" aria-label="${t.name}">
    <defs>
      <linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${m[0]}"/><stop offset=".5" stop-color="${m[1]}"/><stop offset="1" stop-color="${m[2]}"/></linearGradient>
      <linearGradient id="${id}-e" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${m[0]}"/><stop offset="1" stop-color="${m[1]}"/></linearGradient>
      <radialGradient id="rk-field" cx=".5" cy=".3" r=".8"><stop offset="0" stop-color="#3a4048"/><stop offset="1" stop-color="#15181c"/></radialGradient>
    </defs>
    ${t.laurel ? laurel(m) : ''}
    <g ${t.laurel ? 'transform="translate(32 31) scale(.78) translate(-32 -31)"' : ''}>
      <path d="${shapePath(t.shape, 1)}" fill="url(#${id})" stroke="${m[2]}" stroke-width="1"/>
      <path d="${shapePath(t.shape, 0.8)}" fill="url(#rk-field)" stroke="${m[0]}" stroke-opacity=".55" stroke-width=".8"/>
      <g fill="url(#${id}-e)" stroke="${m[2]}" stroke-width=".5" stroke-opacity=".7" transform="translate(32 29) scale(.82) translate(-32 -27)">${EMBLEMS[t.emblem]}</g>
      ${pips(t.pips, m)}
    </g>
  </svg>`;
}
