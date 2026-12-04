/**
 * UI Manager – screens (main menu, setup, game, settings) and modals
 * (promotion, game over, confirm). Talks to GameManager through its public
 * API and events only. All markup is built from a small component kit
 * (button / panel / medallion / icon) so the look stays consistent.
 */
import type { Color, GameOverReason, MoveResult, PieceType, PromotionPiece, Square } from '../core/ChessEngine';
import { GameManager, type GameConfig, type GameEvent, type GameResult } from '../game/GameManager';
import type { MatchController } from '../game/MatchController';
import { online, type MatchView } from '../online/OnlineClient';
import { OnlineMatch, type OnlineNotice } from '../online/OnlineMatch';
import { LobbyView, type LobbyKind } from './LobbyView';
import { parsePosition } from '../core/positionInput';
import { explainHint, explainIllegal } from '../core/explain';
import { hintText, illegalText } from '../i18n/explainText';
import type { Difficulty } from '../ai/AIController';
import { BoardController, DEFAULT_BOARD_THEME } from '../board/BoardController';
import { pieceTitle } from '../board/PieceController';
import { civilizations, type CivilizationId } from '../civ/CivilizationManager';
import { assets } from '../assets/AssetManager';
import { audio, SOUND_PACKS, type SoundPackId } from '../audio/AudioManager';
import { voice, CIV_VOICES } from '../audio/voice';
import { settings } from '../settings/SettingsManager';
import { applyLanguage, getLanguage, LANGUAGE_NAMES, t, type Lang } from '../i18n/i18n';
import { icon, type IconName } from './icons';
import { h, esc, btn, iconBtn, sceneVar, bannerImg, heading, isDesktopShell, identity, civStyle } from './kit';
import { ProfileView, type ProfileTab } from './ProfileView';
import { SetupView } from './SetupView';
import { installUiArt, appBar, windowHead, sectionHead, footBar, plate, toolButton } from './window';
import { profiles, cleanUsername, civRank, type MatchSummary } from '../profile/ProfileStore';
import { rankInsignia } from './ranks';
import { AVATARS, TITLES, findById } from '../profile/catalog';
import { boardLook } from '../profile/boardLook';
import { levelProgress } from '../profile/progression';
import { pieceAsset, pieceBust, preloadPieceSets, ROLE } from '../board/pieceArt';

type ScreenId = 'menu' | 'setup' | 'game' | 'settings' | 'profile' | 'onboarding' | 'lobby';
/** The four ways to play. `local` is the classic match against the computer. */
export type PlayMode = 'online' | 'friend' | 'training' | 'local';
const PLAY_MODES: { id: PlayMode; icon: IconName }[] = [
  { id: 'online', icon: 'globe' },
  { id: 'friend', icon: 'link' },
  { id: 'training', icon: 'target' },
  { id: 'local', icon: 'cpu' },
];
const MODE_KEY = 'cc.playMode';
/** Set once this browser has a guest session on the game server (so a refresh can reconnect). */
const ONLINE_KEY = 'cc.online';

const PIECE_VALUE: Record<PieceType, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const CAPTURE_ORDER: PieceType[] = ['q', 'r', 'b', 'n', 'p'];
const DIFFICULTIES: Difficulty[] = ['easy', 'normal', 'hard'];
/** The AI commander's rank on its banner, by difficulty. */
const AI_RANK: Record<Difficulty, string> = { easy: 'tactician', normal: 'regent', hard: 'sovereign' };
/** The cloaks draped around the match, by the host's civilization. */
/** Tone of the worn warrior cloaks behind the banners, by the host's civilization (one geometry, four dyes). */
const MATCH_CLOAK: Record<CivilizationId, string> = { japanese: 'navy', roman: 'charcoal', turkish: 'crimson', egyptian: 'teal' };

