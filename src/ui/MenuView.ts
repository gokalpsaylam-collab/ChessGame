/**
 * The main menu screen: the theme wallpaper, the top bar (tabs, player, civilization selector),
 * the two halls of champions and the dock with the play modes or the ranked record.
 * Long-lived (owned by UIManager): the open tab and the ranked state stay across visits.
 */
import { exitApp, isNativeIOS } from '../platform/native';
import { online, type Boards, type Rating } from '../online/OnlineClient';
import { hallMarkup, paintHall, type HallState } from './hallOfChampions';
import { civilizations, type CivilizationId } from '../civ/CivilizationManager';
import { assets } from '../assets/AssetManager';
import { settings } from '../settings/SettingsManager';
import { DEFAULT_THEME, findTheme, themeImage } from '../profile/menuThemes';
import { prefersReducedMotion, showWallpaper, wallpaperMotion } from './wallpaper';
import { getLanguage, t } from '../i18n/i18n';
import { icon, type IconName } from './icons';
import { h, esc, isDesktopShell, identity, civStyle, civFlag, civFlagHtml } from './kit';
import { avatarForCiv } from './civPicker';
import { profiles, normalize, cleanUsername, rankedSummary } from '../profile/ProfileStore';
import { AVATARS, findById } from '../profile/catalog';

/** The approved game icon cut out of its ground (public/assets/brand/piyon.png → piyon-mark.png, see scripts/build-brand-icons.py). */
const BRAND_MARK = `${import.meta.env?.BASE_URL ?? './'}assets/brand/piyon-mark.png`;

/**
 * The ways to play: Tutorial (lessons), Single (against the computer), VS (same device, ranked
 * online or a friend online) and Position (free play from a FEN/PGN, no rewards).
 */
export type PlayMode = 'local' | 'hotseat' | 'friend' | 'lesson' | 'training';
/** The Play tab's modes, in menu order (ranked play has its own tab). */
export const PLAY_MODES: { id: PlayMode; icon: IconName }[] = [
  { id: 'local', icon: 'cpu' },
  { id: 'hotseat', icon: 'users' },
  { id: 'friend', icon: 'link' },
  { id: 'lesson', icon: 'book' },
  { id: 'training', icon: 'dice' },
];
/** The modes this build offers: without a game server, playing a friend online is left out. */
export const playModes = () => PLAY_MODES.filter((m) => m.id !== 'friend' || online.available);
type MenuTab = 'play' | 'ranked';
/** How often an open menu asks the server for the boards again. */
const BOARD_REFRESH_MS = 20_000;
export type RankedState = 'loading' | 'ready' | 'offline';

/** What the menu asks of the app. */
export interface MenuHost {
  playMode(): PlayMode;
  setPlayMode(m: PlayMode): void;
  startMode(m: PlayMode): void;
  /** Ranked tab: open the lobby and start searching. */
  findMatch(): void;
  openProfile(): void;
  openSettings(): void;
  /** Draw the menu again (after the civilization changed). */
  showMenu(): void;
  toast(message: string): void;
  syncRating(r: Rating): void;
}

export class MenuView {
  /** Open main-menu tab (kept while the player visits the profile / settings and comes back). */
  private menuTab: MenuTab = 'play';
  private menuEl: HTMLElement | null = null;
  private watchMenuScroll: (() => void) | null = null;
  rankedState: RankedState = 'loading';
  private rankedOff: (() => void) | null = null;
  /** Stops the menu's timers and listeners (set by render). */
  cleanup: () => void = () => undefined;

  constructor(private host: MenuHost) {}

