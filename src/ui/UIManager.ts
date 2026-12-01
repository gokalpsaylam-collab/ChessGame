/**
 * UI Manager – screens (main menu, setup, game, settings) and modals
 * (promotion, game over, confirm). Talks to GameManager through its public
 * API and events only. All markup is built from a small component kit
 * (button / panel / medallion / icon) so the look stays consistent.
 */
import type { Color, MoveResult, PieceType, PromotionPiece, Square } from '../core/ChessEngine';
import { GameManager, type GameConfig, type GameResult } from '../game/GameManager';
import type { Difficulty } from '../ai/AIController';
import { BoardController, DEFAULT_BOARD_THEME } from '../board/BoardController';
import { createPortrait } from '../board/PieceController';
import { civilizations, type CivilizationId } from '../civ/CivilizationManager';
import { assets } from '../assets/AssetManager';
import { audio } from '../audio/AudioManager';
import { settings } from '../settings/SettingsManager';
import { t } from '../i18n/i18n';
import { icon, type IconName } from './icons';

type ScreenId = 'menu' | 'setup' | 'game' | 'settings';

const PIECE_VALUE: Record<PieceType, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const CAPTURE_ORDER: PieceType[] = ['q', 'r', 'b', 'n', 'p'];
const DIFFICULTIES: Difficulty[] = ['easy', 'normal', 'hard'];

const isDesktopShell = () => /Electron/i.test(navigator.userAgent) || 'electronAPI' in window;

function h<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', html = ''): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (html) el.innerHTML = html;
  return el;
}

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

// ───────────────────────── component kit ─────────────────────────

type BtnVariant = 'primary' | 'secondary' | 'ghost';

function btn(label: string, opts: { act?: string; icon?: IconName; variant?: BtnVariant; size?: 'lg' | 'md' | 'sm'; attrs?: string } = {}): string {
  const { act, variant = 'secondary', size = 'md', attrs = '' } = opts;
  return `<button class="btn btn-${variant} btn-${size}" ${act ? `data-act="${act}"` : ''} ${attrs}>
    <span class="btn-face">${opts.icon ? icon(opts.icon) : ''}<span class="btn-label">${esc(label)}</span></span>
  </button>`;
}

function iconBtn(name: IconName, label: string, act: string): string {
  return `<button class="icon-btn" data-act="${act}" aria-label="${esc(label)}" title="${esc(label)}"><span class="btn-face">${icon(name)}</span></button>`;
}

/** Civilization art: scene backdrop as a CSS variable, banner as an <img>. */
function sceneVar(civ: CivilizationId): string {
  const url = assets.civImage(civ, 'scene');
  // Absolute URL: a relative url() inside a custom property would resolve against the stylesheet.
  return url ? `--scene:url('${new URL(url, document.baseURI).href}')` : '';
}

/** A banner physically hung in the hall: wall shadow, rippling cloth and moving fold shading. */
function hangingBanner(civ: CivilizationId, i: number): string {
  const url = assets.civImage(civ, 'cloth') ?? assets.civImage(civ, 'banner');
  if (!url) return `<div class="banner-hang"><span class="crest-banner banner-fallback"></span></div>`;
  const abs = new URL(url, document.baseURI).href;
  return `<div class="banner-hang" style="--cloth:url('${abs}')">
      <img class="banner-shadow" src="${url}" alt="" draggable="false">
      <img class="crest-banner" src="${url}" alt="" draggable="false" style="filter:url(#cloth-wave-${i})">
      <span class="banner-folds"></span>
    </div>`;
}

function bannerImg(civ: CivilizationId, cls: string): string {
  const url = assets.civImage(civ, 'banner');
  return url ? `<img class="${cls}" src="${url}" alt="" draggable="false">` : `<span class="${cls} banner-fallback"></span>`;
}

/** One animated displacement filter per banner so each cloth ripples on its own. */
function clothFilters(): string {
  return `<svg class="svg-defs" width="0" height="0" aria-hidden="true">${civilizations
    .all()
    .map(
      (_, i) => `<filter id="cloth-wave-${i}" x="-8%" y="-4%" width="116%" height="108%" color-interpolation-filters="sRGB">
        <feTurbulence type="turbulence" baseFrequency="0.011 0.005" numOctaves="2" seed="${i * 7 + 3}" result="t">
          <animate attributeName="baseFrequency" dur="${7 + i * 1.3}s" values="0.011 0.005;0.015 0.007;0.011 0.005" repeatCount="indefinite"/>
        </feTurbulence>
        <feDisplacementMap in="SourceGraphic" in2="t" scale="6" xChannelSelector="R" yChannelSelector="G"/>
      </filter>`,
    )
    .join('')}</svg>`;
}

