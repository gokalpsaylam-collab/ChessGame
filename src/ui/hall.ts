/**
 * Throne hall backdrop – an illustrated, layered royal hall drawn in SVG.
 *
 * Layers (back → front) move at different speeds for parallax:
 *   wall   – stone wall, coffered ceiling, arched windows, light shafts
 *   dais   – inner columns, throne, braziers
 *   floor  – polished marble floor, carpet runner, reflections
 *   near   – giant foreground columns and velvet drapes
 * A slow "camera" drift (CSS) plus pointer parallax give depth. On screens
 * other than the main menu the hall is dimmed and blurred so the UI leads.
 */
const VB = 'viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice"';

const DEFS = `
<defs>
  <linearGradient id="h-wall" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#3a3028"/><stop offset=".5" stop-color="#4a3b2f"/><stop offset="1" stop-color="#2a211b"/>
  </linearGradient>
  <pattern id="h-blocks" width="132" height="66" patternUnits="userSpaceOnUse">
    <path d="M0 .75H132M0 33.75H132M.75 0V33M66.75 33V66" stroke="#0b0806" stroke-opacity=".55" stroke-width="1.5" fill="none"/>
    <path d="M0 2.5H132M0 35.5H132" stroke="#ffdcb4" stroke-opacity=".05"/>
  </pattern>
  <filter id="h-grain" x="0" y="0" width="100%" height="100%">
    <feTurbulence type="fractalNoise" baseFrequency=".75" numOctaves="3" seed="7"/>
    <feColorMatrix values="0 0 0 0 .55  0 0 0 0 .45  0 0 0 0 .36  0 0 0 .5 0"/>
    <feComposite in2="SourceGraphic" operator="in"/>
  </filter>
  <radialGradient id="h-window" cx=".5" cy=".38" r=".75">
    <stop offset="0" stop-color="#fff4d6"/><stop offset=".35" stop-color="#f6c77d"/><stop offset=".75" stop-color="#b4682a"/><stop offset="1" stop-color="#4f2a12"/>
  </radialGradient>
  <radialGradient id="h-apse" cx=".5" cy=".35" r=".75">
    <stop offset="0" stop-color="#3b2d23"/><stop offset="1" stop-color="#120d0a"/>
  </radialGradient>
  <linearGradient id="h-shaft" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#ffd696" stop-opacity=".42"/><stop offset="1" stop-color="#ffd696" stop-opacity="0"/>
  </linearGradient>
  <linearGradient id="h-gold" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#f0d394"/><stop offset=".45" stop-color="#b98c3c"/><stop offset=".55" stop-color="#6e5020"/><stop offset="1" stop-color="#a98134"/>
  </linearGradient>
  <linearGradient id="h-marble" x1="0" y1="0" x2="1" y2="0">
    <stop offset="0" stop-color="#1b1613"/><stop offset=".22" stop-color="#5d5248"/><stop offset=".38" stop-color="#9a8d7e"/><stop offset=".55" stop-color="#5a4f45"/><stop offset=".85" stop-color="#241d18"/><stop offset="1" stop-color="#120e0b"/>
  </linearGradient>
  <pattern id="h-flutes" width="16" height="10" patternUnits="userSpaceOnUse">
    <rect width="16" height="10" fill="none"/><rect x="0" width="3" height="10" fill="#000" fill-opacity=".28"/><rect x="3" width="1.5" height="10" fill="#fff" fill-opacity=".07"/>
  </pattern>
  <linearGradient id="h-floor" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#55463a"/><stop offset=".4" stop-color="#3a3029"/><stop offset="1" stop-color="#211b17"/>
  </linearGradient>
  <linearGradient id="h-carpet" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#5a1117"/><stop offset="1" stop-color="#2e070b"/>
  </linearGradient>
  <linearGradient id="h-velvet" x1="0" y1="0" x2="1" y2="0">
    <stop offset="0" stop-color="#3d070c"/><stop offset=".3" stop-color="#7a1520"/><stop offset=".5" stop-color="#4a0a10"/><stop offset=".75" stop-color="#6d121b"/><stop offset="1" stop-color="#2a0508"/>
  </linearGradient>
  <radialGradient id="h-flame" cx=".5" cy=".7" r=".6">
    <stop offset="0" stop-color="#fff6cf"/><stop offset=".35" stop-color="#ffb347"/><stop offset=".7" stop-color="#e0501a" stop-opacity=".8"/><stop offset="1" stop-color="#7a1a05" stop-opacity="0"/>
  </radialGradient>
  <radialGradient id="h-fireglow" cx=".5" cy=".5" r=".5">
    <stop offset="0" stop-color="#ff9a3c" stop-opacity=".45"/><stop offset="1" stop-color="#ff9a3c" stop-opacity="0"/>
  </radialGradient>
  <radialGradient id="h-pool" cx=".5" cy=".5" r=".5">
    <stop offset="0" stop-color="#ffcf8a" stop-opacity=".28"/><stop offset="1" stop-color="#ffcf8a" stop-opacity="0"/>
  </radialGradient>
  <filter id="h-blur12"><feGaussianBlur stdDeviation="12"/></filter>
  <filter id="h-blur4"><feGaussianBlur stdDeviation="4"/></filter>
  <symbol id="h-column" viewBox="0 0 100 800" preserveAspectRatio="none">
    <rect x="8" y="70" width="84" height="660" fill="url(#h-marble)"/>
    <rect x="8" y="70" width="84" height="660" fill="url(#h-flutes)"/>
    <path d="M0 40H100L92 70H8Z" fill="url(#h-gold)"/><rect x="-4" y="22" width="108" height="20" fill="#3a2d22"/><rect x="-4" y="22" width="108" height="4" fill="#d7b36a" fill-opacity=".6"/>
    <path d="M8 730H92L100 760H0Z" fill="url(#h-gold)"/><rect x="-6" y="760" width="112" height="40" fill="#2a211b"/><rect x="-6" y="760" width="112" height="3" fill="#d7b36a" fill-opacity=".5"/>
  </symbol>
</defs>`;

