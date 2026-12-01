/**
 * Cinematic backdrop: slow drifting embers over a fog layer, drawn on one
 * fixed canvas behind every screen. Paused when animations are disabled,
 * when the tab is hidden, or under prefers-reduced-motion.
 */
interface Ember { x: number; y: number; r: number; vy: number; vx: number; life: number; max: number; hue: number }

export class AmbientBackdrop {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D | null;
  private embers: Ember[] = [];
  private raf = 0;
  private running = false;
  private w = 0;
  private h = 0;
  private dpr = 1;

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'ambient-canvas';
    this.canvas.setAttribute('aria-hidden', 'true');
    this.ctx = this.canvas.getContext('2d');
    document.body.prepend(this.canvas);
    const ro = new ResizeObserver(() => this.resize());
    ro.observe(document.documentElement);
    this.resize();
    document.addEventListener('visibilitychange', () => (document.hidden ? this.stop() : this.wantRun && this.start()));
  }

  private wantRun = false;

  setEnabled(on: boolean): void {
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    this.wantRun = on && !reduced;
    if (this.wantRun) this.start();
    else {
      this.stop();
      this.drawFrame(false);
    }
  }

  private resize(): void {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.w = window.innerWidth;
    this.h = window.innerHeight;
    this.canvas.width = Math.round(this.w * this.dpr);
    this.canvas.height = Math.round(this.h * this.dpr);
    this.ctx?.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const target = Math.round(Math.min(70, (this.w * this.h) / 22000));
    while (this.embers.length < target) this.embers.push(this.spawn(true));
    this.embers.length = target;
    if (!this.running) this.drawFrame(false);
  }

  private spawn(anywhere: boolean): Ember {
    const max = 600 + Math.random() * 900;
    return {
      x: Math.random() * this.w,
      y: anywhere ? Math.random() * this.h : this.h + 10,
      r: 0.6 + Math.random() * 1.8,
      vy: 0.15 + Math.random() * 0.45,
      vx: (Math.random() - 0.5) * 0.2,
      life: anywhere ? Math.random() * max : 0,
      max,
      hue: Math.random() < 0.8 ? 38 : 20,
    };
  }

  private start(): void {
    if (this.running || !this.ctx) return;
    this.running = true;
    const tick = () => {
      if (!this.running) return;
      this.drawFrame(true);
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }

  private stop(): void {
    this.running = false;
    cancelAnimationFrame(this.raf);
  }

  private drawFrame(advance: boolean): void {
    const ctx = this.ctx;
    if (!ctx) return;
    ctx.clearRect(0, 0, this.w, this.h);
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < this.embers.length; i++) {
      const e = this.embers[i];
      if (advance) {
        e.y -= e.vy;
        e.x += e.vx + Math.sin((e.life + i * 40) / 90) * 0.15;
        e.life++;
        if (e.life > e.max || e.y < -10) this.embers[i] = this.spawn(false);
      }
      const fade = Math.sin(Math.PI * Math.min(1, e.life / e.max));
      const a = 0.55 * fade;
      const g = ctx.createRadialGradient(e.x, e.y, 0, e.x, e.y, e.r * 4);
      g.addColorStop(0, `hsla(${e.hue}, 90%, 70%, ${a})`);
      g.addColorStop(1, `hsla(${e.hue}, 90%, 50%, 0)`);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(e.x, e.y, e.r * 4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';
  }
}