function heading(text: string, tag: 'h2' | 'h3' = 'h3'): string {
  return `<${tag} class="ornate-heading"><span>${esc(text)}</span></${tag}>`;
}

export class UIManager {
  private app: HTMLElement;
  private screen: ScreenId = 'menu';
  private previousScreen: ScreenId = 'menu';
  private board = new BoardController();
  private setup: GameConfig = { playerCiv: 'turkish', aiCiv: 'roman', playerColor: 'w', difficulty: 'normal' };
  private gameEls: Record<string, HTMLElement> = {};
  private modal: HTMLElement | null = null;
  private screenCleanup: (() => void) | null = null;
  /** Notified on every screen change (e.g. to dim the throne hall). */
  onScreen: (id: ScreenId) => void = () => undefined;

  constructor(root: HTMLElement, private game: GameManager) {
    this.app = root;
    this.board.setDelegate({
      canSelect: (sq) => this.game.canPlayerMovePiece(sq),
      targets: (sq) => (this.game.canPlayerMovePiece(sq) ? this.game.engine.legalMovesFrom(sq) : []),
      onSelect: () => audio.play('select'),
      onMoveRequest: (from, to) => void this.requestMove(from, to),
    });
    this.board.pieces.setCivResolver((color) => this.civFor(color));
    this.game.on((e) => {
      if (e.type === 'move') this.onMove(e.move);
      else if (e.type === 'turn') this.refreshGameInfo();
      else if (e.type === 'over') this.onGameOver(e.result);
      else if (e.type === 'reset') this.onReset();
    });
    settings.onChange((s) => {
      document.body.classList.toggle('no-anim', !s.animations);
      this.board.setShowLegalMoves(s.showLegalMoves);
    });
    document.body.classList.toggle('no-anim', !settings.get().animations);
    this.board.setShowLegalMoves(settings.get().showLegalMoves);
    void this.board.applyTheme(DEFAULT_BOARD_THEME);
    // Audio may only start after a user gesture.
    window.addEventListener('pointerdown', () => audio.unlock(), { once: true });
    window.addEventListener('keydown', (e) => this.onKey(e));
    // UI click feedback for every button.
    document.addEventListener('click', (e) => {
      if ((e.target as HTMLElement).closest('.btn, .icon-btn')) audio.play('select');
    });
  }

  start(): void {
    this.show('menu');
  }

  private civFor(color: Color): CivilizationId {
    return color === this.setup.playerColor ? this.setup.playerCiv : this.setup.aiCiv;
  }

  // ───────────────────────── screens ─────────────────────────

  private show(id: ScreenId): void {
    const changed = id !== this.screen || !this.app.firstElementChild;
    if (id !== this.screen) this.previousScreen = this.screen;
    this.screen = id;
    document.body.dataset.screen = id;
    this.screenCleanup?.();
    this.screenCleanup = null;
    this.onScreen(id);
    const el = { menu: () => this.menuScreen(), setup: () => this.setupScreen(), game: () => this.gameScreen(), settings: () => this.settingsScreen() }[id]();
    el.classList.add('screen', `screen-${id}`);
    if (changed) el.classList.add('enter');
    this.app.replaceChildren(el);
  }