  /**
   * Main menu, one shared panoramic layout for every civilization:
   *   scene layer – the profile's main-menu theme (a wallpaper, see profile/menuThemes.ts) across the
   *                 whole width; the floating king stays in view on every screen shape
   *   top bar     – the pawn mark + game name, PLAY / RANKED tabs, the player (opens the profile), exit
   *   dock        – full-width stone panel along the bottom (the open tab): the five mode cards (Play) or
   *                 the ranked record (Ranked); below them Profile (left), the main button (centre),
   *                 the civilization selector over Settings (right). The main button never moves.
   */
  render(): HTMLElement {
    const el = h('section', 'mm3');
    const p = profiles.get();
    const name = cleanUsername(p.username);
    const base = import.meta.env?.BASE_URL ?? './';
    const art = (f: string) => `url('${new URL(`${base}assets/ui/menu/${f}`, document.baseURI).href}')`;
    // the stage shows the profile's main-menu theme (a wallpaper)
    const theme = findTheme(p.menuThemeId) ?? findTheme(DEFAULT_THEME)!;
    const scene = themeImage(theme);
    // the civilization's name and flag come from the catalog – the same source the boards use
    const civName = civFlag(p.civ)?.name ?? '';
    const size = { width: 1672, height: 941 };
    el.dataset.civ = p.civ;
    el.dataset.theme = theme.id;
    el.dataset.tab = this.menuTab;
    el.setAttribute('style', `--mm-stone:${art('stone-tile.webp')};--hc-crown:${art('crown.webp')};--hc-laurel:url('${new URL(`${base}assets/ui/match/laurel-ring.webp`, document.baseURI).href}');--mm-grain:url('${new URL(`${base}assets/ui/match/tool-grain.webp`, document.baseURI).href}');--sw:${size.width};--sh:${size.height};${civStyle(p.civ)}`);
    el.innerHTML = `
      <div class="mm-stage" aria-hidden="true">
        <div class="mm-scene">
          <img class="mm-scene-img" alt="" draggable="false">
        </div>
        <div class="mm-shade"></div>
      </div>
      <button class="mm-motion" data-act="toggle-motion" hidden></button>
      <header class="mm-top">
        <h1 class="mm-logo w-brand" lang="en"><img class="mm-logo-mark" src="${BRAND_MARK}" width="44" height="44" alt="" draggable="false"><span>Chess Civilizations</span></h1>
        <div class="mm-tabs" role="tablist" aria-label="${esc(t('menu.title'))}">
          ${(online.available ? (['play', 'ranked'] as const) : [])
            .map((id) => `<button class="mm-tab" role="tab" id="mm-tab-${id}" data-tab="${id}" aria-controls="mm-panel" aria-selected="${this.menuTab === id}" tabindex="${this.menuTab === id ? 0 : -1}">${esc(t(`menu.tab.${id}`))}</button>`)
            .join('')}
        </div>
        <div class="mm-who">
          <button class="mm-avatar" data-act="profile" tabindex="-1" aria-hidden="true">${identity(p, 'sm')}</button>
          <div class="mm-who-text">
            <button class="mm-player" data-act="profile" aria-label="${esc(t('menu.profile'))}: ${esc(name)}"><b class="uname">${esc(name)}</b></button>
            <div class="mm-civwrap">
              <button class="mm-civsel" data-act="change-civ" aria-haspopup="listbox" aria-expanded="false" aria-controls="mm-civmenu" aria-label="${esc(civName ? `${civName} – ${t('menu.changeCiv')}` : t('menu.changeCiv'))}" title="${esc(t('menu.changeCiv'))}">
                ${civFlagHtml(p.civ, 'civ-flag mm-civsel-flag')}${icon('down')}
              </button>
              <ul class="mm-civmenu" id="mm-civmenu" role="listbox" aria-label="${esc(t('menu.changeCiv'))}" hidden>${civilizations
                .all()
                .map((c) => `<li role="option" class="mm-civopt" data-civ-choose="${c.id}" aria-selected="${c.id === p.civ}" tabindex="-1">${civFlagHtml(c.id, 'civ-flag')}<span class="mm-civopt-check">${c.id === p.civ ? icon('check') : ''}</span></li>`)
                .join('')}</ul>
            </div>
          </div>
        </div>
        ${isNativeIOS() ? '' /* iOS apps have no quit button (Apple's guidelines) */ : `<i class="mm-sep" aria-hidden="true"></i><button class="mm-exit" data-act="exit" aria-label="${esc(t('menu.exitGame'))}" title="${esc(t('menu.exitGame'))}">${icon('exit')}</button>`}
      </header>
      <div class="mm-boards">
        <div class="mm-arcade" aria-hidden="true"><i class="mm-arcade-star"></i></div>
        ${hallMarkup('ranked', art)}
        ${hallMarkup('achievement', art)}
      </div>
      <section class="mm-panel mm-dock" id="mm-panel" role="tabpanel" aria-labelledby="mm-tab-${this.menuTab}">
        <i class="w-gem mm-dock-gem" aria-hidden="true"></i>
        <h2 class="mm-panel-title sr-only"></h2>
        <div class="mm-panel-body"></div>
        <nav class="mm-band" aria-label="${esc(t('menu.title'))}">
          <button class="plate mm-btn mm-link mm-profile" data-act="profile" aria-label="${esc(t('menu.profile'))}">${icon('user')}<span>${esc(t('menu.profile'))}</span></button>
          <button class="plate gold mm-btn mm-main" data-act="play"></button>
          <button class="plate mm-btn mm-link mm-settings" data-act="settings" aria-label="${esc(t('menu.settings'))}">${icon('settings')}<span>${esc(t('menu.settings'))}</span></button>
        </nav>
      </section>`;
    this.menuEl = el;
    this.paintMenuTab();
    // strips that scroll sideways (the boards on narrow screens, the modes) fade on the side where more is waiting
    const scrollState = (s: HTMLElement) => {
      const max = s.scrollWidth - s.clientWidth;
      if (max <= 2) return void delete s.dataset.scroll;
      s.dataset.scroll = s.scrollLeft <= 2 ? 'start' : s.scrollLeft >= max - 2 ? 'end' : 'mid';
    };
    const watchScroll = () => el.querySelectorAll<HTMLElement>('.mm-boards, .mm-modes').forEach((s) => {
      scrollState(s);
      if (!s.dataset.watch) {
        s.dataset.watch = '1';
        s.addEventListener('scroll', () => scrollState(s), { passive: true });
      }
    });
    requestAnimationFrame(watchScroll);
    const ro = new ResizeObserver(watchScroll);
    ro.observe(el);
    this.watchMenuScroll = watchScroll;

    // the wallpaper plays, or holds its first frame (paused by the player / animations off / reduced motion)
    const sceneImg = el.querySelector<HTMLImageElement>('.mm-scene-img');
    const motionBtn = el.querySelector<HTMLButtonElement>('.mm-motion')!;
    const paintMotion = async () => {
      if (!sceneImg || !scene) return;
      const animated = await showWallpaper(sceneImg, scene);
      const on = wallpaperMotion();
      motionBtn.hidden = !animated || prefersReducedMotion() || !settings.get().animations;
      const label = t(on ? 'menu.motionPause' : 'menu.motionPlay');
      motionBtn.setAttribute('aria-pressed', String(!on));
      motionBtn.title = label;
      motionBtn.innerHTML = `${icon(on ? 'pause' : 'play')}<span class="sr-only">${esc(label)}</span>`;
    };
    void paintMotion();
    const offMotion = settings.onChange(() => void paintMotion());
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    const onReduce = () => void paintMotion();
    reduce?.addEventListener?.('change', onReduce);

    const tabs = [...el.querySelectorAll<HTMLElement>('.mm-tab')];
    const selectTab = (id: MenuTab, focus = false) => {
      if (id === this.menuTab) return;
      this.menuTab = id;
      this.paintMenuTab();
      if (focus) el.querySelector<HTMLElement>(`#mm-tab-${id}`)?.focus();
    };
    el.querySelector('.mm-tabs')!.addEventListener('keydown', (e) => {
      const ke = e as KeyboardEvent;
      const d = ke.key === 'ArrowRight' ? 1 : ke.key === 'ArrowLeft' ? -1 : 0;
      if (!d) return;
      ke.preventDefault();
      const i = tabs.findIndex((x) => x.dataset.tab === this.menuTab);
      selectTab(tabs[(i + d + tabs.length) % tabs.length].dataset.tab as MenuTab, true);
    });
    el.addEventListener('keydown', (e) => {
      const modes = (e.target as HTMLElement).closest<HTMLElement>('.mm-modes');
      if (!modes) return;
      const all = [...modes.querySelectorAll<HTMLElement>('.mm-mode')];
      const i = all.indexOf(document.activeElement as HTMLElement);
      const d = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
      if (d && i >= 0) {
        e.preventDefault();
        this.pickMode(all[(i + d + all.length) % all.length], true);
      }
      if (e.key === 'Enter' && i >= 0) this.host.startMode(this.host.playMode());
    });
    // a double click / double tap on a mode starts it straight away
    el.addEventListener('dblclick', (e) => {
      if ((e.target as HTMLElement).closest('.mm-mode')) this.host.startMode(this.host.playMode());
    });
    el.addEventListener('click', (e) => {
      const target = e.target as HTMLElement;
      const tab = target.closest<HTMLElement>('.mm-tab');
      if (tab) return selectTab(tab.dataset.tab as MenuTab);
      const mode = target.closest<HTMLElement>('.mm-mode');
      if (mode) return this.pickMode(mode);
      const act = target.closest<HTMLElement>('[data-act]')?.dataset.act;
      if (act === 'play') this.host.startMode(this.host.playMode());
      if (act === 'find-match') this.host.findMatch();
      if (act === 'ranked-retry') this.loadRanked(true);
      if (act === 'profile') this.host.openProfile();
      if (act === 'change-civ') return this.toggleCivMenu();
      const choose = target.closest<HTMLElement>('[data-civ-choose]')?.dataset.civChoose;
      if (choose) return this.chooseCiv(choose as CivilizationId);
      if (act === 'settings') this.host.openSettings();
      if (act === 'exit') {
        if (exitApp()) return;
        window.close();
        // a browser tab that the page did not open itself stays open: say how to leave
        if (!isDesktopShell()) window.setTimeout(() => !window.closed && this.host.toast(t('menu.exitWeb')), 150);
      }
      if (act === 'toggle-motion') settings.update({ backgroundMotion: !settings.get().backgroundMotion });
    });
    // the boards: filled from the server now, then kept current while the menu is open
    this.refreshBoards(true);
    const boardTimer = window.setInterval(() => this.refreshBoards(), BOARD_REFRESH_MS);
    const onVisible = () => document.visibilityState === 'visible' && this.refreshBoards();
    document.addEventListener('visibilitychange', onVisible);
    this.cleanup = () => {
      clearInterval(boardTimer);
      document.removeEventListener('visibilitychange', onVisible);
      offMotion();
      reduce?.removeEventListener?.('change', onReduce);
      ro.disconnect();
      this.watchMenuScroll = null;
      this.menuEl = null;
      this.rankedOff?.();
      this.rankedOff = null;
    };
    return el;
  }