function arch(x: number, y: number, w: number, h: number): string {
  const r = w / 2;
  return `M${x} ${y + h}V${y + r}A${r} ${r} 0 0 1 ${x + w} ${y + r}V${y + h}Z`;
}

function windowArt(x: number, y: number, w: number, h: number): string {
  const cx = x + w / 2;
  return `
    <path d="${arch(x - 14, y - 14, w + 28, h + 14)}" fill="#120c09"/>
    <path d="${arch(x - 8, y - 8, w + 16, h + 8)}" fill="none" stroke="url(#h-gold)" stroke-width="4" opacity=".55"/>
    <path d="${arch(x, y, w, h)}" fill="url(#h-window)"/>
    <path d="${arch(x, y, w, h)}" fill="#ffe2a8" opacity=".55" filter="url(#h-blur12)"/>
    <g stroke="#26170d" stroke-width="5" opacity=".9">
      <path d="M${cx} ${y}V${y + h}"/><path d="M${x} ${y + h * 0.45}H${x + w}M${x} ${y + h * 0.72}H${x + w}"/>
    </g>`;
}

function wallLayer(): string {
  const coffers = Array.from({ length: 14 }, (_, i) => {
    const x = i * 120 - 40;
    return `<rect x="${x + 10}" y="28" width="100" height="70" rx="3" fill="#1b1410"/><rect x="${x + 18}" y="36" width="84" height="54" rx="2" fill="#3a2d23"/><rect x="${x + 18}" y="36" width="84" height="3" fill="#d4ad62" fill-opacity=".25"/>`;
  }).join('');
  return `<svg ${VB}>${DEFS}
    <rect width="1600" height="900" fill="url(#h-wall)"/>
    <rect width="1600" height="900" fill="url(#h-blocks)"/>
    <rect width="1600" height="900" fill="#fff" filter="url(#h-grain)" opacity=".55"/>
    <rect width="1600" height="130" fill="#1f1813"/>${coffers}
    <rect y="128" width="1600" height="26" fill="url(#h-gold)" opacity=".8"/><rect y="154" width="1600" height="10" fill="#1a1410"/>
    <path d="${arch(520, 250, 560, 650)}" fill="url(#h-apse)"/>
    <path d="${arch(520, 250, 560, 650)}" fill="none" stroke="url(#h-gold)" stroke-width="7" opacity=".7"/>
    <path d="${arch(540, 270, 520, 630)}" fill="none" stroke="#000" stroke-opacity=".5" stroke-width="10"/>
    ${windowArt(730, 300, 140, 300)}
    ${windowArt(230, 300, 110, 240)}
    ${windowArt(1260, 300, 110, 240)}
    <g class="shafts" style="mix-blend-mode:screen">
      <polygon points="732,320 868,320 1040,900 610,900" fill="url(#h-shaft)" filter="url(#h-blur12)"/>
      <polygon points="232,320 338,320 640,900 420,900" fill="url(#h-shaft)" filter="url(#h-blur12)" opacity=".8"/>
      <polygon points="1262,320 1368,320 1180,900 960,900" fill="url(#h-shaft)" filter="url(#h-blur12)" opacity=".8"/>
    </g>
  </svg>`;
}