  private menuScreen(): HTMLElement {
    const el = h('section');
    const crest = civilizations
      .all()
      .map(
        (c, i) => `<figure class="crest-item" data-civ="${c.id}" style="--i:${i};--civ-primary:${c.palette.primary};--civ-accent:${c.palette.accent}">
          ${hangingBanner(c.id, i)}
          <div class="medallion medallion-lg"></div>
          <figcaption>${esc(t(c.nameKey))}</figcaption>
        </figure>`,
      )
      .join('');
    el.innerHTML = `
      <div class="menu-layout">
        <div class="menu-main">
          <div class="title-block">
            <div class="title-crown">${icon('crown')}</div>
            <h1 class="game-title"><span class="game-title-top" data-text="Chess">Chess</span><span class="game-title-main" data-text="Civilizations">Civilizations</span></h1>
            <p class="game-tagline">${esc(t('app.subtitle'))}</p>
          </div>
          <nav class="menu-nav">
            ${btn(t('menu.play'), { act: 'play', icon: 'play', variant: 'primary', size: 'lg' })}
            ${btn(t('menu.settings'), { act: 'settings', icon: 'settings', size: 'lg' })}
            ${isDesktopShell() ? btn(t('menu.exit'), { act: 'exit', icon: 'exit', variant: 'ghost', size: 'lg' }) : ''}
          </nav>
        </div>
        <section class="civ-gallery" aria-label="Civilizations">
          <button class="icon-btn gallery-nav prev" data-gallery="-1" aria-label="Previous civilizations"><span class="btn-face">${icon('back')}</span></button>
          <div class="gallery-viewport" tabindex="0">
            <div class="menu-crest gallery-track" style="--count:${civilizations.all().length}">
              <span class="chain" style="left:22%"></span><span class="chain" style="right:22%"></span>
              <div class="banner-rod" aria-hidden="true"></div>${crest}
            </div>
          </div>
          <button class="icon-btn gallery-nav next" data-gallery="1" aria-label="More civilizations"><span class="btn-face">${icon('next')}</span></button>
          <div class="gallery-dots" aria-hidden="true"></div>
        </section>
      </div>
      <footer class="menu-footer">${esc(t('menu.version'))}</footer>
      ${clothFilters()}`;
    el.querySelectorAll<HTMLElement>('.crest-item').forEach((m) => {
      const civ = m.dataset.civ as CivilizationId;
      m.querySelector('.medallion')!.append(createPortrait(civ, 'k', 'w', 'no-badge'));
    });
    this.setupGallery(el);
    el.addEventListener('click', (e) => {
      const act = (e.target as HTMLElement).closest<HTMLElement>('[data-act]')?.dataset.act;
      if (act === 'play') this.show('setup');
      if (act === 'settings') this.show('settings');
      if (act === 'exit') window.close();
    });
    return el;
  }