  /** Asks the server for both boards (after sending this profile's achievement points) and repaints them. */
  private refreshBoards(first = false): void {
    if (!this.menuEl) return;
    if (!online.available) return this.paintBoards('none');
    if (first && !this.boards) this.paintBoards('loading');
    void online
      .reportAchievementPoints(profiles.get().progress.achievementPoints)
      .then(() => online.leaderboard())
      .then((b) => {
        if (!this.menuEl) return;
        if (b) this.boards = b;
        this.paintBoards(b ? 'ready' : 'offline');
      });
  }

  private boards: Boards | null = null;

  /** Writes both halls: podium and plates, highest score first, ten at most. */
  private paintBoards(state: HallState): void {
    const el = this.menuEl;
    if (!el) return;
    const p = profiles.get();
    for (const kind of ['ranked', 'achievement'] as const) {
      const box = el.querySelector<HTMLElement>(`.mm-board-${kind}`);
      if (box) paintHall(box, kind, this.boards?.[kind] ?? [], state, { civ: p.civ, avatarId: p.avatarId }, this.boards?.me?.[kind]);
    }
  }

  /** Fills the left panel for the open tab. The panel frame and the action block never move. */
  private paintMenuTab(): void {
    const el = this.menuEl;
    if (!el) return;
    const tab = this.menuTab;
    el.dataset.tab = tab;
    el.querySelectorAll<HTMLElement>('.mm-tab').forEach((b) => {
      const on = b.dataset.tab === tab;
      b.setAttribute('aria-selected', String(on));
      b.tabIndex = on ? 0 : -1;
    });
    el.querySelector('.mm-panel')!.setAttribute('aria-labelledby', `mm-tab-${tab}`);
    el.querySelector('.mm-panel-title')!.textContent = t(`menu.tab.${tab}`);
    const main = el.querySelector<HTMLElement>('.mm-main')!;
    const body = el.querySelector<HTMLElement>('.mm-panel-body')!;
    if (tab === 'play') {
      main.dataset.act = 'play';
      main.innerHTML = `${icon('play')}<span>${esc(t('menu.play'))}</span><span class="sr-only" id="mm-play-mode">${esc(t(`mode.${this.host.playMode()}`))}</span>`;
      main.setAttribute('aria-describedby', 'mm-play-mode');
      body.innerHTML = `<div class="mm-modes" style="--mm-modes:${playModes().length}" role="radiogroup" aria-label="${esc(t('mode.label'))}">${playModes().map(
        (m) => `<button class="plate mm-mode ${this.host.playMode() === m.id ? 'selected gold' : ''}" role="radio" aria-checked="${this.host.playMode() === m.id}" tabindex="${this.host.playMode() === m.id ? 0 : -1}" data-mode="${m.id}" title="${esc(t(`mode.${m.id}.desc`))}">
            <span class="mm-mode-icon">${icon(m.icon)}</span><span class="mm-mode-text"><b class="mm-mode-name">${esc(t(`mode.${m.id}`))}</b></span></button>`,
      ).join('')}</div>`;
      this.rankedOff?.();
      this.rankedOff = null;
      requestAnimationFrame(() => this.watchMenuScroll?.());
    } else {
      main.dataset.act = 'find-match';
      main.innerHTML = `${icon('play')}<span>${esc(t('menu.findMatch'))}</span>`;
      main.removeAttribute('aria-describedby');
      body.innerHTML = '<div class="mm-rk"></div>';
      this.loadRanked();
    }
  }