function brazier(x: number): string {
  return `
    <ellipse cx="${x}" cy="520" rx="170" ry="150" fill="url(#h-fireglow)"/>
    <g stroke="#1a120c" stroke-width="5"><path d="M${x - 26} 640L${x} 560L${x + 26} 640"/><path d="M${x} 560V640"/></g>
    <path d="M${x - 40} 548Q${x} 584 ${x + 40} 548Z" fill="url(#h-gold)"/>
    <ellipse cx="${x}" cy="548" rx="40" ry="8" fill="#2a1a0e"/>
    <g class="flame"><ellipse cx="${x}" cy="515" rx="26" ry="46" fill="url(#h-flame)"/><ellipse cx="${x + 6}" cy="528" rx="14" ry="26" fill="#fff3c2" opacity=".7"/></g>`;
}

function daisLayer(): string {
  return `<svg ${VB}>
    <use href="#h-column" x="420" y="150" width="78" height="520"/>
    <use href="#h-column" x="1102" y="150" width="78" height="520"/>
    <rect x="560" y="640" width="480" height="16" fill="#3e3128"/><rect x="560" y="640" width="480" height="2" fill="#d7b36a" opacity=".5"/>
    <rect x="590" y="622" width="420" height="18" fill="#4a3b30"/><rect x="590" y="622" width="420" height="2" fill="#d7b36a" opacity=".5"/>
    <rect x="620" y="604" width="360" height="18" fill="#56463a"/><rect x="620" y="604" width="360" height="2" fill="#e5c27a" opacity=".55"/>
    <path d="M752 604V448Q752 400 800 380Q848 400 848 448V604Z" fill="#4a0d13" stroke="url(#h-gold)" stroke-width="6"/>
    <path d="M766 590V456Q766 418 800 402Q834 418 834 456V590Z" fill="#6a1520"/>
    <circle cx="800" cy="372" r="11" fill="url(#h-gold)"/>
    <rect x="732" y="540" width="136" height="22" rx="4" fill="url(#h-gold)"/>
    <rect x="726" y="520" width="20" height="84" rx="3" fill="url(#h-gold)"/><rect x="854" y="520" width="20" height="84" rx="3" fill="url(#h-gold)"/>
    ${brazier(640)}${brazier(960)}
  </svg>`;
}