  /**
   * The civilization gallery scales to any number of civilizations: banners
   * keep one fixed size, the rod grows with them, and when they no longer fit
   * the row scrolls (snap), with metal arrows, edge fades and page dots.
   */
  private setupGallery(root: HTMLElement): void {
    const gallery = root.querySelector<HTMLElement>('.civ-gallery')!;
    const vp = gallery.querySelector<HTMLElement>('.gallery-viewport')!;
    const prev = gallery.querySelector<HTMLButtonElement>('.gallery-nav.prev')!;
    const next = gallery.querySelector<HTMLButtonElement>('.gallery-nav.next')!;
    const dots = gallery.querySelector<HTMLElement>('.gallery-dots')!;
    const update = () => {
      const overflow = vp.scrollWidth > vp.clientWidth + 2;
      gallery.classList.toggle('has-overflow', overflow);
      const atStart = vp.scrollLeft <= 2;
      const atEnd = vp.scrollLeft + vp.clientWidth >= vp.scrollWidth - 2;
      prev.disabled = !overflow || atStart;
      next.disabled = !overflow || atEnd;
      gallery.classList.toggle('at-start', atStart);
      gallery.classList.toggle('at-end', atEnd);
      const pages = overflow ? Math.ceil(vp.scrollWidth / vp.clientWidth) : 0;
      if (dots.childElementCount !== pages) dots.innerHTML = '<i></i>'.repeat(pages);
      const page = Math.round((vp.scrollLeft / Math.max(1, vp.scrollWidth - vp.clientWidth)) * (pages - 1));
      [...dots.children].forEach((d, i) => d.classList.toggle('on', i === page));
    };
    const step = (dir: number) => vp.scrollBy({ left: dir * vp.clientWidth * 0.85, behavior: settings.get().animations ? 'smooth' : 'auto' });
    gallery.addEventListener('click', (e) => {
      const nav = (e.target as HTMLElement).closest<HTMLElement>('[data-gallery]');
      if (nav) step(Number(nav.dataset.gallery));
    });
    vp.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        e.preventDefault();
        step(e.key === 'ArrowRight' ? 1 : -1);
      }
    });
    vp.addEventListener('scroll', update, { passive: true });
    const ro = new ResizeObserver(update);
    ro.observe(vp);
    ro.observe(vp.firstElementChild as Element);
    this.screenCleanup = () => ro.disconnect();
    requestAnimationFrame(update);
  }

  private setupScreen(): HTMLElement {
    const el = h('section');
    const aiColor: Color = this.setup.playerColor === 'w' ? 'b' : 'w';
    const civCards = (group: 'playerCiv' | 'aiCiv') =>
      civilizations
        .all()
        .map((c) => {
          const sel = this.setup[group] === c.id;
          return `<button class="civ-card ${sel ? 'selected' : ''}" data-group="${group}" data-civ="${c.id}" aria-pressed="${sel}"
                     style="--civ-primary:${c.palette.primary};--civ-secondary:${c.palette.secondary};--civ-accent:${c.palette.accent};${sceneVar(c.id)}">
                    <span class="civ-scene" aria-hidden="true"></span>
                    ${bannerImg(c.id, 'civ-flag')}
                    <span class="civ-portrait medallion" data-portrait="${c.id}"></span>
                    <span class="civ-name">${esc(t(c.nameKey))}</span>
                    <span class="civ-tag">${esc(t(`${c.nameKey}.tag`))}</span>
                    <span class="civ-check">${icon('check')}</span>
                  </button>`;
        })
        .join('');
    const sideOpt = (c: Color) =>
      `<button data-seg="color" data-value="${c}" class="seg-opt ${this.setup.playerColor === c ? 'selected' : ''}" aria-pressed="${this.setup.playerColor === c}">
         <span class="side-chip side-chip-${c === 'w' ? 'white' : 'black'}"></span><span class="seg-title">${esc(t(c === 'w' ? 'setup.white' : 'setup.black'))}</span>
       </button>`;
    const diffOpt = (d: Difficulty, i: number) =>
      `<button data-seg="difficulty" data-value="${d}" class="seg-opt ${this.setup.difficulty === d ? 'selected' : ''}" aria-pressed="${this.setup.difficulty === d}">
         <span class="pips">${'<i></i>'.repeat(i + 1)}</span>
         <span class="seg-title">${esc(t(`difficulty.${d}`))}</span><span class="seg-desc">${esc(t(`difficulty.${d}.desc`))}</span>
       </button>`;

    el.innerHTML = `
      <header class="screen-header">${heading(t('setup.title'), 'h2')}</header>
      <div class="setup-armies">
        <div class="panel army" data-side="player">
          <div class="army-head">${icon('user')}<span>${esc(t('setup.playerCiv'))}</span><em>${esc(t(this.setup.playerColor === 'w' ? 'setup.white' : 'setup.black'))}</em></div>
          <div class="civ-cards">${civCards('playerCiv')}</div>
        </div>
        <div class="versus" aria-hidden="true"><span>${esc(t('setup.vs'))}</span></div>
        <div class="panel army" data-side="ai">
          <div class="army-head">${icon('cpu')}<span>${esc(t('setup.aiCiv'))}</span><em>${esc(t(aiColor === 'w' ? 'setup.white' : 'setup.black'))}</em></div>
          <div class="civ-cards">${civCards('aiCiv')}</div>
        </div>
      </div>
      <div class="panel setup-options">
        <div class="option-group">${heading(t('setup.color'))}<div class="segmented">${sideOpt('w')}${sideOpt('b')}</div></div>
        <div class="option-group">${heading(t('setup.difficulty'))}<div class="segmented">${DIFFICULTIES.map(diffOpt).join('')}</div></div>
      </div>
      <footer class="screen-footer">
        ${btn(t('common.back'), { act: 'back', icon: 'back', variant: 'ghost' })}
        ${btn(t('setup.start'), { act: 'start', icon: 'swords', variant: 'primary', size: 'lg' })}
      </footer>`;

    el.querySelectorAll<HTMLElement>('[data-portrait]').forEach((p) => {
      const group = p.closest<HTMLElement>('[data-group]')!.dataset.group;
      const side: Color = group === 'playerCiv' ? this.setup.playerColor : aiColor;
      const civ = p.dataset.portrait as CivilizationId;
      p.append(createPortrait(civ, civilizations.get(civ).emblemPiece, side));
    });

    el.addEventListener('click', (e) => {
      const target = e.target as HTMLElement;
      const card = target.closest<HTMLElement>('.civ-card');
      if (card) {
        this.setup[card.dataset.group as 'playerCiv' | 'aiCiv'] = card.dataset.civ as CivilizationId;
        audio.play('select');
        return this.show('setup');
      }
      const seg = target.closest<HTMLElement>('[data-seg]');
      if (seg) {
        if (seg.dataset.seg === 'color') this.setup.playerColor = seg.dataset.value as Color;
        if (seg.dataset.seg === 'difficulty') this.setup.difficulty = seg.dataset.value as Difficulty;
        audio.play('select');
        return this.show('setup');
      }
      const act = target.closest<HTMLElement>('[data-act]')?.dataset.act;
      if (act === 'back') this.show('menu');
      if (act === 'start') void this.startGame();
    });
    return el;
  }

  private settingsScreen(): HTMLElement {
    const s = settings.get();
    const el = h('section');
    const slider = (key: 'musicVolume' | 'sfxVolume', ic: IconName, label: string, hint: string) => {
      const v = Math.round(s[key] * 100);
      return `<label class="setting">${icon(ic)}<span class="setting-text"><span class="setting-label">${esc(label)}</span><span class="setting-hint">${esc(hint)}</span></span>
        <span class="slider-wrap"><input type="range" class="slider" min="0" max="100" value="${v}" data-key="${key}" style="--val:${v}%"><output>${v}</output></span></label>`;
    };
    const toggle = (key: 'showLegalMoves' | 'animations', ic: IconName, label: string, hint: string) =>
      `<label class="setting">${icon(ic)}<span class="setting-text"><span class="setting-label">${esc(label)}</span><span class="setting-hint">${esc(hint)}</span></span>
        <input type="checkbox" class="toggle" ${s[key] ? 'checked' : ''} data-key="${key}"></label>`;
    el.innerHTML = `
      <header class="screen-header">${heading(t('settings.title'), 'h2')}</header>
      <div class="panel settings-panel">
        <div class="settings-group">${heading(t('settings.audio'))}
          ${slider('musicVolume', 'music', t('settings.music'), t('settings.musicHint'))}
          ${slider('sfxVolume', 'sound', t('settings.sfx'), '')}
        </div>
        <div class="settings-group">${heading(t('settings.gameplay'))}
          ${toggle('showLegalMoves', 'eye', t('settings.legalMoves'), t('settings.legalHint'))}
          ${toggle('animations', 'sparkle', t('settings.animations'), t('settings.animHint'))}
        </div>
      </div>
      <footer class="screen-footer">${btn(t('common.back'), { act: 'back', icon: 'back', variant: 'secondary' })}</footer>`;
    el.addEventListener('input', (e) => {
      const input = e.target as HTMLInputElement;
      const key = input.dataset.key;
      if (key === 'musicVolume' || key === 'sfxVolume') {
        settings.update({ [key]: Number(input.value) / 100 });
        input.style.setProperty('--val', `${input.value}%`);
        input.nextElementSibling!.textContent = input.value;
      }
    });
    el.addEventListener('change', (e) => {
      const input = e.target as HTMLInputElement;
      const key = input.dataset.key;
      if (key === 'showLegalMoves' || key === 'animations') settings.update({ [key]: input.checked });
      if (key === 'sfxVolume') audio.play('move');
    });
    el.querySelector('[data-act="back"]')!.addEventListener('click', () => {
      this.show(this.previousScreen === 'game' && this.game.gameResult === null ? 'game' : 'menu');
    });
    return el;
  }

  // ───────────────────────── game screen ─────────────────────────

  private async startGame(): Promise<void> {
    this.board.setOrientation(this.setup.playerColor);
    this.show('game');
    await this.game.start({ ...this.setup });
  }

  private gameScreen(): HTMLElement {
    const el = h('section');
    const cfg = this.setup;
    const aiColor: Color = cfg.playerColor === 'w' ? 'b' : 'w';
    const plate = (who: 'ai' | 'player') => {
      const civ = civilizations.get(who === 'ai' ? cfg.aiCiv : cfg.playerCiv);
      const color = who === 'ai' ? aiColor : cfg.playerColor;
      const name = who === 'ai' ? t('game.ai', { level: t(`difficulty.${cfg.difficulty}`) }) : t('game.you');
      return `<div class="nameplate profile-${who}" data-who="${who}" style="--civ-primary:${civ.palette.primary};--civ-accent:${civ.palette.accent};${sceneVar(civ.id)}">
          <span class="plate-scene" aria-hidden="true"></span>
          ${bannerImg(civ.id, 'plate-flag')}
          <div class="medallion medallion-md profile-portrait"></div>
          <div class="plate-info">
            <div class="plate-name">${icon(who === 'ai' ? 'cpu' : 'user')}<span>${esc(name)}</span></div>
            <div class="plate-civ">${esc(t(civ.nameKey))} <span class="dot"></span> ${esc(t(color === 'w' ? 'setup.white' : 'setup.black'))}</div>
          </div>
          <div class="captured" aria-label="${esc(t('game.captured'))}"></div>
          <div class="turn-gem" aria-hidden="true"></div>
        </div>`;
    };
    el.innerHTML = `
      <header class="hud-bar">
        <div class="hud-brand">${icon('crown')}<span>Chess Civilizations</span></div>
        <div class="hud-move" data-role="move-count"></div>
        <div class="hud-actions">
          ${iconBtn('settings', t('menu.settings'), 'settings')}
          ${btn(t('game.restart'), { act: 'restart', icon: 'restart', size: 'sm' })}
          ${btn(t('game.menu'), { act: 'menu', icon: 'home', size: 'sm', variant: 'ghost' })}
        </div>
      </header>
      <div class="game-layout">
        <div class="board-column">
          ${plate('ai')}
          <div class="board-slot"></div>
          ${plate('player')}
        </div>
        <aside class="panel side-panel">
          <div class="status-crest">
            <div class="status-emblem">${icon('shield')}</div>
            <div class="status" role="status" aria-live="polite"></div>
          </div>
          <div class="claim-slot"></div>
          ${heading(t('game.history'))}
          <ol class="history"></ol>
          <div class="engine-note"></div>
        </aside>
      </div>`;
    el.querySelector('.board-slot')!.append(this.board.root);
    el.querySelector('.profile-ai .profile-portrait')!.append(createPortrait(cfg.aiCiv, 'k', aiColor));
    el.querySelector('.profile-player .profile-portrait')!.append(createPortrait(cfg.playerCiv, 'k', cfg.playerColor));
    this.gameEls = {
      status: el.querySelector('.status')!,
      crest: el.querySelector('.status-crest')!,
      history: el.querySelector('.history')!,
      claim: el.querySelector('.claim-slot')!,
      note: el.querySelector('.engine-note')!,
      moveCount: el.querySelector('[data-role="move-count"]')!,
      ai: el.querySelector('.profile-ai')!,
      player: el.querySelector('.profile-player')!,
    };
    el.addEventListener('click', (e) => {
      const target = e.target as HTMLElement;
      const act = target.closest<HTMLElement>('[data-act]')?.dataset.act;
      if (act === 'settings') this.show('settings');
      if (act === 'restart') void this.confirmIfPlaying('game.confirmRestart', () => void this.game.restart());
      if (act === 'menu')
        void this.confirmIfPlaying('game.confirmMenu', () => {
          this.game.abandon();
          this.show('menu');
        });
      const claim = target.closest<HTMLElement>('[data-claim]')?.dataset.claim;
      if (claim) this.game.playerClaimDraw(claim as 'threefold_repetition' | 'fifty_moves');
    });
    if (this.game.engine.history().length || this.game.isAiThinking) {
      // Returning from settings mid-game: rebuild the state.
      queueMicrotask(() => {
        this.board.pieces.render(this.game.engine.pieces());
        this.rebuildHistory();
        this.refreshGameInfo();
      });
    }
    return el;
  }

  private async confirmIfPlaying(key: string, action: () => void): Promise<void> {
    const inProgress = this.game.gameResult === null && this.game.engine.history().length > 0;
    if (!inProgress || (await this.confirm(t(key)))) action();
  }

  private onReset(): void {
    this.closeModal();
    this.board.setOrientation(this.setup.playerColor);
    this.board.clearSelection();
    this.board.pieces.render(this.game.engine.pieces());
    this.board.markState(null, null);
    this.rebuildHistory();
    this.refreshGameInfo();
  }

  private async requestMove(from: Square, to: Square): Promise<void> {
    let promotion: PromotionPiece | undefined;
    if (this.game.engine.needsPromotion(from, to)) {
      const choice = await this.promotionDialog();
      if (!choice) return;
      promotion = choice;
    }
    this.game.playerMove(from, to, promotion);
  }

  private onMove(move: MoveResult): void {
    this.board.clearSelection();
    this.board.pieces.applyMove(move);
    if (move.isCheck) audio.play('check');
    else audio.play(move.captured ? 'capture' : 'move');
    this.rebuildHistory();
    this.refreshGameInfo();
  }

  private refreshGameInfo(): void {
    if (this.screen !== 'game' || !this.gameEls.status) return;
    const eng = this.game.engine;
    const history = eng.history();
    const last = history[history.length - 1] ?? null;
    const check = eng.isCheck() ? eng.kingSquare(eng.turn()) : null;
    this.board.markState(last, check);

    const over = this.game.gameResult;
    const playerTurn = this.game.isPlayerTurn();
    this.board.setInteractive(playerTurn);
    this.gameEls.ai.classList.toggle('active', !over && this.game.isAiThinking);
    this.gameEls.player.classList.toggle('active', !over && playerTurn);

    let status = '';
    if (over) status = t(`result.${over.outcome}`);
    else if (this.game.isAiThinking) status = t('game.aiThinking');
    else status = t('game.yourTurn');
    if (!over && check) status += ` · ${t('game.check')}`;
    this.gameEls.status.textContent = status;
    this.gameEls.crest.classList.toggle('thinking', this.game.isAiThinking);
    this.gameEls.crest.classList.toggle('check', !!check && !over);
    this.gameEls.crest.classList.toggle('player', !over && playerTurn);
    this.gameEls.moveCount.textContent = t('game.move', { n: Math.floor(history.length / 2) + 1 });

    const claims = this.game.playerDrawClaims();
    this.gameEls.claim.innerHTML = claims
      .map((c) => btn(t(c === 'threefold_repetition' ? 'game.claimThreefold' : 'game.claimFifty'), { icon: 'scale', size: 'sm', attrs: `data-claim="${c}"` }))
      .join('');

    this.gameEls.note.textContent = this.game.aiUsesFallback ? t('game.engineFallback') : '';
    this.renderCaptured();
  }

  private renderCaptured(): void {
    const cfg = this.setup;
    const aiColor: Color = cfg.playerColor === 'w' ? 'b' : 'w';
    const takenBy: Record<Color, PieceType[]> = { w: [], b: [] };
    for (const m of this.game.engine.history()) if (m.captured) takenBy[m.color].push(m.captured);
    const material = (c: Color) => takenBy[c].reduce((s, p) => s + PIECE_VALUE[p], 0);
    const fill = (el: HTMLElement, capturer: Color, victimCiv: CivilizationId) => {
      const box = el.querySelector('.captured')!;
      box.replaceChildren();
      const sorted = [...takenBy[capturer]].sort((a, b) => CAPTURE_ORDER.indexOf(a) - CAPTURE_ORDER.indexOf(b));
      for (const p of sorted) box.append(createPortrait(victimCiv, p, capturer === 'w' ? 'b' : 'w', 'mini'));
      const diff = material(capturer) - material(capturer === 'w' ? 'b' : 'w');
      if (diff > 0) box.append(h('span', 'material', `+${diff}`));
    };
    fill(this.gameEls.player, cfg.playerColor, cfg.aiCiv);
    fill(this.gameEls.ai, aiColor, cfg.playerCiv);
  }

  private rebuildHistory(): void {
    const list = this.gameEls.history;
    if (!list) return;
    const moves = this.game.engine.history();
    const rows: string[] = [];
    for (let i = 0; i < moves.length; i += 2) {
      const w = moves[i];
      const b = moves[i + 1];
      const latest = i + 2 >= moves.length;
      rows.push(`<li class="${latest ? 'latest' : ''}"><span class="mv">${esc(w.san)}</span><span class="mv">${b ? esc(b.san) : ''}</span></li>`);
    }
    list.innerHTML = rows.join('');
    list.scrollTop = list.scrollHeight;
  }

  private onGameOver(result: GameResult): void {
    this.refreshGameInfo();
    audio.play(result.outcome === 'victory' ? 'victory' : result.outcome === 'defeat' ? 'defeat' : 'draw');
    setTimeout(() => this.resultDialog(result), settings.get().animations ? 700 : 100);
  }

  // ───────────────────────── modals ─────────────────────────

  private openModal(content: HTMLElement, onBackdrop?: () => void, cls = ''): void {
    this.closeModal();
    const backdrop = h('div', `modal-backdrop ${cls}`);
    const dialog = h('div', 'modal panel');
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.append(content);
    backdrop.append(dialog);
    if (onBackdrop) backdrop.addEventListener('click', (e) => e.target === backdrop && onBackdrop());
    document.body.append(backdrop);
    this.modal = backdrop;
    dialog.querySelector<HTMLElement>('button')?.focus({ preventScroll: true });
  }

  private closeModal(): void {
    this.modal?.remove();
    this.modal = null;
  }

  private promotionDialog(): Promise<PromotionPiece | null> {
    return new Promise((resolve) => {
      const civ = this.setup.playerCiv;
      const color = this.setup.playerColor;
      const content = h('div', 'promotion', `${heading(t('promotion.title'))}<div class="promotion-options"></div>`);
      const opts = content.querySelector('.promotion-options')!;
      for (const p of ['q', 'r', 'b', 'n'] as PromotionPiece[]) {
        const b = h('button', 'promotion-option');
        b.dataset.piece = p;
        const med = h('span', 'medallion medallion-lg');
        med.append(createPortrait(civ, p, color));
        b.append(med, h('span', 'promotion-name', esc(t(`piece.${p}`))));
        b.addEventListener('click', () => {
          this.closeModal();
          resolve(p);
        });
        opts.append(b);
      }
      this.openModal(content, () => {
        this.closeModal();
        resolve(null);
      });
    });
  }

  private resultDialog(r: GameResult): void {
    if (this.screen !== 'game' || this.game.gameResult !== r) return;
    const who = r.claimedBy ? t(r.claimedBy === 'player' ? 'who.player' : 'who.ai') : '';
    const content = h(
      'div',
      `result result-${r.outcome}`,
      `<div class="result-rays" aria-hidden="true"></div>
       <div class="result-portrait medallion medallion-xl"></div>
       <p class="result-kicker">${esc(t('game.over'))}</p>
       <h2>${esc(t(`result.${r.outcome}`))}</h2>
       <div class="result-divider" aria-hidden="true"></div>
       <p class="result-reason">${esc(t(`reason.${r.reason}`, { who }))}</p>
       <p class="result-moves">${esc(t('result.moves', { n: r.fullMoves }))}</p>
       <div class="modal-buttons">
         ${btn(t('result.playAgain'), { act: 'again', icon: 'restart', variant: 'primary' })}
         ${btn(t('result.mainMenu'), { act: 'menu', icon: 'home', variant: 'ghost' })}
       </div>`,
    );
    const winnerColor = r.winner ?? this.setup.playerColor;
    content.querySelector('.result-portrait')!.append(createPortrait(this.civFor(winnerColor), 'k', winnerColor));
    content.addEventListener('click', (e) => {
      const act = (e.target as HTMLElement).closest<HTMLElement>('[data-act]')?.dataset.act;
      if (act === 'again') {
        this.closeModal();
        void this.game.restart();
      }
      if (act === 'menu') {
        this.closeModal();
        this.game.abandon();
        this.show('menu');
      }
    });
    this.openModal(content, undefined, 'cinematic');
  }

  private confirm(message: string): Promise<boolean> {
    return new Promise((resolve) => {
      const content = h(
        'div',
        'confirm',
        `${heading(t('common.confirm'))}<p>${esc(message)}</p><div class="modal-buttons">
          ${btn(t('common.yes'), { variant: 'primary', attrs: 'data-v="1"' })}
          ${btn(t('common.no'), { variant: 'ghost', attrs: 'data-v="0"' })}</div>`,
      );
      content.addEventListener('click', (e) => {
        const v = (e.target as HTMLElement).closest<HTMLElement>('[data-v]')?.dataset.v;
        if (v === undefined) return;
        this.closeModal();
        resolve(v === '1');
      });
      this.openModal(content, () => {
        this.closeModal();
        resolve(false);
      });
    });
  }

  private onKey(e: KeyboardEvent): void {
    if (e.key !== 'Escape') return;
    if (this.modal && this.modal.querySelector('.promotion, .confirm')) {
      this.modal.click(); // backdrop click = cancel
    } else if (this.screen === 'game') {
      this.board.clearSelection();
    }
  }

  /** Preload all portraits so swapping in real images needs no code change. */
  static async preloadAssets(): Promise<void> {
    await Promise.all([assets.preloadPortraits(), assets.preloadCivArt()]);
  }
}