  /** The top-right selector: a short list of the four civilizations right under it (flag, name, a tick on yours). */
  private toggleCivMenu(open?: boolean): void {
    const el = this.menuEl;
    const btn = el?.querySelector<HTMLElement>('.mm-civsel');
    const list = el?.querySelector<HTMLElement>('.mm-civmenu');
    if (!btn || !list) return;
    const show = open ?? list.hidden;
    list.hidden = !show;
    btn.setAttribute('aria-expanded', String(show));
    if (!show) return;
    list.onkeydown = (e) => {
      const opts = [...list.querySelectorAll<HTMLElement>('[data-civ-choose]')];
      const i = opts.indexOf(document.activeElement as HTMLElement);
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        opts[(i + (e.key === 'ArrowDown' ? 1 : opts.length - 1)) % opts.length]?.focus();
      } else if (e.key === 'Home' || e.key === 'End') {
        e.preventDefault();
        opts[e.key === 'Home' ? 0 : opts.length - 1]?.focus();
      } else if ((e.key === 'Enter' || e.key === ' ') && i >= 0) {
        e.preventDefault();
        this.chooseCiv(opts[i].dataset.civChoose as CivilizationId);
      } else if (e.key === 'Tab') this.toggleCivMenu(false);
    };
    (list.querySelector<HTMLElement>('[aria-selected="true"]') ?? list.querySelector<HTMLElement>('[data-civ-choose]'))?.focus();
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key !== 'Escape' : (e.target as HTMLElement).closest('.mm-civwrap')) return;
      document.removeEventListener('pointerdown', close, true);
      document.removeEventListener('keydown', close, true);
      if (!list.hidden) {
        this.toggleCivMenu(false);
        if (e instanceof KeyboardEvent) btn.focus();
      }
    };
    document.addEventListener('pointerdown', close, true);
    document.addEventListener('keydown', close, true);
  }

  /** Saves another civilization straight from the menu, with the same rules as the profile's choice
   *  (an avatar of the old civilization falls back, the old civilization's items fall back to free ones). */
  private chooseCiv(civ: CivilizationId): void {
    this.toggleCivMenu(false);
    const draft = profiles.draft();
    if (civ === draft.civ) return void this.menuEl?.querySelector<HTMLElement>('.mm-civsel')?.focus();
    const prevName = t(civilizations.get(draft.civ).nameKey);
    const civName = t(civilizations.get(civ).nameKey);
    const avatar = avatarForCiv(civ, draft.avatarId);
    const next = normalize({ ...draft, civ, avatarId: avatar.avatarId });
    const lookReset = JSON.stringify(next.look) !== JSON.stringify(draft.look);
    profiles.save(next);
    this.host.showMenu();
    this.menuEl?.querySelector<HTMLElement>('.mm-civsel')?.focus();
    if (lookReset) this.host.toast(t('col.civReset', { civ: prevName, next: civName }));
    else if (avatar.changed) this.host.toast(t('setup.avatarSwitched', { avatar: findById(AVATARS, avatar.avatarId)?.name ?? t('setup.emblemAvatar'), civ: civName }));
    else this.host.toast(t('menu.civChanged', { civ: civName }));
  }

  private pickMode(b: HTMLElement, focus = false): void {
    this.host.setPlayMode(b.dataset.mode as PlayMode);
    b.parentElement!.querySelectorAll<HTMLElement>('.mm-mode').forEach((o) => {
      o.classList.toggle('selected', o === b);
      o.classList.toggle('gold', o === b);
      o.setAttribute('aria-checked', String(o === b));
      o.tabIndex = o === b ? 0 : -1;
    });
    const label = this.menuEl?.querySelector('#mm-play-mode');
    if (label) label.textContent = t(`mode.${this.host.playMode()}`);
    if (focus) b.focus({ preventScroll: true });
    // on narrow screens the strip scrolls sideways: bring the chosen mode fully into view
    b.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  /**
   * Ranked tab: shows the stored record at once and asks the server for the current one.
   * 'loading' until the server answers; 'offline' when it cannot be reached. A connection opened
   * only for this is closed again once the rating arrived (matchmaking opens its own).
   */
  private loadRanked(retry = false): void {
    if (this.rankedOff && !retry) return this.paintRanked();
    this.rankedOff?.();
    this.rankedOff = null;
    this.rankedState = 'loading';
    this.paintRanked();
    const ours = online.status === 'idle' || online.status === 'unavailable';
    const done = (state: RankedState) => {
      this.rankedState = state;
      this.paintRanked();
    };
    const ask = () =>
      online
        .send({ type: 'session.sync' }, 8000)
        .then((ack) => (ack.rating ? this.host.syncRating(ack.rating) : done('ready')))
        .catch(() => done('offline'));
    if (online.status === 'online') {
      void ask();
      this.rankedOff = () => undefined;
      return;
    }
    const off = online.on((e) => {
      if (e.type === 'welcome') {
        off();
        if (e.rating) this.host.syncRating(e.rating);
        else done('ready');
        if (ours && !e.match && !e.queued) online.disconnect();
      } else if (e.type === 'status' && e.status === 'unavailable') {
        off();
        if (ours) online.disconnect();
        done('offline');
      }
    });
    this.rankedOff = off;
    const p = profiles.get();
    void online.connect(cleanUsername(p.username) || t('game.you'), p.civ, p.avatarId);
  }

  paintRanked(): void {
    const box = this.menuEl?.querySelector<HTMLElement>('.mm-rk');
    if (!box || this.menuTab !== 'ranked') return;
    const p = profiles.get();
    const sum = rankedSummary(p.progress);
    const state = this.rankedState;
    const loading = state === 'loading' && !sum;
    const symbol = assets.civImage(p.civ, 'symbol');
    const dash = '–';
    const num = (n: number | undefined) => (n === undefined ? dash : n.toLocaleString(getLanguage(), { useGrouping: false }));
    const note =
      loading ? t('menu.rankedLoading')
      : state === 'offline' && !sum ? t('menu.rankedOffline')
      : state === 'ready' && !online.account ? t('menu.rankedSignIn')
      : !sum || sum.games === 0 ? t('menu.rankedNone')
      : state === 'offline' ? t('menu.rankedCached')
      : '';
    box.dataset.state = loading ? 'loading' : state === 'offline' && !sum ? 'offline' : !sum || sum.games === 0 ? 'empty' : 'ready';
    box.setAttribute('aria-busy', String(state === 'loading'));
    const has = !!sum && sum.games > 0;
    box.innerHTML = `
      <div class="mm-rk-card">
        <div class="mm-rk-crest">${symbol ? `<img src="${symbol}" alt="" draggable="false">` : ''}</div>
        <p class="mm-rk-name">${esc(cleanUsername(p.username))}</p>
        <div class="mm-rk-rating"><span class="w-label">${esc(t('menu.rating'))}</span><b>${loading ? '<i class="mm-rk-wait"></i>' : esc(sum ? num(sum.rating) : dash)}</b></div>
      </div>
      <dl class="mm-rk-stats w-well">
        <div><dt>${esc(t('menu.wins'))}</dt><dd>${esc(has ? num(sum!.wins) : loading || !sum ? dash : '0')}</dd></div>
        <div><dt>${esc(t('menu.loses'))}</dt><dd>${esc(has ? num(sum!.losses) : loading || !sum ? dash : '0')}</dd></div>
        <div><dt>${esc(t('menu.winRate'))}</dt><dd>${esc(has ? `${sum!.winRate.toLocaleString(getLanguage())}%` : dash)}</dd></div>
      </dl>
      <p class="mm-rk-note w-note" role="status">${esc(note)}${state === 'offline' ? ` <button class="mm-link" data-act="ranked-retry">${esc(t('menu.retry'))}</button>` : ''}</p>`;
  }
}