function floorLayer(): string {
  const vx = 800;
  const lines = Array.from({ length: 23 }, (_, i) => {
    const k = i - 11;
    return `<path d="M${vx + k * 70} 656L${vx + k * 300} 900"/>`;
  }).join('');
  const rows = [672, 696, 730, 778, 846].map((y) => `<path d="M0 ${y}H1600"/>`).join('');
  return `<svg ${VB}>
    <rect y="656" width="1600" height="244" fill="url(#h-floor)"/>
    <g stroke="#f4dcc0" stroke-opacity=".06" stroke-width="1.5" fill="none">${lines}${rows}</g>
    <ellipse cx="800" cy="760" rx="260" ry="70" fill="url(#h-pool)"/>
    <g opacity=".5" filter="url(#h-blur12)" style="mix-blend-mode:screen">
      <rect x="760" y="664" width="80" height="200" fill="url(#h-shaft)"/>
      <rect x="262" y="664" width="60" height="160" fill="url(#h-shaft)"/><rect x="1278" y="664" width="60" height="160" fill="url(#h-shaft)"/>
    </g>
    <ellipse cx="520" cy="820" rx="180" ry="40" fill="url(#h-pool)" opacity=".7"/>
    <ellipse cx="1080" cy="820" rx="180" ry="40" fill="url(#h-pool)" opacity=".7"/>
    <polygon points="752,656 848,656 1000,900 600,900" fill="url(#h-carpet)"/>
    <polygon points="760,656 840,656 984,900 616,900" fill="none" stroke="#c49a46" stroke-width="3" stroke-opacity=".75"/>
    <polygon points="770,656 830,656 960,900 640,900" fill="none" stroke="#c49a46" stroke-width="1.5" stroke-opacity=".45"/>
    <rect y="656" width="1600" height="6" fill="#000" opacity=".5" filter="url(#h-blur4)"/>
  </svg>`;
}

function drape(side: 'l' | 'r'): string {
  const d = 'M0 0H360Q300 60 250 70Q160 90 120 200Q90 330 110 520L60 540Q40 360 0 300Z';
  const g = `<path d="${d}" fill="url(#h-velvet)"/><path d="M360 0Q300 60 250 70Q160 90 120 200Q90 330 110 520" fill="none" stroke="#c49a46" stroke-width="5" stroke-opacity=".75"/>
    <path d="M0 0H360V14H0Z" fill="url(#h-gold)"/>`;
  return side === 'l' ? `<g>${g}</g>` : `<g transform="translate(1600 0) scale(-1 1)">${g}</g>`;
}

function nearLayer(): string {
  return `<svg ${VB}>
    <use href="#h-column" x="-40" y="-20" width="190" height="940"/>
    <use href="#h-column" x="1450" y="-20" width="190" height="940"/>
    ${drape('l')}${drape('r')}
  </svg>`;
}

export class ThroneHall {
  readonly el: HTMLElement;
  private enabled = true;
  private targetX = 0;
  private targetY = 0;
  private x = 0;
  private y = 0;
  private raf = 0;

  constructor() {
    this.el = document.createElement('div');
    this.el.className = 'hall';
    this.el.setAttribute('aria-hidden', 'true');
    this.el.innerHTML = `
      <div class="hall-cam">
        <div class="hall-layer" data-depth="0.15">${wallLayer()}</div>
        <div class="hall-layer" data-depth="0.35">${daisLayer()}</div>
        <div class="hall-layer" data-depth="0.6">${floorLayer()}</div>
        <div class="hall-layer hall-near" data-depth="1">${nearLayer()}</div>
      </div>
      <div class="hall-light" aria-hidden="true"><i class="key"></i><i class="fire l"></i><i class="fire r"></i><i class="rim"></i></div>
      <div class="hall-haze"></div>`;
    document.body.prepend(this.el);
    window.addEventListener('pointermove', (e) => {
      this.targetX = e.clientX / window.innerWidth - 0.5;
      this.targetY = e.clientY / window.innerHeight - 0.5;
      this.kick();
    });
  }

  /** 'menu' shows the hall in full; 'dim' pushes it back behind gameplay screens. */
  setMode(mode: 'menu' | 'dim'): void {
    this.el.classList.toggle('dim', mode === 'dim');
  }

  setEnabled(on: boolean): void {
    this.enabled = on && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    this.el.classList.toggle('still', !this.enabled);
    if (!this.enabled) {
      this.x = this.y = 0;
      this.apply();
    }
  }

  private kick(): void {
    if (!this.enabled || this.raf) return;
    const step = () => {
      this.x += (this.targetX - this.x) * 0.06;
      this.y += (this.targetY - this.y) * 0.06;
      this.apply();
      this.raf = Math.abs(this.targetX - this.x) + Math.abs(this.targetY - this.y) > 0.001 ? requestAnimationFrame(step) : 0;
    };
    this.raf = requestAnimationFrame(step);
  }

  private apply(): void {
    this.el.style.setProperty('--px', this.x.toFixed(4));
    this.el.style.setProperty('--py', this.y.toFixed(4));
  }
}
