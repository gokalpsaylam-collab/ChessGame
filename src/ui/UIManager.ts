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
import { pieceTitle } from '../board/PieceController';
import { civilizations, type CivilizationId } from '../civ/CivilizationManager';
import { assets } from '../assets/AssetManager';
import { audio, SOUND_PACKS, type SoundPackId } from '../audio/AudioManager';
import { voice, CIV_VOICES } from '../audio/voice';
import { settings } from '../settings/SettingsManager';
import { t } from '../i18n/i18n';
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

type ScreenId = 'menu' | 'setup' | 'game' | 'settings' | 'profile' | 'onboarding';

const PIECE_VALUE: Record<PieceType, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const CAPTURE_ORDER: PieceType[] = ['q', 'r', 'b', 'n', 'p'];
const DIFFICULTIES: Difficulty[] = ['easy', 'normal', 'hard'];
/** The AI commander's rank on its banner, by difficulty. */
const AI_RANK: Record<Difficulty, string> = { easy: 'tactician', normal: 'regent', hard: 'sovereign' };
/** The cloaks draped around the match, by the host's civilization. */
/** Tone of the worn warrior cloaks behind the banners, by the host's civilization (one geometry, four dyes). */
const MATCH_CLOAK: Record<CivilizationId, string> = { japanese: 'navy', roman: 'charcoal', turkish: 'crimson', egyptian: 'teal' };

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
    installUiArt();
    this.board.setLabel(t('game.boardLabel'));
    this.board.setDelegate({
      canSelect: (sq) => this.game.canPlayerMovePiece(sq),
      targets: (sq) => (this.game.canPlayerMovePiece(sq) ? this.game.engine.legalMovesFrom(sq) : []),
      onSelect: () => audio.play('select'),
      onIllegal: () => audio.play('illegal'),
      onMoveRequest: (from, to) => void this.requestMove(from, to),
    });
    this.board.pieces.setCivResolver((color) => this.civFor(color));
    this.applyProfile();
    profiles.onChange(() => this.applyProfile());
    this.game.on((e) => {
      if (e.type === 'move') this.onMove(e.move, e.by);
      else if (e.type === 'turn') this.refreshGameInfo();
      else if (e.type === 'over') this.onGameOver(e.result);
      else if (e.type === 'reset') {
        this.onReset();
        audio.play('gameStart');
      }
      else if (e.type === 'sync') this.onSync();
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
      // buttons tick, except those that start a game (the game-start sound plays instead)
      const b = (e.target as HTMLElement).closest<HTMLElement>('.btn, .icon-btn');
      if (b && !['start', 'again', 'swap', 'restart'].includes(b.dataset.act ?? '')) audio.play('select');
    });
  }

  start(): void {
    this.show(profiles.isOnboarded() ? 'menu' : 'onboarding');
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

  private toast(message: string): void {
    const el = h('div', 'toast', `${icon('check')}<span>${esc(message)}</span>`);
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
    }[id]();
    el.classList.add('screen', `screen-${id}`);
    if (changed) el.classList.add('enter');
    this.app.replaceChildren(el);
  }

  private onboardingScreen(): HTMLElement {
    return new SetupView({
      play: () => this.show('setup'),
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
        play: () => this.show('setup'),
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
        <h1 class="mm-heading"><span class="mm-heading-top">Chess</span><span class="mm-heading-main">Civilizations</span></h1>
        <p class="mm-motto"><span aria-hidden="true"></span>${esc(t('menu.motto'))}<span aria-hidden="true"></span></p>
      </div>
      <nav class="mm-band" aria-label="${esc(t('menu.title'))}">
        <button class="mm-btn mm-play" data-act="play">${icon('play')}<span>${esc(t('menu.play'))}</span></button>
        <button class="mm-btn mm-profile" data-act="profile">${icon('user')}<span>${esc(t('menu.profile'))}</span></button>
        <button class="mm-btn mm-settings" data-act="settings">${icon('settings')}<span>${esc(t('menu.settings'))}</span></button>
        ${isDesktopShell() ? `<button class="mm-exit" data-act="exit" aria-label="${esc(t('menu.exitGame'))}" title="${esc(t('menu.exitGame'))}">${icon('exit')}</button>` : ''}
      </nav>`;
    el.addEventListener('click', (e) => {
      const act = (e.target as HTMLElement).closest<HTMLElement>('[data-act]')?.dataset.act;
      if (act === 'play') this.show('setup');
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
    el.innerHTML = `
      ${appBar(t('win.setup.section'))}
      <div class="w-window su-window">
        ${windowHead(t('win.setup.kicker'), t('setup.title'), faceoff)}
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
    // both active sets are fetched once, before the first board render
    preloadPieceSets([this.setup.playerCiv, this.setup.aiCiv]);
    this.board.setOrientation(this.setup.playerColor);
    this.show('game');
    await this.game.start({ ...this.setup });
  }

  private gameScreen(): HTMLElement {
    const el = h('section');
    const cfg = this.setup;
    const aiColor: Color = cfg.playerColor === 'w' ? 'b' : 'w';
    const pp = profiles.get();
    const art = (path: string) => (import.meta.env?.BASE_URL ?? './') + 'assets/' + path;
    // Each side hangs its civilization's own long banner (symbol, portrait in a laurel ring, name, side,
    // rank, seal laid over the plain cloth); the civilization's small banner hangs on its own rod outside it.
    const banner = (who: 'ai' | 'player') => {
      const civId = who === 'ai' ? cfg.aiCiv : cfg.playerCiv;
      const civ = civilizations.get(civId);
      const color = who === 'ai' ? aiColor : cfg.playerColor;
      const name = who === 'ai' ? t(`ai.${cfg.aiCiv}.${cfg.difficulty}`) : cleanUsername(pp.username) || t('game.you');
      const meta = [t(civ.nameKey), t(color === 'w' ? 'setup.white' : 'setup.black')];
      const titleId = who === 'ai' ? AI_RANK[cfg.difficulty] : civRank(pp, cfg.playerCiv).titleId;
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
                <span class="strip-meta"><span class="side-chip side-chip-${color === 'w' ? 'white' : 'black'}" aria-hidden="true"></span>${meta.map(esc).join(' · ')}${who === 'ai' ? `<span class="sr-only"> · ${esc(t('game.aiLevel', { level: t(`difficulty.${cfg.difficulty}`) }))}</span>` : ''}</span>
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
    el.style.setProperty('--tool-grain', `url('${new URL(art('ui/match/tool-grain.webp'), document.baseURI).href}')`);
    el.innerHTML = `
      <header class="match-bar">
        <div class="match-brand"><i class="mb-line" aria-hidden="true"></i>${icon('crown')}<span>Chess Civilizations</span><i class="mb-line" aria-hidden="true"></i></div>
        <div class="match-actions">
          ${iconBtn('settings', t('menu.settings'), 'settings')}
          <div class="match-menu-wrap">
            <button class="icon-btn" data-act="match-menu" aria-haspopup="menu" aria-expanded="false" aria-controls="match-menu" aria-label="${esc(t('game.matchMenu'))}" title="${esc(t('game.matchMenu'))}"><span class="btn-face">${icon('menu')}</span></button>
            <div class="match-menu" id="match-menu" role="menu" hidden>
              <button role="menuitem" data-act="restart">${icon('restart')}<span>${esc(t('game.restart'))}</span></button>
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
        <div class="board-slot"></div>
        ${banner('player')}
      </div>
      <aside class="match-panel" aria-label="${esc(t('game.matchPanel'))}">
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
            ${toolButton(t('game.takeBack'), { act: 'takeback', icon: 'undo', attrs: 'data-role="takeback"' })}
            ${toolButton(t('game.hint'), { act: 'hint', icon: 'bulb', attrs: 'data-role="hint"' })}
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
      takeback: q('takeback'),
      hint: q('hint'),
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
    this.screenCleanup = () => document.removeEventListener('click', closeOutside);
    el.addEventListener('click', (e) => {
      const target = e.target as HTMLElement;
      const act = target.closest<HTMLElement>('[data-act]')?.dataset.act;
      if (act === 'match-menu') return setMenu(menuBtn.getAttribute('aria-expanded') !== 'true');
      if (act === 'restart' || act === 'menu' || act === 'pgn') setMenu(false);
      if (act === 'pgn') void this.copyPgn();
      if (act === 'takeback') this.game.takeBack();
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
    this.flipped = false;
    this.board.setOrientation(this.setup.playerColor);
    this.applyFlipState();
    this.board.clearSelection();
    this.board.pieces.render(this.game.engine.pieces());
    this.board.markState(null, null);
    this.rebuildHistory();
    this.refreshGameInfo();
  }

  /** Voice line + caption over the board when the player gives check. */
  private callCheck(): void {
    if (this.screen !== 'game' || !settings.get().voiceLines) return;
    const civ = this.setup.playerCiv;
    const ev = voice.check(civ);
    if (!ev) return;
    const slot = this.board.root.parentElement;
    if (!slot) return;
    slot.querySelector('.voice-callout')?.remove();
    const el = h(
      'div',
      'voice-callout',
      `<span class="vc-text" lang="${CIV_VOICES[civ].langs[0].split('-')[0]}" dir="auto">${esc(ev.line.text)}</span><span class="vc-en">${esc(ev.line.en)} · ${esc(CIV_VOICES[civ].language)}</span>`,
    );
    el.setAttribute('role', 'status');
    el.style.cssText = civStyle(civ);
    slot.append(el);
    setTimeout(() => el.remove(), 2600);
  }

  /** After a take-back: redraw everything from the engine, keep the board orientation. */
  private onSync(): void {
    audio.play('moveOpponent');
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
      const h = await this.game.hint();
      if (h && this.game.isPlayerTurn()) {
        this.board.showHint(h.from, h.to);
        this.gameEls.statusSub.textContent = t('game.hintShown', { move: `${h.from}–${h.to}` });
      } else {
        this.refreshGameInfo();
        this.toast(t('game.noHint'));
      }
    } finally {
      this.hintBusy = false;
      this.gameEls.hint?.removeAttribute('aria-busy');
    }
  }

  private async copyPgn(): Promise<void> {
    const cfg = this.setup;
    const me = cleanUsername(profiles.get().username) || t('game.you');
    const ai = t(`ai.${cfg.aiCiv}.${cfg.difficulty}`);
    const d = new Date();
    const r = this.game.gameResult;
    const pgn = this.game.engine.pgn({
      Event: 'Chess Civilizations',
      Site: 'Chess Civilizations',
      Date: `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`,
      White: cfg.playerColor === 'w' ? me : ai,
      Black: cfg.playerColor === 'w' ? ai : me,
      Result: !r ? '*' : r.winner === 'w' ? '1-0' : r.winner === 'b' ? '0-1' : '1/2-1/2',
    });
    try {
      await navigator.clipboard.writeText(pgn);
      this.toast(t('game.pgnCopied'));
    } catch {
      this.toast(t('game.pgnFailed'));
    }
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
    this.board.pieces.applyMove(move);
    // one sound per move, like online chess: the most specific event wins
    audio.play(
      move.isCheck ? 'check' : move.promotion ? 'promote' : move.rookMove ? 'castle' : move.captured ? 'capture' : by === 'ai' ? 'moveOpponent' : 'move',
    );
    // the player's army calls the check in its own language
    if (move.isCheck && by === 'player') setTimeout(() => this.callCheck(), 140);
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
    if (over) {
      const who = over.claimedBy ? t(over.claimedBy === 'player' ? 'who.player' : 'who.ai') : '';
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
        title = aiThinking ? t('game.opponentThinking') : t('game.yourTurn');
        sub = `${toMove} · ${moveNo}`;
        tone = aiThinking ? 'thinking' : 'turn';
      }
    }
    this.gameEls.status.textContent = title;
    this.gameEls.statusSub.textContent = sub;
    this.gameEls.statusBox.dataset.tone = tone;

    const claims = this.game.playerDrawClaims();
    this.gameEls.claim.innerHTML = claims
      .map((c) => btn(t(c === 'threefold_repetition' ? 'game.claimThreefold' : 'game.claimFifty'), { icon: 'scale', size: 'sm', attrs: `data-claim="${c}"` }))
      .join('');

    this.gameEls.note.textContent = this.game.aiUsesFallback ? t('game.engineFallback') : '';
    (this.gameEls.takeback as HTMLButtonElement).disabled = !this.game.canTakeBack();
    (this.gameEls.hint as HTMLButtonElement).disabled = !playerTurn;
    this.gameEls.ai.classList.toggle('thinking', aiThinking);
    this.renderCaptured();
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
    const lastIdx = moves.length - 1;
    const cell = (san: string | undefined, idx: number | undefined) =>
      `<span class="mv ${idx === lastIdx ? 'latest' : ''}" ${idx === lastIdx ? 'aria-current="true"' : ''}>${san ? esc(san) : san === undefined && idx === undefined ? '' : '…'}</span>`;
    list.innerHTML = rows.map((r) => `<li><span class="mv-no">${r.n}.</span>${cell(r.w ?? (r.b ? '…' : undefined), r.wi)}${cell(r.b, r.bi)}</li>`).join('');
    list.scrollTop = list.scrollHeight;
  }

  private lastSummary: MatchSummary | null = null;

  private onGameOver(result: GameResult): void {
    // Statistics & XP come only from real, completed matches.
    this.lastSummary = profiles.recordMatch({
      civ: this.setup.playerCiv,
      opponentCiv: this.setup.aiCiv,
      difficulty: this.setup.difficulty,
      color: this.setup.playerColor,
      outcome: result.outcome,
      reason: result.reason,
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
    const who = r.claimedBy ? t(r.claimedBy === 'player' ? 'who.player' : 'who.ai') : '';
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
       ${this.lastSummary ? `<p class="result-xp">${esc(t('result.xp', { n: this.lastSummary.xp }))}${this.lastSummary.levelAfter > this.lastSummary.levelBefore ? ` · <b>${esc(t('result.levelUp', { n: this.lastSummary.levelAfter }))}</b>` : ''}</p>` : ''}
       <div class="modal-buttons">
         ${plate(t('result.playAgain'), { act: 'again', icon: 'restart', gold: true })}
         ${plate(t('result.rematchSwap', { side: t(this.setup.playerColor === 'w' ? 'setup.black' : 'setup.white') }), { act: 'swap', icon: 'swords' })}
         ${plate(t('result.mainMenu'), { act: 'menu', icon: 'home' })}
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
    } else if (this.screen === 'profile' && !this.modal) {
      void this.profileView?.requestClose();
    }
  }

  /** Preload all portraits so swapping in real images needs no code change. */
  static async preloadAssets(): Promise<void> {
    await Promise.all([assets.preloadPortraits(), assets.preloadCivArt(), assets.preloadAvatars(AVATARS)]);
  }
}
