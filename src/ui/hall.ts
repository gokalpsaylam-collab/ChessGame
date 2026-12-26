/**
 * Throne hall backdrop.
 *
 * Primary: the painted hall (the active main-menu theme – assets/wallpapers/main-menu-background-N.webp, see profile/menuThemes.ts) placed on a
 * "stage" that covers the viewport while keeping the picture's aspect ratio,
 * so the animated details below stay pinned to the right spots:
 *   orbiting gold rings + pulsing glow around the floating king, a light beam
 *   to its pedestal, twinkling stars, moon halo, flickering braziers, a
 *   shimmering waterfall, a specular sweep over the marble floor and two
 *   drifting fog banks in front (stronger parallax = depth).
 * A slow "camera" drift (CSS) plus pointer parallax give depth. On screens
 * other than the main menu a pre-blurred, darkened copy is shown so the UI leads.
 */
import { DEFAULT_THEME, findTheme, themeImage, type MenuTheme } from '../profile/menuThemes';
import { showWallpaper } from './wallpaper';

/** Painted hall size – all detail coordinates below are in these pixels. */
const W = 1672;
const H = 941;

function seeded(seed: number): () => number {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

function stars(): string {
  const rnd = seeded(42);
  const zones = [
    { x: 1040, y: 10, w: 600, h: 250 },
    { x: 440, y: 30, w: 250, h: 200 },
  ];
  let out = '';
  for (const z of zones) {
    for (let i = 0; i < 26; i++) {
      const x = (z.x + rnd() * z.w).toFixed(1);
      const y = (z.y + rnd() * z.h).toFixed(1);
      const r = (0.8 + rnd() * 1.6).toFixed(2);
      out += `<circle class="star" cx="${x}" cy="${y}" r="${r}" style="animation-delay:${(-rnd() * 5).toFixed(2)}s;animation-duration:${(2.5 + rnd() * 3).toFixed(2)}s"/>`;
    }
  }
  return out;
}

function glow(x: number, y: number, r: number, cls: string, delay = 0): string {
  return `<circle class="${cls}" cx="${x}" cy="${y}" r="${r}" fill="url(#fx-fire)" style="animation-delay:${delay}s"/>`;
}

function photoScene(bg: MenuTheme): string {
  const kx = 846;
  const ky = 196;
  return `
    <div class="hall-cam">
      <div class="hall-layer" data-depth="0.35">
        <div class="hall-stage">
          <img class="hall-img" alt="" draggable="false">
          ${bg.fx === 'celestial' ? `<svg class="hall-fx" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">
            <defs>
              <radialGradient id="fx-fire"><stop offset="0" stop-color="#ffc27a" stop-opacity=".75"/><stop offset=".35" stop-color="#ff9a45" stop-opacity=".3"/><stop offset="1" stop-color="#ff7a20" stop-opacity="0"/></radialGradient>
              <radialGradient id="fx-king"><stop offset="0" stop-color="#fff3d2" stop-opacity=".8"/><stop offset=".3" stop-color="#ffd38a" stop-opacity=".35"/><stop offset="1" stop-color="#ffb347" stop-opacity="0"/></radialGradient>
              <radialGradient id="fx-moon"><stop offset=".35" stop-color="#dfe8ff" stop-opacity=".5"/><stop offset="1" stop-color="#9fb4ff" stop-opacity="0"/></radialGradient>
              <linearGradient id="fx-beam" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffe2a8" stop-opacity=".55"/><stop offset="1" stop-color="#ffe2a8" stop-opacity="0"/></linearGradient>
              <linearGradient id="fx-water" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="60" spreadMethod="repeat">
                <stop offset="0" stop-color="#ffffff" stop-opacity="0"/><stop offset=".5" stop-color="#e8f2ff" stop-opacity=".55"/><stop offset="1" stop-color="#ffffff" stop-opacity="0"/>
              </linearGradient>
              <linearGradient id="fx-sheen" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff4dc" stop-opacity=".22"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
              <linearGradient id="fx-floormask" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".25" stop-color="#fff"/><stop offset="1" stop-color="#fff"/></linearGradient>
              <mask id="fx-floor"><rect x="0" y="610" width="${W}" height="${H - 610}" fill="url(#fx-floormask)"/></mask>
              <clipPath id="fx-falls"><path d="M1196 420 L1238 418 L1250 560 L1192 566 Z M1270 440 L1300 438 L1306 560 L1266 560 Z"/></clipPath>
            </defs>
            <g class="stars" fill="#eef3ff">${stars()}</g>
            <circle class="moon-halo" cx="1306" cy="86" r="120" fill="url(#fx-moon)"/>
            <rect class="beam" x="${kx - 26}" y="${ky + 70}" width="52" height="330" fill="url(#fx-beam)"/>
            <circle class="king-glow" cx="${kx}" cy="${ky}" r="150" fill="url(#fx-king)"/>
            <g class="rings" fill="none" stroke="#e8c27a" stroke-linecap="round">
              <ellipse class="ring r1" cx="${kx}" cy="${ky + 10}" rx="300" ry="96" stroke-width="2.2" stroke-dasharray="520 260 140 300"/>
              <ellipse class="ring r2" cx="${kx}" cy="${ky + 20}" rx="236" ry="74" stroke-width="1.6" stroke-dasharray="300 200 80 160"/>
              <ellipse class="ring r3" cx="${kx}" cy="${ky}" rx="170" ry="170" stroke-width="1.2" stroke-dasharray="120 90 40 180"/>
            </g>
            <g class="sparks" fill="#ffe7b3">
              ${Array.from({ length: 14 }, (_, i) => `<circle class="spark" cx="${kx - 14 + (i % 5) * 7}" cy="${ky + 90}" r="${1.2 + (i % 3) * 0.5}" style="animation-delay:${-i * 0.45}s"/>`).join('')}
            </g>
            <rect class="falls" clip-path="url(#fx-falls)" x="1180" y="400" width="140" height="180" fill="url(#fx-water)"/>
            ${glow(88, 470, 120, 'fire')}${glow(1590, 478, 120, 'fire', -0.7)}${glow(516, 560, 60, 'fire', -1.3)}${glow(588, 596, 48, 'fire', -0.4)}${glow(1112, 566, 52, 'fire', -1.1)}${glow(1480, 676, 70, 'fire', -0.9)}
            <g mask="url(#fx-floor)"><rect class="sheen" x="-500" y="600" width="420" height="${H - 600}" fill="url(#fx-sheen)" transform="skewX(-28)"/></g>
          </svg>` : ''}
        </div>
      </div>
      <div class="hall-layer hall-fog" data-depth="0.9"><i class="fog f1"></i><i class="fog f2"></i></div>
    </div>
    <div class="hall-soft ${bg.soft ? '' : 'is-blurred'}" style="background-image:url('${bg.soft ?? themeImage(bg)}')"></div>
    <div class="hall-haze"></div>`;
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
    this.el.className = 'hall dim';
    this.el.setAttribute('aria-hidden', 'true');
    document.body.prepend(this.el);
    this.setTheme(DEFAULT_THEME);
    window.addEventListener('pointermove', (e) => {
      this.targetX = e.clientX / window.innerWidth - 0.5;
      this.targetY = e.clientY / window.innerHeight - 0.5;
      this.kick();
    });
  }

  private current: string | null = null;

  /** Switches the hall to a main-menu theme (menuThemes.ts). */
  setTheme(id: string): void {
    const bg = findTheme(id) ?? findTheme(DEFAULT_THEME)!;
    if (bg.id === this.current) return;
    this.current = bg.id;
    this.el.innerHTML = photoScene(bg);
    this.el.dataset.hallBg = bg.id;
    this.refreshMotion();
    // If the painting cannot load, keep a calm gradient instead of a broken image.
    this.el.querySelector<HTMLImageElement>('.hall-img')?.addEventListener('error', () => this.el.classList.add('no-image'), { once: true });
  }

  /**
   * 'dim' pushes the hall back behind the other screens; 'covered' (the main menu, which paints its own
   * hall on top) hides it and pauses its animations so nothing runs unseen.
   */
  setMode(mode: 'covered' | 'dim'): void {
    this.el.classList.toggle('dim', mode === 'dim');
    this.el.classList.toggle('covered', mode === 'covered');
  }

  /** Animated wallpapers play or hold their first frame (see wallpaper.ts). */
  refreshMotion(): void {
    const img = this.el.querySelector<HTMLImageElement>('.hall-img');
    const bg = findTheme(this.current);
    if (img && bg) void showWallpaper(img, themeImage(bg));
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

