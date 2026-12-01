/**
 * UI Manager – screens (main menu, setup, game, settings) and modals
 * (promotion, game over, confirm). Talks to GameManager through its public
 * API and events only.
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
import { t, setLanguage, type Lang } from '../i18n/i18n';

type ScreenId = 'menu' | 'setup' | 'game' | 'settings';

const PIECE_VALUE: Record<PieceType, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const CAPTURE_ORDER: PieceType[] = ['q', 'r', 'b', 'n', 'p'];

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

export class UIManager {
  private app: HTMLElement;
  private screen: ScreenId = 'menu';
  private previousScreen: ScreenId = 'menu';
  private board = new BoardController();
  private setup: GameConfig = { playerCiv: 'turkish', aiCiv: 'roman', playerColor: 'w', difficulty: 'normal' };
  private gameEls: Record<string, HTMLElement> = {};
  private modal: HTMLElement | null = null;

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
    const el = { menu: () => this.menuScreen(), setup: () => this.setupScreen(), game: () => this.gameScreen(), settings: () => this.settingsScreen() }[id]();
    el.classList.add('screen', `screen-${id}`);
    if (changed) el.classList.add('enter');
    this.app.replaceChildren(el);
  }

  private menuScreen(): HTMLElement {
    const el = h('section');
    const emblems = civilizations
      .all()
      .map((c) => `<div class="menu-emblem" data-civ="${c.id}"></div>`)
      .join('');
    el.innerHTML = `
      <div class="menu-card">
        <div class="menu-emblems">${emblems}</div>
        <h1 class="logo">${esc(t('app.title'))}</h1>
        <p class="logo-sub">${esc(t('app.subtitle'))}</p>
        <nav class="menu-buttons">
          <button class="btn btn-primary" data-act="play">${esc(t('menu.play'))}</button>
          <button class="btn" data-act="settings">${esc(t('menu.settings'))}</button>
          ${isDesktopShell() ? `<button class="btn btn-ghost" data-act="exit">${esc(t('menu.exit'))}</button>` : ''}
        </nav>
      </div>`;
    el.querySelectorAll<HTMLElement>('.menu-emblem').forEach((m) => {
      m.append(createPortrait(m.dataset.civ as CivilizationId, 'k', 'w'));
    });
    el.addEventListener('click', (e) => {
      const act = (e.target as HTMLElement).closest<HTMLElement>('[data-act]')?.dataset.act;
      if (act === 'play') this.show('setup');
      if (act === 'settings') this.show('settings');
      if (act === 'exit') window.close();
    });
    return el;
  }

  private setupScreen(): HTMLElement {
    const el = h('section');
    const civCards = (group: 'playerCiv' | 'aiCiv') =>
      civilizations
        .all()
        .map(
          (c) => `<button class="civ-card ${this.setup[group] === c.id ? 'selected' : ''}" data-group="${group}" data-civ="${c.id}"
                     style="--civ-primary:${c.palette.primary};--civ-accent:${c.palette.accent}" aria-pressed="${this.setup[group] === c.id}">
                    <div class="civ-portrait" data-portrait="${c.id}"></div>
                    <span class="civ-name">${esc(t(c.nameKey))}</span>
                  </button>`,
        )
        .join('');
    const seg = (name: string, options: [string, string][], current: string) =>
      `<div class="segmented" role="radiogroup">${options
        .map(([v, label]) => `<button data-seg="${name}" data-value="${v}" class="${v === current ? 'selected' : ''}" aria-pressed="${v === current}">${esc(label)}</button>`)
        .join('')}</div>`;

    el.innerHTML = `
      <header class="screen-header"><h2>${esc(t('setup.title'))}</h2></header>
      <div class="setup-grid">
        <div class="setup-block"><h3>${esc(t('setup.playerCiv'))}</h3><div class="civ-cards">${civCards('playerCiv')}</div></div>
        <div class="setup-block"><h3>${esc(t('setup.aiCiv'))}</h3><div class="civ-cards">${civCards('aiCiv')}</div></div>
        <div class="setup-row">
          <div class="setup-block"><h3>${esc(t('setup.color'))}</h3>${seg('color', [['w', t('setup.white')], ['b', t('setup.black')]], this.setup.playerColor)}</div>
          <div class="setup-block"><h3>${esc(t('setup.difficulty'))}</h3>${seg(
            'difficulty',
            (['easy', 'normal', 'hard'] as Difficulty[]).map((d) => [d, t(`difficulty.${d}`)]),
            this.setup.difficulty,
          )}</div>
        </div>
      </div>
      <footer class="screen-footer">
        <button class="btn btn-ghost" data-act="back">${esc(t('common.back'))}</button>
        <button class="btn btn-primary" data-act="start">${esc(t('setup.start'))}</button>
      </footer>`;

    el.querySelectorAll<HTMLElement>('[data-portrait]').forEach((p) => {
      const group = p.closest<HTMLElement>('[data-group]')!.dataset.group;
      // Show the opponent's emblem in the opposite frame colour for contrast.
      const side: Color = group === 'playerCiv' ? this.setup.playerColor : this.setup.playerColor === 'w' ? 'b' : 'w';
      p.append(createPortrait(p.dataset.portrait as CivilizationId, civilizations.get(p.dataset.portrait as CivilizationId).emblemPiece, side));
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
    el.innerHTML = `
      <header class="screen-header"><h2>${esc(t('settings.title'))}</h2></header>
      <div class="settings-list">
        <label class="setting"><span>${esc(t('settings.music'))}</span>
          <input type="range" min="0" max="100" value="${Math.round(s.musicVolume * 100)}" data-key="musicVolume"></label>
        <label class="setting"><span>${esc(t('settings.sfx'))}</span>
          <input type="range" min="0" max="100" value="${Math.round(s.sfxVolume * 100)}" data-key="sfxVolume"></label>
        <label class="setting"><span>${esc(t('settings.legalMoves'))}</span>
          <input type="checkbox" class="toggle" ${s.showLegalMoves ? 'checked' : ''} data-key="showLegalMoves"></label>
        <label class="setting"><span>${esc(t('settings.animations'))}</span>
          <input type="checkbox" class="toggle" ${s.animations ? 'checked' : ''} data-key="animations"></label>
        <label class="setting"><span>${esc(t('settings.language'))}</span>
          <select data-key="language">
            <option value="tr" ${s.language === 'tr' ? 'selected' : ''}>Türkçe</option>
            <option value="en" ${s.language === 'en' ? 'selected' : ''}>English</option>
          </select></label>
      </div>
      <footer class="screen-footer"><button class="btn btn-primary" data-act="back">${esc(t('common.back'))}</button></footer>`;
    el.addEventListener('input', (e) => {
      const input = e.target as HTMLInputElement;
      const key = input.dataset.key;
      if (key === 'musicVolume' || key === 'sfxVolume') settings.update({ [key]: Number(input.value) / 100 });
    });
    el.addEventListener('change', (e) => {
      const input = e.target as HTMLInputElement;
      const key = input.dataset.key;
      if (key === 'showLegalMoves' || key === 'animations') settings.update({ [key]: input.checked });
      if (key === 'sfxVolume') audio.play('move');
      if (key === 'language') {
        settings.update({ language: input.value as Lang });
        setLanguage(input.value as Lang);
        document.title = t('app.title');
        this.show('settings');
      }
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
    const profile = (who: 'ai' | 'player') => {
      const civ = civilizations.get(who === 'ai' ? cfg.aiCiv : cfg.playerCiv);
      const name = who === 'ai' ? t('game.ai', { level: t(`difficulty.${cfg.difficulty}`) }) : t('game.you');
      return `<div class="profile profile-${who}" data-who="${who}" style="--civ-primary:${civ.palette.primary};--civ-accent:${civ.palette.accent}">
          <div class="profile-portrait"></div>
          <div class="profile-info">
            <div class="profile-name">${esc(name)}</div>
            <div class="profile-civ">${esc(t(civ.nameKey))} · ${esc(t((who === 'ai' ? aiColor : cfg.playerColor) === 'w' ? 'setup.white' : 'setup.black'))}</div>
            <div class="captured" aria-label="${esc(t('game.captured'))}"></div>
          </div>
          <div class="turn-dot" title=""></div>
        </div>`;
    };
    el.innerHTML = `
      <div class="game-layout">
        <div class="board-column">
          ${profile('ai')}
          <div class="board-slot"></div>
          ${profile('player')}
        </div>
        <aside class="side-panel">
          <div class="status" role="status" aria-live="polite"></div>
          <div class="claim-slot"></div>
          <h3>${esc(t('game.history'))}</h3>
          <ol class="history"></ol>
          <div class="engine-note"></div>
          <div class="game-buttons">
            <button class="btn" data-act="restart">${esc(t('game.restart'))}</button>
            <button class="btn btn-ghost" data-act="menu">${esc(t('game.menu'))}</button>
          </div>
        </aside>
      </div>`;
    el.querySelector('.board-slot')!.append(this.board.root);
    el.querySelector('.profile-ai .profile-portrait')!.append(createPortrait(cfg.aiCiv, 'k', aiColor));
    el.querySelector('.profile-player .profile-portrait')!.append(createPortrait(cfg.playerCiv, 'k', cfg.playerColor));
    this.gameEls = {
      status: el.querySelector('.status')!,
      history: el.querySelector('.history')!,
      claim: el.querySelector('.claim-slot')!,
      note: el.querySelector('.engine-note')!,
      ai: el.querySelector('.profile-ai')!,
      player: el.querySelector('.profile-player')!,
    };
    el.addEventListener('click', (e) => {
      const target = e.target as HTMLElement;
      const act = target.closest<HTMLElement>('[data-act]')?.dataset.act;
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
    if (!over && check) status += ` — ${t('game.check')}`;
    this.gameEls.status.textContent = status;
    this.gameEls.status.classList.toggle('thinking', this.game.isAiThinking);
    this.gameEls.status.classList.toggle('check', !!check && !over);

    // Draw claims.
    const claims = this.game.playerDrawClaims();
    this.gameEls.claim.innerHTML = claims
      .map((c) => `<button class="btn btn-small" data-claim="${c}">${esc(t(c === 'threefold_repetition' ? 'game.claimThreefold' : 'game.claimFifty'))}</button>`)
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
      rows.push(`<li><span class="mv">${esc(w.san)}</span><span class="mv">${b ? esc(b.san) : ''}</span></li>`);
    }
    list.innerHTML = rows.join('');
    list.scrollTop = list.scrollHeight;
  }

  private onGameOver(result: GameResult): void {
    this.refreshGameInfo();
    audio.play(result.outcome === 'victory' ? 'victory' : result.outcome === 'defeat' ? 'defeat' : 'draw');
    setTimeout(() => this.resultDialog(result), settings.get().animations ? 600 : 100);
  }

  // ───────────────────────── modals ─────────────────────────

  private openModal(content: HTMLElement, onBackdrop?: () => void): void {
    this.closeModal();
    const backdrop = h('div', 'modal-backdrop');
    const dialog = h('div', 'modal');
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.append(content);
    backdrop.append(dialog);
    if (onBackdrop) backdrop.addEventListener('click', (e) => e.target === backdrop && onBackdrop());
    document.body.append(backdrop);
    this.modal = backdrop;
    dialog.querySelector<HTMLElement>('button')?.focus();
  }

  private closeModal(): void {
    this.modal?.remove();
    this.modal = null;
  }

  private promotionDialog(): Promise<PromotionPiece | null> {
    return new Promise((resolve) => {
      const civ = this.setup.playerCiv;
      const color = this.setup.playerColor;
      const content = h('div', 'promotion', `<h3>${esc(t('promotion.title'))}</h3><div class="promotion-options"></div>`);
      const opts = content.querySelector('.promotion-options')!;
      for (const p of ['q', 'r', 'b', 'n'] as PromotionPiece[]) {
        const b = h('button', 'promotion-option');
        b.dataset.piece = p;
        b.append(createPortrait(civ, p, color), h('span', '', esc(t(`piece.${p}`))));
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
      `<div class="result-portrait"></div>
       <h2>${esc(t(`result.${r.outcome}`))}</h2>
       <p class="result-reason">${esc(t(`reason.${r.reason}`, { who }))}</p>
       <p class="result-moves">${esc(t('result.moves', { n: r.fullMoves }))}</p>
       <div class="modal-buttons">
         <button class="btn btn-primary" data-act="again">${esc(t('result.playAgain'))}</button>
         <button class="btn btn-ghost" data-act="menu">${esc(t('result.mainMenu'))}</button>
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
    this.openModal(content);
  }

  private confirm(message: string): Promise<boolean> {
    return new Promise((resolve) => {
      const content = h(
        'div',
        'confirm',
        `<p>${esc(message)}</p><div class="modal-buttons">
          <button class="btn btn-primary" data-v="1">${esc(t('common.yes'))}</button>
          <button class="btn btn-ghost" data-v="0">${esc(t('common.no'))}</button></div>`,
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
    await assets.preloadPortraits();
  }
}