/** m:ss, and tenths under 20 s. */
function fmtClock(ms: number): string {
  const v = Math.max(0, ms);
  if (v < 20_000) return `${Math.floor(v / 1000)}.${Math.floor((v % 1000) / 100)}`;
  const s = Math.ceil(v / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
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
  /** The controller of the match on screen: the local AI game / training, or an online match. */
  private game: MatchController;
  /** Mode chosen on the main menu (PLAY starts it). */
  private playMode: PlayMode = 'local';
  /** What the match screen is running right now. */
  private matchMode: 'local' | 'training' | 'online' = 'local';
  private onlineMatch: OnlineMatch | null = null;
  private lobbyKind: LobbyKind = 'friend';
  private joinCode: string | undefined;
  /** Training start position (FEN or PGN text as typed) and its parse error, if any. */
  private trainingText = '';
  private trainingError = '';

  constructor(root: HTMLElement, private local: GameManager) {
    this.app = root;
    this.game = local;
    try {
      const m = localStorage.getItem(MODE_KEY) as PlayMode | null;
      if (m && PLAY_MODES.some((x) => x.id === m)) this.playMode = m;
    } catch {
      /* storage unavailable: default mode */
    }
    installUiArt();
    this.board.setLabel(t('game.boardLabel'));
    this.board.setDelegate({
      canSelect: (sq) => this.game.canPlayerMovePiece(sq),
      targets: (sq) => (this.game.canPlayerMovePiece(sq) ? this.game.engine.legalMovesFrom(sq) : []),
      onSelect: () => audio.play('select'),
      onIllegal: (from, to) => this.onRefused(from, to),
      onMoveRequest: (from, to) => void this.requestMove(from, to),
    });
    this.board.pieces.setCivResolver((color) => this.civFor(color));
    this.applyProfile();
    profiles.onChange(() => this.applyProfile());
    this.local.on((e) => this.game === this.local && this.onGameEvent(e));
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
      // buttons tick, except those that start a game (the game-start sound plays instead)
      const b = (e.target as HTMLElement).closest<HTMLElement>('.btn, .icon-btn');
      if (b && !['start', 'again', 'swap', 'restart'].includes(b.dataset.act ?? '')) audio.play('select');
    });
    // a live online match follows the player around the app (refresh, reconnect)
    online.on((e) => {
      if (e.type === 'welcome' && e.match?.status === 'active' && this.screen !== 'lobby' && this.onlineMatch?.id !== e.match.id) this.offerResume(e.match);
    });
  }

  private onGameEvent(e: GameEvent): void {
      if (e.type === 'turn' && this.matchMode === 'online') this.refreshRematch();
      if (e.type === 'move') this.onMove(e.move, e.by);
      else if (e.type === 'turn') this.refreshGameInfo();
      else if (e.type === 'over') this.onGameOver(e.result);
      else if (e.type === 'reset') {
        this.onReset();
        audio.play('gameStart');
      }
      else if (e.type === 'sync') this.onSync();
  }

  start(): void {
    // a share link opened while the app is already running
    window.addEventListener('hashchange', () => this.takeJoinLink());
    if (this.takeJoinLink()) return;
    this.show(profiles.isOnboarded() ? 'menu' : 'onboarding');
    this.resumeOnline();
  }

  /** A share link (#join=CODE) opens the friend lobby and joins right away; the code leaves the address bar. */
  private takeJoinLink(): boolean {
    const m = /^#join=([A-Za-z0-9-]{4,16})$/.exec(location.hash);
    if (!m) return false;
    history.replaceState(null, '', location.pathname + location.search);
    if (this.screen === 'game' && this.onlineMatch && !this.onlineMatch.gameResult) return true; // finish the running game first
    this.joinCode = m[1];
    this.lobbyKind = 'friend';
    this.show('lobby');
    return true;
  }

  /** After a refresh: if this browser played online before, reconnect quietly; a live game reopens on its own. */
  private resumeOnline(): void {
    let played = false;
    try {
      played = localStorage.getItem(ONLINE_KEY) === '1';
    } catch {
      /* no storage: nothing to resume */
    }
    if (!played) return;
    const p = profiles.get();
    const off = online.on((e) => {
      if (e.type === 'welcome' || e.type === 'status') {
        // no server (or nothing running): stop trying in the background
        if (e.type === 'welcome' ? !e.match : e.status === 'unavailable') {
          off();
          if (this.screen !== 'lobby' && !this.onlineMatch) online.disconnect();
        } else if (e.type === 'welcome') off();
      }
    });
    void online.connect(cleanUsername(p.username) || t('game.you'), p.civ);
  }

  // ───────────────────────── play modes ─────────────────────────

  private setPlayMode(m: PlayMode): void {
    this.playMode = m;
    try {
      localStorage.setItem(MODE_KEY, m);
    } catch {
      /* not remembered */
    }
  }

  /** PLAY on the main menu: start the chosen mode. */
  private startMode(m: PlayMode): void {
    if (m === 'online' || m === 'friend') return this.openLobby(m === 'online' ? 'queue' : 'friend');
    this.matchMode = m;
    // the engine loads in its Web Worker as soon as the computer-opponent setup opens
    this.local.preloadAI();
    this.show('setup');
  }

  private openLobby(kind: LobbyKind): void {
    if (this.onlineMatch && !this.onlineMatch.gameResult) return this.enterOnline(this.onlineMatch.view);
    this.lobbyKind = kind;
    this.show('lobby');
  }

  private lobbyScreen(): HTMLElement {
    const p = profiles.get();
    try {
      localStorage.setItem(ONLINE_KEY, '1');
    } catch {
      /* resume after refresh needs storage */
    }
    const view = new LobbyView({
      client: online,
      kind: this.lobbyKind,
      name: cleanUsername(p.username) || t('game.you'),
      civ: p.civ,
      joinCode: this.joinCode,
      play: (v) => this.enterOnline(v),
      menu: () => this.show(profiles.isOnboarded() ? 'menu' : 'onboarding'),
      toast: (m) => this.toast(m),
    });
    this.joinCode = undefined;
    this.screenCleanup = () => view.dispose();
    return view.render();
  }

  /** Opens the match screen on an online match (from the lobby, a reconnect or a rematch). */
  private enterOnline(v: MatchView): void {
    if (this.onlineMatch?.id !== v.id) {
      this.onlineMatch?.dispose();
      const match = new OnlineMatch(online, v);
      match.on((e) => this.game === match && this.onGameEvent(e));
      match.onNotice((n) => this.game === match && this.onOnlineNotice(n));
      this.onlineMatch = match;
    }
    const match = this.onlineMatch!;
    const opp = match.opponent;
    this.local.abandon();
    this.game = match;
    this.matchMode = 'online';
    const civIds = civilizations.all().map((c) => c.id);
    const oppCiv = (civIds.includes(opp?.civ as CivilizationId) ? opp!.civ : 'roman') as CivilizationId;
    this.setup = { ...this.setup, playerCiv: profiles.get().civ, aiCiv: oppCiv, playerColor: match.playerColor };
    preloadPieceSets([this.setup.playerCiv, this.setup.aiCiv]);
    this.lastSummary = null;
    this.flipped = false;
    this.board.setOrientation(match.playerColor);
    this.show('game');
    this.onReset();
    if (match.gameResult) setTimeout(() => this.resultDialog(match.gameResult!), 100);
    else audio.play('gameStart');
  }

  /** A live online game exists (e.g. after a refresh): take the player back to it. */
  private offerResume(v: MatchView): void {
    if (this.screen === 'game' && this.matchMode !== 'online' && this.game.gameResult === null && this.game.engine.history().length) {
      this.toast(t('net.resumeLater'));
      return;
    }
    this.enterOnline(v);
  }

  private onOnlineNotice(n: OnlineNotice): void {
    if (n.type === 'rejected') {
      const known = ['stale_version', 'not_your_turn', 'illegal_move', 'time_expired', 'timeout', 'rate_limited', 'not_active', 'promotion_required'];
      this.toast(t(known.includes(n.error) ? `net.rejected.${n.error}` : 'net.rejected.other'), 'warn');
      audio.play('illegal');
    }
    if (n.type === 'next' && this.onlineMatch && this.screen === 'game') {
      const next = n.matchId;
      if (next !== this.onlineMatch.id) void online.send({ type: 'match.sync', matchId: next }).then((a) => a.ok && a.match && this.enterOnline(a.match)).catch(() => undefined);
    }
    this.refreshOnline();
  }

  private profileView: ProfileView | null = null;
  private profileTab: ProfileTab = 'profile';

  /** Profile cosmetics → the next match (civilization) and the board material. */
  private applyProfile(): void {
    const p = profiles.get();
    if (this.screen !== 'game') {
      this.setup.playerCiv = p.civ;
      if (this.setup.aiCiv === p.civ) this.setup.aiCiv = civilizations.all().find((c) => c.id !== p.civ)!.id;
    }
    this.board.setLook(boardLook(p.boardId));
  }

  private openProfile(tab: ProfileTab = 'profile'): void {
    this.profileTab = tab;
    this.show('profile');
  }

  private toast(message: string, tone: 'ok' | 'warn' = 'ok'): void {
    const el = h('div', `toast toast-${tone}`, `${icon(tone === 'warn' ? 'shield' : 'check')}<span>${esc(message)}</span>`);
    el.setAttribute('role', 'status');
    document.body.append(el);
    setTimeout(() => el.classList.add('out'), 1800);
    setTimeout(() => el.remove(), 2300);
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
    this.profileView = null;
    const el = {
      menu: () => this.menuScreen(),
      setup: () => this.setupScreen(),
      game: () => this.gameScreen(),
      settings: () => this.settingsScreen(),
      profile: () => this.profileScreen(),
      onboarding: () => this.onboardingScreen(),
      lobby: () => this.lobbyScreen(),
    }[id]();
    el.classList.add('screen', `screen-${id}`);
    if (changed) el.classList.add('enter');
    this.app.replaceChildren(el);
  }

  private onboardingScreen(): HTMLElement {
    return new SetupView({
      play: () => this.startMode('local'),
      customize: () => this.openProfile('appearance'),
      menu: () => this.show('menu'),
    }).render();
  }

  private profileScreen(): HTMLElement {
    const view = new ProfileView(
      {
        confirm: (m) => this.confirm(m),
        exit: () => this.show('menu'),
        afterReset: () => this.show('onboarding'),
        toast: (m) => this.toast(m),
        play: () => this.startMode('local'),
      },
      this.profileTab,
    );
    this.profileView = view;
    return view.render();
  }

  private menuScreen(): HTMLElement {
    const el = h('section');
    const p = profiles.get();
    const civ = civilizations.get(p.civ);
    const lp = levelProgress(p.xp);
    const title = findById(TITLES, p.titleId) ?? TITLES[0];
    const name = cleanUsername(p.username);
    const base = import.meta.env?.BASE_URL ?? './';
    const art = (f: string) => `url('${new URL(`${base}assets/ui/menu/${f}`, document.baseURI).href}')`;
    el.setAttribute('style', `--mm-band:${art('band.webp')};--mm-stone:${art('stone.webp')};--mm-plate:${art('plate-dark.webp')};--mm-plate-gold:${art('plate-gold.webp')}`);
    el.innerHTML = `
      <header class="mm-top">
        <div class="mm-civ" aria-label="${esc(t('menu.activeCiv'))}">
          <span class="mm-emblem">${bannerImg(p.civ, 'mm-banner')}</span>
          <span class="mm-rule" aria-hidden="true"></span>
          <span class="mm-civ-text">
            <span class="mm-kicker">${esc(t('menu.activeCiv'))}</span>
            <span class="mm-civ-name">${esc(t(civ.nameKey))}</span>
            <span class="mm-civ-tag">${esc(t(`${civ.nameKey}.born`))}</span>
          </span>
          <span class="mm-rule mm-rule-short" aria-hidden="true"></span>
          <button class="mm-change" data-act="change-civ">${icon('swap')}<span>${esc(t('menu.change'))}</span></button>
        </div>
        <button class="mm-player" data-act="profile" aria-label="${esc(t('menu.profile'))}: ${esc(name)}">
          ${identity(p, 'sm')}
          <span class="mm-rule" aria-hidden="true"></span>
          <span class="mm-player-text">
            <b class="uname">${esc(name)}</b>
            <small>${esc(t('menu.level', { n: lp.level }))} · ${esc(title.name)}</small>
            <span class="mm-xp"><i style="width:${(lp.ratio * 100).toFixed(1)}%"></i></span>
          </span>
        </button>
      </header>
      <div class="mm-title">
        <img class="mm-crown" src="${base}assets/ui/menu/crown.webp" alt="" draggable="false">
        <h1 class="mm-heading" lang="en"><span class="mm-heading-top">Chess</span><span class="mm-heading-main">Civilizations</span></h1>
        <p class="mm-motto"><span aria-hidden="true"></span>${esc(t('menu.motto'))}<span aria-hidden="true"></span></p>
      </div>
      <div class="mm-modes" role="radiogroup" aria-label="${esc(t('mode.label'))}">${PLAY_MODES.map(
        (m) => `<button class="mm-mode ${this.playMode === m.id ? 'selected' : ''}" role="radio" aria-checked="${this.playMode === m.id}" data-mode="${m.id}">
            ${icon(m.icon)}<span class="mm-mode-text"><b>${esc(t(`mode.${m.id}`))}</b><small>${esc(t(`mode.${m.id}.desc`))}</small></span></button>`,
      ).join('')}</div>
      <nav class="mm-band" aria-label="${esc(t('menu.title'))}">
        <button class="mm-btn mm-play" data-act="play" aria-describedby="mm-play-mode">${icon('play')}<span>${esc(t('menu.play'))}</span><span class="sr-only" id="mm-play-mode">${esc(t(`mode.${this.playMode}`))}</span></button>
        <button class="mm-btn mm-profile" data-act="profile">${icon('user')}<span>${esc(t('menu.profile'))}</span></button>
        <button class="mm-btn mm-settings" data-act="settings">${icon('settings')}<span>${esc(t('menu.settings'))}</span></button>
        ${isDesktopShell() ? `<button class="mm-exit" data-act="exit" aria-label="${esc(t('menu.exitGame'))}" title="${esc(t('menu.exitGame'))}">${icon('exit')}</button>` : ''}
      </nav>`;
    const modes = el.querySelector<HTMLElement>('.mm-modes')!;
    const pick = (b: HTMLElement, focus = false) => {
      this.setPlayMode(b.dataset.mode as PlayMode);
      modes.querySelectorAll<HTMLElement>('.mm-mode').forEach((o) => {
        o.classList.toggle('selected', o === b);
        o.setAttribute('aria-checked', String(o === b));
        o.tabIndex = o === b ? 0 : -1;
      });
      el.querySelector('#mm-play-mode')!.textContent = t(`mode.${this.playMode}`);
      if (focus) b.focus();
    };
    modes.querySelectorAll<HTMLElement>('.mm-mode').forEach((o) => (o.tabIndex = o.classList.contains('selected') ? 0 : -1));
    modes.addEventListener('keydown', (e) => {
      const all = [...modes.querySelectorAll<HTMLElement>('.mm-mode')];
      const i = all.indexOf(document.activeElement as HTMLElement);
      const d = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
      if (d && i >= 0) {
        e.preventDefault();
        pick(all[(i + d + all.length) % all.length], true);
      }
      if (e.key === 'Enter' && i >= 0) this.startMode(this.playMode);
    });
    // a double click / double tap on a mode starts it straight away
    modes.addEventListener('dblclick', (e) => {
      if ((e.target as HTMLElement).closest('.mm-mode')) this.startMode(this.playMode);
    });
    el.addEventListener('click', (e) => {
      const mode = (e.target as HTMLElement).closest<HTMLElement>('.mm-mode');
      if (mode) return pick(mode);
      const act = (e.target as HTMLElement).closest<HTMLElement>('[data-act]')?.dataset.act;
      if (act === 'play') this.startMode(this.playMode);
      if (act === 'profile') this.openProfile('profile');
      if (act === 'change-civ') this.openProfile('appearance');
      if (act === 'settings') this.show('settings');
      if (act === 'exit') window.close();
    });
    return el;
  }

  /** Re-renders the setup screen and puts keyboard focus back on the chosen control. */
  private rerenderKeepingFocus(selector: string): void {
    const hadFocus = document.activeElement instanceof HTMLElement && document.activeElement.matches(':focus-visible');
    const scroll = this.app.querySelector('.w-body')?.scrollTop ?? 0;
    this.show('setup');
    const body = this.app.querySelector('.w-body');
    if (body) body.scrollTop = scroll;
    const target = this.app.querySelector<HTMLElement>(selector);
    if (target && hadFocus) target.focus({ preventScroll: true });
  }

  private setupScreen(): HTMLElement {
    const el = h('section');
    const aiColor: Color = this.setup.playerColor === 'w' ? 'b' : 'w';
    const training = this.matchMode === 'training';
    const base = import.meta.env?.BASE_URL ?? './';
    const trainingBlock = training
      ? `<div class="training-pos w-well">
          <h3 class="option-label">${icon('history')}<span>${esc(t('training.position'))}</span></h3>
          <textarea class="lb-input tr-pos" data-role="position" rows="3" spellcheck="false" aria-describedby="tr-err" placeholder="${esc(t('training.positionHint'))}">${esc(this.trainingText)}</textarea>
          <p class="tr-err" id="tr-err" role="alert">${this.trainingError ? esc(t(`training.err.${this.trainingError}`)) : ''}</p>
          <p class="tr-license">${esc(t('training.engine'))} · <a href="${base}engine/COPYING.txt" target="_blank" rel="noopener">${esc(t('training.licence'))}</a> · <a href="${base}engine/SOURCE.txt" target="_blank" rel="noopener">${esc(t('training.source'))}</a> · <span data-role="engine-state">${esc(t(this.local.aiUsesFallback ? 'training.engineFallback' : 'training.engineLoading'))}</span></p>
        </div>`
      : '';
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

    const civName = (c: CivilizationId) => t(civilizations.get(c).nameKey);
    const faceoff = `
      <div class="faceoff" aria-hidden="true">
        ${(['player', 'ai'] as const)
          .map((who) => {
            const civ = who === 'player' ? this.setup.playerCiv : this.setup.aiCiv;
            const col: Color = who === 'player' ? this.setup.playerColor : aiColor;
            return `<figure class="fo-side fo-${who} side-${col === 'w' ? 'white' : 'black'}" style="${civStyle(civ)}">
                <span class="fo-glow"></span>
                <img src="${pieceAsset(civ, 'k', col)}" alt="" draggable="false">
                <figcaption><b>${esc(t(civilizations.get(civ).nameKey))}</b><span>${esc(t(`char.${civ}.king`))}</span></figcaption>
              </figure>`;
          })
          .join('<span class="fo-vs">VS</span>')}
      </div>`;
    el.classList.add('w-screen', 'w-fit', 'setup-screen');
    if (training) el.classList.add('training-screen');
    el.innerHTML = `
      ${appBar(t('win.setup.section'))}
      <div class="w-window su-window">
        ${windowHead(t(training ? 'training.kicker' : 'win.setup.kicker'), t(training ? 'training.title' : 'setup.title'), faceoff)}
        <div class="w-body su-body">
      <div class="setup-armies">
        <div class="army w-well" data-side="player">
          <header class="army-head">${icon('user')}<h3>${esc(t('setup.playerCiv'))}</h3><em class="side-tag"><span class="side-chip side-chip-${this.setup.playerColor === 'w' ? 'white' : 'black'}"></span>${esc(t(this.setup.playerColor === 'w' ? 'setup.white' : 'setup.black'))}</em></header>
          <div class="civ-cards">${civCards('playerCiv')}</div>
        </div>
        <div class="versus" aria-hidden="true"><span>${esc(t('setup.vs'))}</span></div>
        <div class="army w-well" data-side="ai">
          <header class="army-head">${icon('cpu')}<h3>${esc(t('setup.aiCiv'))}</h3><em class="side-tag"><span class="side-chip side-chip-${aiColor === 'w' ? 'white' : 'black'}"></span>${esc(t(aiColor === 'w' ? 'setup.white' : 'setup.black'))}</em></header>
          <div class="civ-cards">${civCards('aiCiv')}</div>
        </div>
      </div>
      <div class="setup-options w-well">
        <section class="option-group" aria-label="${esc(t('setup.color'))}"><h3 class="option-label">${icon('shield')}<span>${esc(t('setup.color'))}</span></h3><div class="segmented">${sideOpt('w')}${sideOpt('b')}</div></section>
        <div class="option-divider" aria-hidden="true"><i></i></div>
        <section class="option-group" aria-label="${esc(t('setup.difficulty'))}"><h3 class="option-label">${icon('cpu')}<span>${esc(t('setup.difficulty'))}</span></h3><div class="segmented">${DIFFICULTIES.map(diffOpt).join('')}</div></section>
      </div>
      ${trainingBlock}
        </div>
        ${footBar(
          `<b>${esc(t('win.setup.status', { a: civName(this.setup.playerCiv), b: civName(this.setup.aiCiv) }))}</b><span>${esc(
            t('win.setup.statusNote', { side: t(this.setup.playerColor === 'w' ? 'setup.white' : 'setup.black'), level: t(`difficulty.${this.setup.difficulty}`) }),
          )}</span>`,
          plate(t('common.back'), { act: 'back', icon: 'back' }) + plate(t('setup.start'), { act: 'start', icon: 'swords', gold: true }),
        )}
      </div>
      <p class="w-tagline">${esc(t('pw.tagline'))}</p>`;

    // list medallions: the civilization's emblem – recognisable at a glance (the kings stand in the face-off above)
    el.querySelectorAll<HTMLElement>('[data-portrait]').forEach((p) => {
      const civ = p.dataset.portrait as CivilizationId;
      const url = assets.civImage(civ, 'emblem');
      p.classList.add('emblem-medallion');
      p.innerHTML = url ? `<img src="${url}" alt="" draggable="false">` : '';
    });

    el.addEventListener('click', (e) => {
      const target = e.target as HTMLElement;
      const card = target.closest<HTMLElement>('.civ-card');
      if (card) {
        this.setup[card.dataset.group as 'playerCiv' | 'aiCiv'] = card.dataset.civ as CivilizationId;
        audio.play('select');
        return this.rerenderKeepingFocus(`.civ-card[data-group="${card.dataset.group}"][data-civ="${card.dataset.civ}"]`);
      }
      const seg = target.closest<HTMLElement>('[data-seg]');
      if (seg) {
        if (seg.dataset.seg === 'color') this.setup.playerColor = seg.dataset.value as Color;
        if (seg.dataset.seg === 'difficulty') this.setup.difficulty = seg.dataset.value as Difficulty;
        audio.play('select');
        return this.rerenderKeepingFocus(`[data-seg="${seg.dataset.seg}"][data-value="${seg.dataset.value}"]`);
      }
      const act = target.closest<HTMLElement>('[data-act]')?.dataset.act;
      if (act === 'back' || act === 'close') this.show('menu');
      if (act === 'start') void this.startGame();
    });
    if (training) {
      el.addEventListener('input', (e) => {
        const ta = e.target as HTMLTextAreaElement;
        if (ta.dataset.role === 'position') this.trainingText = ta.value;
      });
      // the engine's state, once it has loaded (or fallen back) in its worker
      void this.local.whenAiReady().then(() => {
        const st = el.querySelector('[data-role="engine-state"]');
        if (st) st.textContent = t(this.local.aiUsesFallback ? 'training.engineFallback' : 'training.engineReady');
      });
    }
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
    const toggle = (key: 'showLegalMoves' | 'animations' | 'voiceLines', ic: IconName, label: string, hint: string) =>
      `<label class="setting">${icon(ic)}<span class="setting-text"><span class="setting-label">${esc(label)}</span><span class="setting-hint">${esc(hint)}</span></span>
        <input type="checkbox" class="toggle" ${s[key] ? 'checked' : ''} data-key="${key}"></label>`;
    el.classList.add('w-screen', 'w-fit', 'settings-screen');
    el.innerHTML = `
      ${appBar(t('win.settings.section'))}
      <div class="w-window st-window">
        ${windowHead(t('win.settings.kicker'), t('settings.title'))}
        <div class="w-body st-body">
          <section class="st-col settings-group">
            ${sectionHead('', t('settings.audio'), t('win.settings.audioNote'))}
            ${slider('musicVolume', 'music', t('settings.music'), t('settings.musicHint'))}
            ${slider('sfxVolume', 'sound', t('settings.sfx'), '')}
            <div class="setting setting-packs" role="group" aria-labelledby="pack-label">${icon('sound')}<span class="setting-text"><span class="setting-label" id="pack-label">${esc(t('settings.soundPack'))}</span><span class="setting-hint">${esc(t('settings.soundPackHint'))}</span></span>
              <div class="pack-options w-well" role="radiogroup" aria-labelledby="pack-label">${SOUND_PACKS.map(
                (p) => `<button class="plate pack-opt ${s.soundPack === p ? 'selected gold' : ''}" role="radio" aria-checked="${s.soundPack === p}" data-pack="${p}">
                  <span class="pack-name">${esc(t(`sound.${p}`))}</span><span class="pack-desc">${esc(t(`sound.${p}.desc`))}</span>
                  <span class="pack-play" aria-hidden="true">${icon('play')}</span></button>`,
              ).join('')}</div>
            </div>
            ${toggle('voiceLines', 'sound', t('settings.voiceLines'), t('settings.voiceHint'))}
          </section>
          <section class="st-col settings-group">
            ${sectionHead('', t('settings.gameplay'), t('win.settings.playNote'))}
            ${toggle('showLegalMoves', 'eye', t('settings.legalMoves'), t('settings.legalHint'))}
            ${toggle('animations', 'sparkle', t('settings.animations'), t('settings.animHint'))}
            <div class="setting setting-packs setting-lang" role="group" aria-labelledby="lang-label">${icon('globe')}<span class="setting-text"><span class="setting-label" id="lang-label">${esc(t('settings.language'))}</span><span class="setting-hint">${esc(t('settings.languageHint'))}</span></span>
              <div class="pack-options w-well" role="radiogroup" aria-labelledby="lang-label">${(['en', 'tr'] as const).map(
                (l) => `<button class="plate pack-opt lang-opt ${s.language === l ? 'selected gold' : ''}" role="radio" aria-checked="${s.language === l}" data-lang="${l}" lang="${l}">
                  <span class="pack-name">${esc(LANGUAGE_NAMES[l])}</span></button>`,
              ).join('')}</div>
            </div>
          </section>
        </div>
        ${footBar(`<b>${esc(t('win.settings.status'))}</b><span>${esc(t('win.settings.statusNote'))}</span>`, plate(t('common.back'), { act: 'back', icon: 'back', gold: true }))}
      </div>
      <p class="w-tagline">${esc(t('pw.tagline'))}</p>`;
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
      if (key === 'showLegalMoves' || key === 'animations' || key === 'voiceLines') settings.update({ [key]: input.checked });
      if (key === 'sfxVolume') audio.play('move');
    });
    el.addEventListener('click', (e) => {
      const lb = (e.target as HTMLElement).closest<HTMLElement>('[data-lang]');
      if (lb) {
        const lang = lb.dataset.lang as Lang;
        if (lang === getLanguage()) return;
        settings.update({ language: lang });
        applyLanguage(lang);
        this.show('settings');
        this.app.querySelector<HTMLElement>(`[data-lang="${lang}"]`)?.focus({ preventScroll: true });
        return;
      }
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-pack]');
      if (!b) return;
      const pack = b.dataset.pack as SoundPackId;
      settings.update({ soundPack: pack });
      el.querySelectorAll<HTMLElement>('.pack-opt').forEach((o) => {
        o.classList.toggle('selected', o === b);
        o.classList.toggle('gold', o === b);
        o.setAttribute('aria-checked', String(o === b));
      });
      audio.preview(pack);
    });
    el.querySelectorAll('[data-act="back"],[data-act="close"]').forEach((b) =>
      b.addEventListener('click', () => this.show(this.previousScreen === 'game' && this.game.gameResult === null ? 'game' : 'menu')),
    );
    return el;
  }

  // ───────────────────────── game screen ─────────────────────────

  private async startGame(): Promise<void> {
    let cfg: GameConfig = { playerCiv: this.setup.playerCiv, aiCiv: this.setup.aiCiv, playerColor: this.setup.playerColor, difficulty: this.setup.difficulty };
    if (this.matchMode === 'training') {
      if (this.trainingText.trim()) {
        const pos = parsePosition(this.trainingText);
        if (!pos.ok) {
          this.trainingError = pos.error;
          return this.rerenderKeepingFocus('[data-role="position"]');
        }
        cfg = { ...cfg, startFen: pos.fen, startMoves: pos.moves };
      }
      this.trainingError = '';
    } else this.matchMode = 'local';
    this.game = this.local;
    // both active sets are fetched once, before the first board render
    preloadPieceSets([this.setup.playerCiv, this.setup.aiCiv]);
    this.board.setOrientation(this.setup.playerColor);
    this.show('game');
    await this.local.start(cfg);
  }

  private gameScreen(): HTMLElement {
    const el = h('section');
    this.reviewPly = null;
    this.hintCaption = null;
    const cfg = this.setup;
    const aiColor: Color = cfg.playerColor === 'w' ? 'b' : 'w';
    const pp = profiles.get();
    const onlineMode = this.matchMode === 'online';
    const art = (path: string) => (import.meta.env?.BASE_URL ?? './') + 'assets/' + path;
    // Each side hangs its civilization's own long banner (symbol, portrait in a laurel ring, name, side,
    // rank, seal laid over the plain cloth); the civilization's small banner hangs on its own rod outside it.
    const banner = (who: 'ai' | 'player') => {
      const civId = who === 'ai' ? cfg.aiCiv : cfg.playerCiv;
      const civ = civilizations.get(civId);
      const color = who === 'ai' ? aiColor : cfg.playerColor;
      const name = who === 'ai' ? (onlineMode ? this.onlineMatch?.opponent?.name || t('online.opponent') : t(`ai.${cfg.aiCiv}.${cfg.difficulty}`)) : cleanUsername(pp.username) || t('game.you');
      const meta = [t(civ.nameKey), t(color === 'w' ? 'setup.white' : 'setup.black')];
      const titleId = who === 'ai' ? (onlineMode ? 'regent' : AI_RANK[cfg.difficulty]) : civRank(pp, cfg.playerCiv).titleId;
      const title = findById(TITLES, titleId) ?? TITLES[0];
      const symbol = art(`civilizations/${civId}/symbol.webp`);
      const laurel = art('ui/match/laurel-ring.webp');
      // long names step the type down so the column keeps its shape (and an ellipsis catches the rest)
      const len = name.length > 15 ? 'l' : name.length > 11 ? 'm' : 's';
      return `<div class="player-strip mb-side strip-${who}" data-who="${who}" data-civ="${civId}" data-len="${len}" style="${civStyle(civ.id)};--banner-art:url('${new URL(art(`civilizations/${civId}/banner-plain.webp`), document.baseURI).href}')">
          <img class="mb-flag" src="${art(`civilizations/${civId}/banner-cloth.webp`)}" alt="" draggable="false">
          <div class="mb-cloth">
            <span class="mb-banner" aria-hidden="true"></span>
            <div class="mb-content">
              <img class="mb-symbol" src="${symbol}" alt="" draggable="false">
              <span class="mb-portrait-wrap"><span class="strip-avatar mb-portrait" data-role="avatar-${who}"></span><img class="mb-laurel" src="${laurel}" alt="" draggable="false">
                <span class="turn-flag" data-role="turn-${who}">${icon('play')}<span>${esc(t('game.toMoveShort'))}</span></span></span>
              <span class="strip-text">
                <span class="strip-name uname" title="${esc(name)}">${esc(name)}</span>
                <span class="strip-meta"><span class="side-chip side-chip-${color === 'w' ? 'white' : 'black'}" aria-hidden="true"></span>${meta.map(esc).join(' · ')}${who === 'ai' && !onlineMode ? `<span class="sr-only"> · ${esc(t('game.aiLevel', { level: t(`difficulty.${cfg.difficulty}`) }))}</span>` : ''}</span>
              </span>
              <span class="mb-rank">${rankInsignia(title.id, 96, 'mb-insignia')}<span class="mb-rank-name">${esc(title.name)}</span></span>
            </div>
            <span class="mb-seal" aria-hidden="true"><img class="mb-seal-wreath" src="${laurel}" alt="" draggable="false"><img class="mb-seal-symbol" src="${symbol}" alt="" draggable="false"></span>
          </div>
        </div>`;
    };
    // the hall around the match follows the host's civilization (cloaks, dock, metal); the host is the profile's
    // player (the human side of the match), whichever colour they play. Each banner keeps its own civilization's palette.
    const cloak = MATCH_CLOAK[cfg.playerCiv];
    const abs = (p: string) => `url('${new URL(art(p), document.baseURI).href}')`;
    el.dataset.mtheme = cfg.playerCiv;
    el.dataset.mode = this.matchMode;
    el.style.setProperty('--tool-grain', `url('${new URL(art('ui/match/tool-grain.webp'), document.baseURI).href}')`);
    el.innerHTML = `
      <header class="match-bar">
        <div class="match-brand"><i class="mb-line" aria-hidden="true"></i>${icon('crown')}<span lang="en">Chess Civilizations</span><i class="mb-line" aria-hidden="true"></i></div>
        <div class="match-actions">
          ${iconBtn('settings', t('menu.settings'), 'settings')}
          <div class="match-menu-wrap">
            <button class="icon-btn" data-act="match-menu" aria-haspopup="menu" aria-expanded="false" aria-controls="match-menu" aria-label="${esc(t('game.matchMenu'))}" title="${esc(t('game.matchMenu'))}"><span class="btn-face">${icon('menu')}</span></button>
            <div class="match-menu" id="match-menu" role="menu" hidden>
              ${onlineMode ? '' : `<button role="menuitem" data-act="restart">${icon('restart')}<span>${esc(t('game.restart'))}</span></button>`}
              <button role="menuitem" data-act="pgn">${icon('history')}<span>${esc(t('game.copyPgn'))}</span></button>
              <button role="menuitem" data-act="menu">${icon('home')}<span>${esc(t('game.menu'))}</span></button>
            </div>
          </div>
        </div>
      </header>
      <div class="match-backdrop" aria-hidden="true" data-cloak="${cloak}" style="--bd-base:${abs('ui/match/backdrop-base.webp')};--cloak-l:${abs(`ui/match/cloak-left-${cloak}.webp`)};--cloak-r:${abs(`ui/match/cloak-right-${cloak}.webp`)}">
        <i class="mbd-cloak mbd-cloak-l"></i><i class="mbd-cloak mbd-cloak-r"></i><i class="mbd-haze"></i>
      </div>
      <div class="match-layout match-col">
        ${banner('ai')}
        <div class="board-slot"><p class="board-caption" data-role="caption" role="status" aria-live="polite" hidden><span class="bc-ic"></span><span class="bc-text"></span></p></div>
        ${banner('player')}
      </div>
      <aside class="match-panel" aria-label="${esc(t('game.matchPanel'))}">
        ${
          onlineMode
            ? `<section class="mp-section mp-clocks" aria-label="${esc(t('online.clocks'))}">
            <div class="mp-clock" data-role="clock-ai"><span class="side-chip side-chip-${aiColor === 'w' ? 'white' : 'black'}" aria-hidden="true"></span><span class="mc-name uname"></span><span class="mc-net" data-role="opp-net"></span><time class="mc-time" role="timer" aria-live="off"></time></div>
            <div class="mp-clock" data-role="clock-player"><span class="side-chip side-chip-${cfg.playerColor === 'w' ? 'white' : 'black'}" aria-hidden="true"></span><span class="mc-name uname"></span><time class="mc-time" role="timer" aria-live="off"></time></div>
            <p class="net-banner" data-role="net" role="status" aria-live="polite" hidden></p>
          </section>`
            : ''
        }
        <section class="mp-section mp-moves">
          <h3 class="mp-title"><button class="mp-toggle" data-act="toggle-moves" aria-expanded="true" aria-controls="move-list">${esc(t('game.history'))}<span class="mp-sum" data-role="moves-sum"></span><span class="mp-chev" aria-hidden="true">${icon('next')}</span></button>
            <span class="mp-status" data-role="status-box"><span class="mp-status-title" role="status" aria-live="polite" data-role="status"></span><span class="mp-status-sub" data-role="status-sub"></span></span></h3>
          <span class="claim-slot" data-role="claim"></span>
          <ol class="move-list" id="move-list" data-role="moves" aria-label="${esc(t('game.history'))}"></ol>
        </section>
        <section class="mp-section mp-captured">
          <h3 class="mp-title">${esc(t('game.captured'))}<span class="engine-note" data-role="note"></span></h3>
          <div data-role="captured"></div>
        </section>
        <div class="mp-footer">
          <div class="mp-tools">
            ${
              onlineMode
                ? toolButton(t('online.resign'), { act: 'resign', icon: 'flag', attrs: 'data-role="resign"' }) +
                  toolButton(t('online.offerDraw'), { act: 'offer-draw', icon: 'half', attrs: 'data-role="offer-draw"' })
                : toolButton(t('game.takeBack'), { act: 'takeback', icon: 'undo', attrs: 'data-role="takeback"' }) +
                  toolButton(t('game.redo'), { act: 'redo', icon: 'redo', attrs: 'data-role="redo"' }) +
                  toolButton(t('game.hint'), { act: 'hint', icon: 'bulb', attrs: 'data-role="hint"' })
            }
            ${toolButton(t('review.prev'), { act: 'review-prev', icon: 'prev', attrs: `data-role="review-prev" data-review-tool hidden aria-label="${esc(t('review.prevFull'))}" title="${esc(t('review.prevFull'))}"` })}
            ${toolButton(t('review.next'), { act: 'review-next', icon: 'next', attrs: `data-role="review-next" data-review-tool hidden aria-label="${esc(t('review.nextFull'))}" title="${esc(t('review.nextFull'))}"` })}
            ${toolButton(t('review.back'), { act: 'review-live', icon: 'live', attrs: `data-role="review-live" data-review-tool hidden aria-label="${esc(t('review.backFull'))}" title="${esc(t('review.backFull'))}"` })}
            ${toolButton(t('game.flip'), { act: 'flip', icon: 'flip', attrs: 'aria-pressed="false" data-role="flip"' })}
          </div>
        </div>
      </aside>`;
    el.querySelector('.board-slot')!.append(this.board.root);
    if (matchMedia('(max-width: 900px)').matches) {
      el.querySelector('.mp-moves')!.classList.add('collapsed');
      el.querySelector('[data-act="toggle-moves"]')!.setAttribute('aria-expanded', 'false');
    }
    // Strips: the player's avatar, or the king of that side's set as a bust.
    const avatarImg = (civ: CivilizationId, alt: string, color: Color) => `<img class="strip-bust strip-bust-${color}" style="${civStyle(civ)}" src="${pieceBust(civ, 'k', color)}" alt="${esc(alt)}">`;
    el.querySelector('[data-role="avatar-ai"]')!.innerHTML = avatarImg(cfg.aiCiv, t(civilizations.get(cfg.aiCiv).nameKey), aiColor);
    const playerAvatar = pp.civ === cfg.playerCiv && pp.avatarId && findById(AVATARS, pp.avatarId) ? assets.avatar(pp.avatarId) : null;
    el.querySelector('[data-role="avatar-player"]')!.innerHTML = playerAvatar ? `<img src="${playerAvatar}" alt="">` : avatarImg(cfg.playerCiv, '', cfg.playerColor);
    const q = (r: string) => el.querySelector<HTMLElement>(`[data-role="${r}"]`)!;
    this.gameEls = {
      col: el.querySelector('.match-col')!,
      status: q('status'),
      statusSub: q('status-sub'),
      statusBox: q('status-box'),
      moves: q('moves'),
      captured: q('captured'),
      claim: q('claim'),
      note: q('note'),
      flip: q('flip'),
      takeback: el.querySelector<HTMLElement>('[data-role="takeback"]')!,
      redo: el.querySelector<HTMLElement>('[data-role="redo"]')!,
      tools: el.querySelector<HTMLElement>('.mp-tools')!,
      caption: q('caption'),
      hint: el.querySelector<HTMLElement>('[data-role="hint"]')!,
      resign: el.querySelector<HTMLElement>('[data-role="resign"]')!,
      offerDraw: el.querySelector<HTMLElement>('[data-role="offer-draw"]')!,
      net: el.querySelector<HTMLElement>('[data-role="net"]')!,
      clockAi: el.querySelector<HTMLElement>('[data-role="clock-ai"]')!,
      clockPlayer: el.querySelector<HTMLElement>('[data-role="clock-player"]')!,
      ai: el.querySelector('.strip-ai')!,
      player: el.querySelector('.strip-player')!,
    };
    const menuBtn = el.querySelector<HTMLButtonElement>('[data-act="match-menu"]')!;
    const menu = el.querySelector<HTMLElement>('.match-menu')!;
    const setMenu = (open: boolean) => {
      menu.hidden = !open;
      menuBtn.setAttribute('aria-expanded', String(open));
      if (open) menu.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    };
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && menu.hidden && this.reviewPly !== null && !this.modal) {
        e.stopPropagation();
        this.returnToLive();
        return;
      }
      if (e.key === 'Escape' && !menu.hidden) {
        e.stopPropagation();
        setMenu(false);
        menuBtn.focus();
      }
    });
    const closeOutside = (e: Event) => {
      if (!menu.hidden && !(e.target as HTMLElement).closest('.match-menu-wrap')) setMenu(false);
    };
    document.addEventListener('click', closeOutside);
    // online clocks count down between server updates
    const clockTimer = onlineMode ? window.setInterval(() => this.renderClocks(), 200) : 0;
    this.screenCleanup = () => {
      document.removeEventListener('click', closeOutside);
      clearInterval(clockTimer);
    };
    el.addEventListener('click', (e) => {
      const target = e.target as HTMLElement;
      const act = target.closest<HTMLElement>('[data-act]')?.dataset.act;
      if (act === 'match-menu') return setMenu(menuBtn.getAttribute('aria-expanded') !== 'true');
      if (act === 'restart' || act === 'menu' || act === 'pgn') setMenu(false);
      if (act === 'pgn') void this.copyPgn();
      if (act === 'takeback') this.game.takeBack();
      if (act === 'redo') this.game.redo();
      if (act === 'review-prev' && this.reviewPly !== null) this.reviewAt(this.reviewPly - 1);
      if (act === 'review-next' && this.reviewPly !== null) this.reviewAt(this.reviewPly + 1);
      if (act === 'review-live') this.returnToLive();
      const plyBtn = target.closest<HTMLElement>('[data-ply]');
      if (plyBtn) this.reviewAt(Number(plyBtn.dataset.ply));
      if (act === 'resign')
        void this.confirm(t('online.confirmResign')).then((yes) => {
          if (yes) void this.onlineMatch?.resign();
        });
      if (act === 'offer-draw') void this.onlineMatch?.offerDraw().then((a) => a?.ok && this.toast(t('online.drawOffered')));
      if (act === 'accept-draw') void this.onlineMatch?.acceptDraw();
      if (act === 'decline-draw') void this.onlineMatch?.declineDraw();
      if (act === 'hint') void this.showHint();
      if (act === 'settings') this.show('settings');
      if (act === 'flip') this.flipBoard();
      if (act === 'toggle-moves') {
        const sec = el.querySelector<HTMLElement>('.mp-moves')!;
        const open = sec.classList.toggle('collapsed') === false;
        el.querySelector('[data-act="toggle-moves"]')!.setAttribute('aria-expanded', String(open));
      }
      if (act === 'restart') void this.confirmIfPlaying('game.confirmRestart', () => void this.game.restart());
      if (act === 'menu')
        void this.confirmIfPlaying(onlineMode ? 'online.confirmMenu' : 'game.confirmMenu', () => {
          this.game.abandon();
          this.show('menu');
        });
      const claim = target.closest<HTMLElement>('[data-claim]')?.dataset.claim;
      if (claim) this.game.playerClaimDraw(claim as 'threefold_repetition' | 'fifty_moves');
    });
    if (this.game.engine.history().length || this.game.isAiThinking || onlineMode) {
      // Returning from settings mid-game: rebuild the state.
      queueMicrotask(() => {
        this.board.pieces.render(this.game.engine.pieces());
        this.rebuildHistory();
        this.refreshGameInfo();
      });
    }
    queueMicrotask(() => this.applyFlipState());
    return el;
  }

  /** Board orientation as the player chose it; reset to their side for every new game. */
  private flipped = false;

  private flipBoard(): void {
    this.flipped = !this.flipped;
    this.applyFlipState();
    this.board.clearSelection();
  }

  private applyFlipState(): void {
    const bottom: Color = this.flipped ? (this.setup.playerColor === 'w' ? 'b' : 'w') : this.setup.playerColor;
    if (this.board.getOrientation() !== bottom) {
      this.board.setOrientation(bottom);
      const last = this.game.engine.history().at(-1) ?? null;
      const eng = this.game.engine;
      this.board.markState(last, eng.isCheck() ? eng.kingSquare(eng.turn()) : null);
    }
    // each side's emblem in the frame corners nearest to it
    const emblem = (c: Color) => {
      const url = assets.civImage(this.civFor(c), 'emblem');
      return url ? `url("${new URL(url, document.baseURI).href}")` : 'none';
    };
    this.board.root.style.setProperty('--emblem-bottom', emblem(bottom));
    this.board.root.style.setProperty('--emblem-top', emblem(bottom === 'w' ? 'b' : 'w'));
    // The strip of whoever sits at the bottom of the board moves below it.
    this.gameEls.col?.classList.toggle('flipped', this.flipped);
    this.gameEls.flip?.setAttribute('aria-pressed', String(this.flipped));
  }

  private async confirmIfPlaying(key: string, action: () => void): Promise<void> {
    const inProgress = this.game.gameResult === null && this.game.engine.history().length > 0;
    if (!inProgress || (await this.confirm(t(key)))) action();
  }

  private onReset(): void {
    this.closeModal();
    this.reviewPly = null;
    this.clearCaption();
    this.flipped = false;
    this.board.setOrientation(this.setup.playerColor);
    this.applyFlipState();
    this.board.clearSelection();
    this.board.pieces.render(this.game.engine.pieces());
    this.board.markState(null, null);
    this.rebuildHistory();
    this.refreshGameInfo();
  }

  /** "Check!" in the checking army's language, said and shown over the board. */
  private callCheck(civ: CivilizationId): void {
    if (this.screen !== 'game' || !settings.get().voiceLines) return;
    const ev = voice.check(civ);
    if (!ev) return;
    const slot = this.board.root.parentElement;
    if (!slot) return;
    slot.querySelector('.voice-callout')?.remove();
    const gloss = ev.line.reading ?? (ev.line.text === t('game.check') ? '' : t('game.check'));
    const el = h(
      'div',
      'voice-callout',
      `<span class="vc-text" lang="${CIV_VOICES[civ].langs[0].split('-')[0]}" dir="auto">${esc(ev.line.text)}</span>${gloss ? `<span class="vc-en">${esc(gloss)}</span>` : ''}`,
    );
    el.setAttribute('role', 'status');
    el.style.cssText = civStyle(civ);
    slot.append(el);
    setTimeout(() => el.remove(), 2200);
  }

  /** After a take-back: redraw everything from the engine, keep the board orientation. */
  private onSync(): void {
    audio.play('moveOpponent');
    this.reviewPly = null;
    this.clearCaption();
    this.board.clearSelection();
    this.board.pieces.render(this.game.engine.pieces());
    this.rebuildHistory();
    this.refreshGameInfo();
  }

  private hintBusy = false;
  private async showHint(): Promise<void> {
    if (this.hintBusy || !this.game.isPlayerTurn()) return;
    this.hintBusy = true;
    this.gameEls.hint?.setAttribute('aria-busy', 'true');
    this.gameEls.statusSub.textContent = t('game.hintThinking');
    try {
      const fen = this.game.engine.fen();
      const h = await this.game.hint();
      if (h && this.game.isPlayerTurn() && this.reviewPly === null && this.game.engine.fen() === fen) {
        this.board.showHint(h.from, h.to);
        const move = `${h.from}–${h.to}`;
        this.gameEls.statusSub.textContent = t('game.hintShown', { move });
        // what the move achieves, read from the live position (on a copy: the game does not move)
        const why = explainHint(this.game.engine, h.from, h.to);
        this.hintCaption = { move, text: why ? hintText(why) : '' };
        this.showHintCaption();
      } else {
        this.refreshGameInfo();
        this.toast(t('game.noHint'));
      }
    } finally {
      this.hintBusy = false;
      this.gameEls.hint?.removeAttribute('aria-busy');
    }
  }

  /** The game so far as PGN, with the players' names, the result and (online) the time control. */
  private pgnText(): string {
    const cfg = this.setup;
    const me = cleanUsername(profiles.get().username) || t('game.you');
    const om = this.matchMode === 'online' ? this.onlineMatch : null;
    const other = om ? om.opponent?.name ?? t('online.opponent') : t(`ai.${cfg.aiCiv}.${cfg.difficulty}`);
    const d = new Date();
    const r = this.game.gameResult;
    const headers: Record<string, string> = {
      Event: om ? t(om.view.kind === 'queue' ? 'mode.online' : 'mode.friend') : this.matchMode === 'training' ? t('mode.training') : 'Chess Civilizations',
      Site: 'Chess Civilizations',
      Date: `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`,
      White: this.game.playerColor === 'w' ? me : other,
      Black: this.game.playerColor === 'w' ? other : me,
      Result: !r ? '*' : r.winner === 'w' ? '1-0' : r.winner === 'b' ? '0-1' : '1/2-1/2',
    };
    if (om) {
      headers.TimeControl = `${om.view.tc.initialMs / 1000}+${om.view.tc.incrementMs / 1000}`;
      if (r) headers.Termination = r.reason === 'timeout' || r.reason === 'timeout_insufficient' ? 'time forfeit' : 'normal';
    }
    return this.game.engine.pgn(headers);
  }

  private downloadPgn(): void {
    const blob = new Blob([this.pgnText() + '\n'], { type: 'application/x-chess-pgn' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    const d = new Date();
    a.download = `chess-civilizations-${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}.pgn`;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  private async copyPgn(): Promise<void> {
    const pgn = this.pgnText();
    try {
      await navigator.clipboard.writeText(pgn);
      this.toast(t('game.pgnCopied'));
    } catch {
      this.toast(t('game.pgnFailed'));
    }
  }

  // ───────── history review ─────────
  /** Moves shown while reviewing (the position after that many moves), or null for the live game. */
  private reviewPly: number | null = null;

  /** Shows the position after `ply` moves; the latest move is the live game. The record is not changed. */
  private reviewAt(ply: number): void {
    const eng = this.game.engine;
    if (ply < 0) return;
    if (ply >= eng.history().length) return this.returnToLive();
    this.reviewPly = ply;
    this.clearCaption();
    const pos = eng.positionAt(ply);
    this.board.clearSelection();
    this.board.pieces.render(pos.pieces());
    this.board.markState(eng.history()[ply - 1] ?? null, pos.isCheck() ? pos.kingSquare(pos.turn()) : null);
    this.rebuildHistory();
    this.refreshGameInfo();
  }

  /** Back to the live position: the board and the list follow the game again. */
  private returnToLive(): void {
    if (this.reviewPly === null) return;
    this.reviewPly = null;
    this.board.pieces.render(this.game.engine.pieces());
    this.rebuildHistory();
    this.refreshGameInfo();
  }

  // ───────── caption over the board's top frame: the hint's reason, or why a move was refused ─────────
  private hintCaption: { move: string; text: string } | null = null;
  private captionTimer = 0;

  private setCaption(kind: 'hint' | 'refused', html: string): void {
    const el = this.gameEls.caption;
    if (!el) return;
    el.dataset.kind = kind;
    el.querySelector('.bc-ic')!.innerHTML = icon(kind === 'hint' ? 'bulb' : 'lock');
    el.querySelector('.bc-text')!.innerHTML = html;
    el.hidden = false;
  }

  private showHintCaption(): void {
    clearTimeout(this.captionTimer);
    const c = this.hintCaption;
    if (!c) {
      if (this.gameEls.caption) this.gameEls.caption.hidden = true;
      return;
    }
    this.setCaption('hint', `<b>${esc(c.move)}</b>${c.text ? `<span class="bc-sep" aria-hidden="true">·</span>${esc(c.text)}` : ''}`);
  }

  /** The position changed: the old hint and its reason no longer apply. */
  private clearCaption(): void {
    clearTimeout(this.captionTimer);
    this.hintCaption = null;
    this.board.clearHint();
    if (this.gameEls.caption) this.gameEls.caption.hidden = true;
  }

  /** A refused move: the board is not touched; the caption says why for a few seconds. */
  private onRefused(from: Square, to: Square): void {
    audio.play('illegal');
    if (!this.game.isPlayerTurn() || this.reviewPly !== null) return;
    const why = explainIllegal(this.game.engine, from, to);
    if (!why) return;
    this.setCaption('refused', esc(illegalText(why)));
    clearTimeout(this.captionTimer);
    this.captionTimer = window.setTimeout(() => this.showHintCaption(), 3200);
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

  private onMove(move: MoveResult, by: 'player' | 'ai' = 'player'): void {
    this.board.clearSelection();
    this.clearCaption();
    // while reviewing, the record grows but the board keeps the reviewed position
    if (this.reviewPly === null) this.board.pieces.applyMove(move);
    // one sound per move, like online chess: the most specific event wins
    audio.play(
      move.isCheck ? 'check' : move.promotion ? 'promote' : move.rookMove ? 'castle' : move.captured ? 'capture' : by === 'ai' ? 'moveOpponent' : 'move',
    );
    // the checking army calls it in its own language (the opponent's army too, when it checks the player)
    if (move.isCheck) {
      const civ = by === 'player' ? this.setup.playerCiv : this.setup.aiCiv;
      setTimeout(() => this.callCheck(civ), 140);
    }
    this.rebuildHistory();
    this.refreshGameInfo();
  }

  private refreshGameInfo(): void {
    if (this.screen !== 'game' || !this.gameEls.status) return;
    const eng = this.game.engine;
    const history = eng.history();
    const last = history[history.length - 1] ?? null;
    const check = eng.isCheck() ? eng.kingSquare(eng.turn()) : null;
    const reviewing = this.reviewPly !== null;
    if (!reviewing) this.board.markState(last, check);

    const over = this.game.gameResult;
    const playerTurn = this.game.isPlayerTurn() && !reviewing;
    const aiThinking = !over && this.game.isAiThinking;
    this.board.setInteractive(playerTurn);
    this.board.setMovable(playerTurn ? [...eng.pieces()].filter(([sq, p]) => p.color === this.setup.playerColor && eng.legalMovesFrom(sq).length).map(([sq]) => sq) : []);
    for (const [who, active] of [['ai', aiThinking], ['player', !over && playerTurn]] as [string, boolean][]) {
      this.gameEls[who].classList.toggle('active', active);
      this.gameEls[who].setAttribute('aria-current', active ? 'true' : 'false');
    }

    // Status: one title + one secondary line, straight from the game state.
    const sideName = (c: Color) => t(c === 'w' ? 'setup.white' : 'setup.black');
    let title: string;
    let sub: string;
    let tone: 'turn' | 'thinking' | 'check' | 'over' = 'turn';
    const onlineMode = this.matchMode === 'online';
    if (over) {
      const who = over.claimedBy ? t(over.claimedBy === 'player' ? 'who.player' : onlineMode ? 'who.opponent' : 'who.ai') : '';
      title = over.reason === 'checkmate' ? t('reason.checkmate') : over.winner === null ? t('result.draw') : t(`reason.${over.reason}`, { who });
      sub = over.reason === 'checkmate' ? `${t(`result.${over.outcome}`)} · ${t('game.winner', { side: sideName(over.winner!) })}` : t(`reason.${over.reason}`, { who });
      tone = 'over';
    } else {
      const toMove = t('game.toMove', { side: sideName(eng.turn()) });
      const moveNo = t('game.move', { n: Math.floor(history.length / 2) + 1 });
      if (check) {
        title = t('game.check');
        sub = `${playerTurn ? t('game.youInCheck') : t('game.aiInCheck')} · ${toMove}`;
        tone = 'check';
      } else {
        const theirs = onlineMode && eng.turn() !== this.game.playerColor;
        title = aiThinking ? t('game.opponentThinking') : theirs ? t('online.theirTurn') : t('game.yourTurn');
        sub = `${toMove} · ${moveNo}`;
        tone = aiThinking || theirs ? 'thinking' : 'turn';
      }
    }
    if (reviewing) {
      const ply = this.reviewPly!;
      const m = history[ply - 1];
      title = t('review.title');
      sub = m ? t('review.after', { move: `${Math.ceil(ply / 2)}.${m.color === 'b' ? '..' : ''} ${m.san}` }) : t('review.start');
    }
    this.gameEls.status.textContent = title;
    this.gameEls.statusSub.textContent = sub;
    this.gameEls.statusBox.dataset.tone = reviewing ? 'review' : tone;
    // review tools take the place of the live ones (flip stays)
    this.gameEls.tools?.toggleAttribute('data-review', reviewing);
    this.gameEls.tools?.querySelectorAll<HTMLButtonElement>('.tool-btn').forEach((b) => {
      const reviewTool = b.hasAttribute('data-review-tool');
      if (b.dataset.act !== 'flip') b.hidden = reviewTool !== reviewing;
    });
    if (reviewing) (this.gameEls.tools?.querySelector('[data-act="review-prev"]') as HTMLButtonElement | null)?.toggleAttribute('disabled', this.reviewPly === 0);

    const claims = this.game.playerDrawClaims();
    let claimHtml = claims
      .map((c) => btn(t(c === 'threefold_repetition' ? 'game.claimThreefold' : 'game.claimFifty'), { icon: 'scale', size: 'sm', attrs: `data-claim="${c}"` }))
      .join('');
    const om = onlineMode ? this.onlineMatch : null;
    if (om && !over && om.view.drawOffer && om.view.drawOffer !== om.playerColor)
      claimHtml += `<span class="draw-offer" role="alert"><span>${esc(t('online.drawOfferIn'))}</span>${btn(t('online.accept'), { icon: 'check', size: 'sm', attrs: 'data-act="accept-draw"' })}${btn(t('online.decline'), { icon: 'close', size: 'sm', attrs: 'data-act="decline-draw"' })}</span>`;
    if (this.gameEls.claim.innerHTML !== claimHtml) this.gameEls.claim.innerHTML = claimHtml;

    this.gameEls.note.textContent = this.game.aiUsesFallback ? t('game.engineFallback') : '';
    if (this.gameEls.takeback) (this.gameEls.takeback as HTMLButtonElement).disabled = reviewing || !this.game.canTakeBack();
    if (this.gameEls.redo) (this.gameEls.redo as HTMLButtonElement).disabled = reviewing || !this.game.canRedo();
    if (this.gameEls.hint) (this.gameEls.hint as HTMLButtonElement).disabled = !playerTurn;
    if (om) {
      const live = om.view.status === 'active' && !over;
      (this.gameEls.resign as HTMLButtonElement).disabled = !live;
      const mine = om.view.drawOffer === om.playerColor;
      const btnDraw = this.gameEls.offerDraw as HTMLButtonElement;
      btnDraw.disabled = !live || mine;
      btnDraw.setAttribute('aria-pressed', String(mine));
      btnDraw.querySelector('.tool-label')!.textContent = t(mine ? 'online.drawPending' : om.view.drawOffer ? 'online.acceptDraw' : 'online.offerDraw');
      this.refreshOnline();
    }
    this.gameEls.ai.classList.toggle('thinking', aiThinking);
    this.renderCaptured();
  }

  /** Online extras: names on the clocks, connection / opponent banner. */
  private refreshOnline(): void {
    const om = this.onlineMatch;
    if (this.screen !== 'game' || this.matchMode !== 'online' || !om || !this.gameEls.net) return;
    const opp = om.opponent;
    this.gameEls.clockAi.querySelector('.mc-name')!.textContent = opp?.name ?? t('online.opponent');
    this.gameEls.clockPlayer.querySelector('.mc-name')!.textContent = cleanUsername(profiles.get().username) || t('game.you');
    const live = om.view.status === 'active' && !om.gameResult;
    let msg = '';
    let tone = 'warn';
    if (om.net === 'reconnecting' || om.net === 'connecting') msg = t('net.reconnecting');
    else if (om.net === 'unavailable' || om.net === 'idle') msg = t('net.offline');
    else if (live && !om.opponentOnline) msg = t('online.opponentAway');
    else tone = 'ok';
    this.gameEls.net.hidden = !msg;
    this.gameEls.net.textContent = msg;
    this.gameEls.net.dataset.tone = tone;
    const dot = this.gameEls.clockAi.querySelector<HTMLElement>('.mc-net')!;
    dot.dataset.online = String(om.opponentOnline);
    dot.title = t(om.opponentOnline ? 'online.opponentOnline' : 'online.opponentOffline');
    this.renderClocks();
  }

  private renderClocks(): void {
    const om = this.onlineMatch;
    if (this.screen !== 'game' || this.matchMode !== 'online' || !om || !this.gameEls.clockAi) return;
    const me = om.playerColor;
    const them: Color = me === 'w' ? 'b' : 'w';
    for (const [el, c] of [[this.gameEls.clockAi, them], [this.gameEls.clockPlayer, me]] as [HTMLElement, Color][]) {
      const ms = om.clockMs(c);
      const txt = fmtClock(ms);
      const time = el.querySelector('time')!;
      if (time.textContent !== txt) time.textContent = txt;
      el.classList.toggle('running', om.view.clocks.running === c && !om.gameResult);
      el.classList.toggle('low', ms < 20_000);
    }
  }

  /** Captured pieces per side, as small classic piece icons, plus material balance. */
  private renderCaptured(): void {
    const box = this.gameEls.captured;
    if (!box) return;
    const takenBy: Record<Color, PieceType[]> = { w: [], b: [] };
    for (const m of this.game.engine.history()) if (m.captured) takenBy[m.color].push(m.captured);
    if (!takenBy.w.length && !takenBy.b.length) {
      box.innerHTML = `<p class="mp-empty">${esc(t('game.noCaptures'))}</p>`;
      return;
    }
    const material = (c: Color) => takenBy[c].reduce((sum, p) => sum + PIECE_VALUE[p], 0);
    const row = (capturer: Color) => {
      const victim: Color = capturer === 'w' ? 'b' : 'w';
      const victimCiv = this.civFor(victim);
      const icons = [...takenBy[capturer]]
        .sort((a, b) => CAPTURE_ORDER.indexOf(a) - CAPTURE_ORDER.indexOf(b))
        .map((p) => `<img src="${pieceAsset(victimCiv, p, victim, true)}" alt="${esc(t(`piece.${p}`))}" title="${esc(t(`piece.${p}`))}">`)
        .join('');
      const diff = material(capturer) - material(victim);
      return `<div class="cap-row" data-side="${capturer}">
          <span class="cap-label"><span class="side-chip side-chip-${capturer === 'w' ? 'white' : 'black'}" aria-hidden="true"></span>${esc(t(capturer === 'w' ? 'setup.white' : 'setup.black'))}</span>
          <span class="cap-icons">${icons || `<span class="mp-empty">—</span>`}</span>
          ${diff > 0 ? `<span class="cap-diff">+${diff}</span>` : ''}
        </div>`;
    };
    // material still on the board: a balance bar (white share on the left)
    const onBoard: Record<Color, number> = { w: 0, b: 0 };
    for (const p of this.game.engine.pieces().values()) onBoard[p.color] += PIECE_VALUE[p.type];
    const share = Math.round((onBoard.w / Math.max(1, onBoard.w + onBoard.b)) * 100);
    box.innerHTML = row('w') + row('b') + `<div class="mat-bar" role="img" aria-label="${esc(t('game.material', { w: onBoard.w, b: onBoard.b }))}"><span style="width:${share}%"></span></div>`;
  }

  /** "# / White / Black" rows in standard algebraic notation; the latest move is highlighted. */
  private rebuildHistory(): void {
    const list = this.gameEls.moves;
    if (!list) return;
    const moves = this.game.engine.history();
    const sum = this.gameEls.col?.closest('section')?.querySelector<HTMLElement>('[data-role="moves-sum"]');
    if (sum) sum.textContent = moves.length ? ` · ${Math.ceil(moves.length / 2)} · ${moves[moves.length - 1].san}` : '';
    if (!moves.length) {
      list.innerHTML = `<li class="move-empty">${icon('pawn')}<span>${esc(t('game.firstMove'))}</span></li>`;
      return;
    }
    const rows: { n: number; w?: string; b?: string; wi?: number; bi?: number }[] = [];
    moves.forEach((m, i) => {
      if (m.color === 'w' || !rows.length) rows.push({ n: rows.length + 1 });
      const r = rows[rows.length - 1];
      if (m.color === 'w') { r.w = m.san; r.wi = i; } else { r.b = m.san; r.bi = i; }
    });
    // the move on the board: the latest one, or the reviewed one
    const shownIdx = this.reviewPly === null ? moves.length - 1 : this.reviewPly - 1;
    // each move is a button: it shows the position after it (history review)
    const cell = (san: string | undefined, idx: number | undefined) =>
      idx === undefined
        ? `<span class="mv">${san === undefined ? '' : '…'}</span>`
        : `<button type="button" class="mv ${idx === shownIdx ? 'latest' : ''}" data-ply="${idx + 1}" ${idx === shownIdx ? 'aria-current="true"' : ''} aria-label="${esc(t('review.show', { move: `${Math.floor(idx / 2) + 1}${moves[idx].color === 'b' ? '...' : '.'} ${moves[idx].san}` }))}">${esc(san!)}</button>`;
    list.innerHTML = rows.map((r) => `<li><span class="mv-no">${r.n}.</span>${cell(r.w ?? (r.b ? '…' : undefined), r.wi)}${cell(r.b, r.bi)}</li>`).join('');
    if (this.reviewPly === null) list.scrollTop = list.scrollHeight;
    else list.querySelector<HTMLElement>('.mv.latest')?.scrollIntoView({ block: 'nearest' });
  }

  private lastSummary: MatchSummary | null = null;

  private onGameOver(result: GameResult): void {
    // Statistics & XP come only from real, completed matches against the computer
    // (training has free undo; online results are kept by the server).
    this.lastSummary = this.matchMode !== 'local' ? null : profiles.recordMatch({
      civ: this.setup.playerCiv,
      opponentCiv: this.setup.aiCiv,
      difficulty: this.setup.difficulty,
      color: this.setup.playerColor,
      outcome: result.outcome,
      reason: result.reason as GameOverReason,
      moves: result.fullMoves,
    });
    this.refreshGameInfo();
    audio.play(result.outcome === 'victory' ? 'victory' : result.outcome === 'defeat' ? 'defeat' : 'draw');
    setTimeout(() => this.resultDialog(result), settings.get().animations ? 700 : 100);
  }

  // ───────────────────────── modals ─────────────────────────

  private openModal(content: HTMLElement, onBackdrop?: () => void, cls = ''): void {
    this.closeModal();
    const backdrop = h('div', `modal-backdrop ${cls}`);
    const dialog = h('div', 'modal w-dialog');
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
        // the same character image the board will show after promoting
        const art = h('span', `promotion-art side-${color === 'w' ? 'white' : 'black'}`, `<img src="${pieceAsset(civ, p, color)}" alt="" draggable="false">`);
        b.title = pieceTitle(civ, p);
        b.append(art, h('span', 'promotion-name', esc(t(`piece.${p}`))), h('span', 'promotion-char', esc(t(`char.${civ}.${ROLE[p]}`))));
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
    const onlineMode = this.matchMode === 'online';
    const who = r.claimedBy ? t(r.claimedBy === 'player' ? 'who.player' : onlineMode ? 'who.opponent' : 'who.ai') : '';
    const moves = this.game.engine.history();
    const moveList = onlineMode
      ? `<ol class="result-movelist" aria-label="${esc(t('game.history'))}">${Array.from({ length: Math.ceil(moves.length / 2) }, (_, i) => `<li><span>${i + 1}.</span> ${esc(moves[i * 2]?.san ?? '')} ${esc(moves[i * 2 + 1]?.san ?? '')}</li>`).join('')}</ol>`
      : '';
    const buttons = onlineMode
      ? `${plate(t('online.rematch'), { act: 'rematch', icon: 'swords', gold: true, attrs: 'data-role="rematch"' })}
         ${plate(t('online.downloadPgn'), { act: 'download-pgn', icon: 'history' })}
         ${plate(t('result.mainMenu'), { act: 'menu', icon: 'home' })}`
      : `${plate(t('result.playAgain'), { act: 'again', icon: 'restart', gold: true })}
         ${plate(t('result.rematchSwap', { side: t(this.setup.playerColor === 'w' ? 'setup.black' : 'setup.white') }), { act: 'swap', icon: 'swords' })}
         ${plate(t('result.mainMenu'), { act: 'menu', icon: 'home' })}`;
    const content = h(
      'div',
      `result result-${r.outcome}`,
      `<div class="result-rays" aria-hidden="true"></div>
       <div class="result-figure" aria-hidden="true"><span class="result-glow"></span><img alt=""></div>
       <p class="result-kicker">${esc(t('game.over'))}</p>
       <h2>${esc(t(`result.${r.outcome}`))}</h2>
       <div class="result-divider" aria-hidden="true"></div>
       <p class="result-reason">${esc(t(`reason.${r.reason}`, { who }))}</p>
       <p class="result-moves">${esc(t('result.moves', { n: r.fullMoves }))}</p>
       ${moveList}
       ${this.lastSummary ? `<p class="result-xp">${esc(t('result.xp', { n: this.lastSummary.xp }))}${this.lastSummary.levelAfter > this.lastSummary.levelBefore ? ` · <b>${esc(t('result.levelUp', { n: this.lastSummary.levelAfter }))}</b>` : ''}</p>` : ''}
       <p class="result-rematch" data-role="rematch-note" role="status" aria-live="polite"></p>
       <div class="modal-buttons">
         ${buttons}
       </div>`,
    );
    const winnerColor = r.winner ?? this.setup.playerColor;
    const winCiv = this.civFor(winnerColor);
    const fig = content.querySelector<HTMLElement>('.result-figure')!;
    fig.style.cssText = civStyle(winCiv);
    fig.querySelector('img')!.src = pieceAsset(winCiv, 'k', winnerColor);
    fig.style.setProperty('--fig', `url("${new URL(pieceAsset(winCiv, 'k', winnerColor), document.baseURI).href}")`);
    fig.classList.toggle('side-black', winnerColor === 'b');
    content.addEventListener('click', (e) => {
      const act = (e.target as HTMLElement).closest<HTMLElement>('[data-act]')?.dataset.act;
      if (act === 'again') {
        this.closeModal();
        void this.game.restart();
      }
      if (act === 'swap') {
        this.closeModal();
        this.setup.playerColor = this.setup.playerColor === 'w' ? 'b' : 'w';
        void this.startGame();
      }
      if (act === 'download-pgn') this.downloadPgn();
      if (act === 'rematch') void this.onlineMatch?.rematch().then(() => this.refreshRematch());
      if (act === 'menu') {
        this.closeModal();
        this.game.abandon();
        this.show('menu');
      }
    });
    this.openModal(content, undefined, 'cinematic');
    this.refreshRematch();
  }

  /** Rematch button + note in the online result dialog, from the server's rematch flags. */
  private refreshRematch(): void {
    const om = this.onlineMatch;
    const b = this.modal?.querySelector<HTMLButtonElement>('[data-role="rematch"]');
    const note = this.modal?.querySelector<HTMLElement>('[data-role="rematch-note"]');
    if (!om || !b || !note) return;
    const { you, opponent } = om.view.rematch;
    b.disabled = you || !!om.view.nextMatchId;
    b.querySelector('span')!.textContent = t(you ? 'online.rematchWaiting' : opponent ? 'online.rematchAccept' : 'online.rematch');
    note.textContent = opponent && !you ? t('online.rematchAsked') : you && !om.opponentOnline ? t('online.opponentOffline') : '';
  }

  private confirm(message: string): Promise<boolean> {
    return new Promise((resolve) => {
      const content = h(
        'div',
        'confirm',
        `${heading(t('common.confirm'))}<p>${esc(message)}</p><div class="modal-buttons">
          ${plate(t('common.yes'), { gold: true, attrs: 'data-v="1"' })}
          ${plate(t('common.no'), { attrs: 'data-v="0"' })}</div>`,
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
      if (!this.modal) this.returnToLive();
    } else if (this.screen === 'profile' && !this.modal) {
      void this.profileView?.requestClose();
    }
  }

  /** Preload all portraits so swapping in real images needs no code change. */
  static async preloadAssets(): Promise<void> {
    await Promise.all([assets.preloadPortraits(), assets.preloadCivArt(), assets.preloadAvatars(AVATARS)]);
  }
}
