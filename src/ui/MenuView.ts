/**
 * The main menu screen: the theme wallpaper, the top bar (tabs, player, civilization),
 * the two halls of champions and, over the painting at the bottom, the play modes or the ranked record, PLAY,
 * the four tools and the friends bar with the player's own status. The same menu as in the apps (Unity: App/Menu*.cs).
 * Long-lived (owned by UIManager): the open tab and the ranked state stay across visits.
 */
import { exitApp, isNativeIOS } from '../platform/native';
import { online, type Boards, type Rating } from '../online/OnlineClient';
import { audio } from '../audio/AudioManager';
import { OWN_STATUSES, social, type OwnStatus } from '../online/social';
import { rosette, socialError } from './social';
import { hallMarkup, paintHall, type HallState } from './hallOfChampions';
import { settings } from '../settings/SettingsManager';
import { DEFAULT_THEME, findTheme, themeImage } from '../profile/menuThemes';
import { prefersReducedMotion, showWallpaper, wallpaperMotion } from './wallpaper';
import { getLanguage, t } from '../i18n/i18n';
import { icon, type IconName } from './icons';
import { h, esc, isDesktopShell, identity, civStyle, civFlagHtml } from './kit';
import { profiles, cleanUsername, rankedSummary } from '../profile/ProfileStore';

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
  openShop(): void;
  openFriends(): void;
  /** Draw the menu again (after the civilization changed). */
  showMenu(): void;
  toast(message: string, tone?: 'ok' | 'warn'): void;
  syncRating(r: Rating): void;
}

/** The gold button: its name, and what it starts under it. */
const mainFace = (name: string, line: string) => `<span class="mm-main-name">${icon('play')}<span>${esc(name)}</span></span><span class="mm-main-line">${esc(line)}</span>`;

export class MenuView {
  /** Open main-menu tab (kept while the player visits the profile / settings and comes back). */
  private menuTab: MenuTab = 'play';
  private menuEl: HTMLElement | null = null;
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
   *   dock        – over the painting, on a soft shade: the strip with the five modes (Play) or the ranked record
   *                 (Ranked); PLAY with the chosen mode under its name; Profile, Shop, Settings and Sound as four equal
   *                 plates (a wide screen has them on both sides of PLAY); the friends bar with the own status.
   *                 The main button never moves.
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
    const size = { width: 1672, height: 941 };
    el.dataset.civ = p.civ;
    el.dataset.theme = theme.id;
    el.dataset.tab = this.menuTab;
    el.setAttribute('style', `--mm-stone:${art('stone-tile.webp')};--hc-crown:${art('crown.webp')};--hc-laurel:url('${new URL(`${base}assets/ui/match/laurel-ring.webp`, document.baseURI).href}');--mm-grain:url('${new URL(`${base}assets/ui/match/tool-grain.webp`, document.baseURI).href}');--sw:${size.width};--sh:${size.height};${civStyle(p.civ)}`);
    const tool = (act: string, ic: IconName, label: string) => `<button class="plate mm-tool mm-${act}" data-act="${act}">${icon(ic)}<span>${esc(label)}</span></button>`;
    el.innerHTML = `
      <div class="mm-stage" aria-hidden="true">
        <div class="mm-scene">
          <img class="mm-scene-img" decoding="sync" alt="" draggable="false">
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
            <button class="mm-player" data-act="profile" aria-label="${esc(t('menu.profile'))}: ${esc(name)}"><b class="uname"><span class="mm-rosette"></span>${esc(name)}</b></button>
            ${civFlagHtml(p.civ, 'civ-flag mm-civsel')}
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
        <h2 class="mm-panel-title sr-only"></h2>
        <div class="mm-panel-body"></div>
        <nav class="mm-band" aria-label="${esc(t('menu.title'))}">
          ${tool('profile', 'user', t('menu.profile'))}
          ${online.available ? tool('shop', 'shop', t('shop.open')) : ''}
          <button class="plate gold mm-main" data-act="play"></button>
          ${tool('settings', 'settings', t('menu.settings'))}
          ${tool('sound', 'sound', t('menu.sound'))}
        </nav>
        ${online.available ? `<div class="mm-social">
          <button class="plate mm-friends" data-act="friends"><span class="mm-friends-name">${icon('users')}<span>${esc(t('friends.title'))}</span><b class="mm-count has-request" hidden></b></span><span class="mm-here"></span></button>
          <button class="mm-status" data-act="status-menu" aria-haspopup="menu" aria-expanded="false" hidden></button>
        </div>` : ''}
      </section>`;
    this.menuEl = el;
    this.paintSound();
    this.paintSocial();
    const offSocial = social.onChange(() => this.paintSocial());
    this.paintMenuTab();
    // the boards scroll sideways on narrow screens and fade on the side where more is waiting
    const scrollState = (s: HTMLElement) => {
      const max = s.scrollWidth - s.clientWidth;
      if (max <= 2) return void delete s.dataset.scroll;
      s.dataset.scroll = s.scrollLeft <= 2 ? 'start' : s.scrollLeft >= max - 2 ? 'end' : 'mid';
    };
    const watchScroll = () => el.querySelectorAll<HTMLElement>('.mm-boards').forEach((s) => {
      scrollState(s);
      if (!s.dataset.watch) {
        s.dataset.watch = '1';
        s.addEventListener('scroll', () => scrollState(s), { passive: true });
      }
    });
    requestAnimationFrame(watchScroll);
    const ro = new ResizeObserver(watchScroll);
    ro.observe(el);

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
    const offMotion = settings.onChange(() => {
      void paintMotion();
      this.paintSound();
    });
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
    // the status menu: arrows move, Escape and a tap beside it close it
    el.addEventListener('keydown', (e) => {
      const items = [...el.querySelectorAll<HTMLElement>('.mm-status-menu button')];
      if (!items.length) return;
      const d = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
      if (d) items[(items.indexOf(document.activeElement as HTMLElement) + d + items.length) % items.length].focus();
      else if (e.key === 'Escape') this.closeStatus(true);
      else return;
      e.preventDefault();
      e.stopPropagation();
    });
    el.addEventListener('focusout', (e) => {
      const to = e.relatedTarget as HTMLElement | null;
      if (to && !to.closest('.mm-social')) this.closeStatus();
    });
    el.addEventListener('click', (e) => {
      const target = e.target as HTMLElement;
      const own = target.closest<HTMLElement>('.mm-status-menu [data-status]');
      if (own) {
        this.closeStatus(true);
        void social.setStatus(own.dataset.status as OwnStatus).then((error) => error && this.host.toast(socialError(error), 'warn'));
        return;
      }
      if (this.closeStatus()) return;
      const tab = target.closest<HTMLElement>('.mm-tab');
      if (tab) return selectTab(tab.dataset.tab as MenuTab);
      const mode = target.closest<HTMLElement>('.mm-mode');
      if (mode) return this.pickMode(mode);
      const act = target.closest<HTMLElement>('[data-act]')?.dataset.act;
      if (act === 'play') this.host.startMode(this.host.playMode());
      if (act === 'find-match') this.host.findMatch();
      if (act === 'ranked-retry') this.loadRanked(true);
      if (act === 'profile') this.host.openProfile();
      if (act === 'settings') this.host.openSettings();
      if (act === 'shop') this.host.openShop();
      if (act === 'friends') this.host.openFriends();
      if (act === 'status-menu') this.openStatus();
      if (act === 'sound') {
        const on = !settings.get().soundOn;
        settings.update({ soundOn: on });
        if (on) audio.play('select');
        this.host.toast(t(on ? 'menu.soundOn' : 'menu.soundOff'));
      }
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
      offSocial();
      reduce?.removeEventListener?.('change', onReduce);
      ro.disconnect();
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
        if (b) {
          this.boards = b;
          social.takeBoards(b);
          // a place on the boards means a session: who it belongs to decides the friend list
          if (b.me && online.account === undefined) void online.checkSession();
        }
        this.paintBoards(b ? 'ready' : 'offline');
      });
  }

  private boards: Boards | null = null;

  private paintSound(): void {
    const b = this.menuEl?.querySelector<HTMLElement>('.mm-sound');
    if (!b) return;
    const on = settings.get().soundOn;
    b.innerHTML = `${icon(on ? 'sound' : 'mute')}<span>${esc(t('menu.sound'))}</span>`;
    b.setAttribute('aria-pressed', String(on));
    b.title = t(on ? 'menu.soundOn' : 'menu.soundOff');
  }

  /** The friends bar: the own status at the left, how many friends are here at the right, a number while requests
   *  wait; and the player's own rosette beside the name. A guest sees only "Friends": the screen says what to do. */
  private paintSocial(): void {
    const el = this.menuEl;
    if (!el) return;
    const bar = el.querySelector<HTMLElement>('.mm-social');
    if (bar) {
      const ready = social.state === 'ready';
      const waiting = social.requests.length;
      const here = ready && social.friends.length ? t('friends.count', { n: social.here }) : '';
      const count = bar.querySelector<HTMLElement>('.mm-count')!;
      count.hidden = !waiting;
      count.textContent = String(waiting || '');
      count.title = t('friends.requests');
      bar.querySelector('.mm-here')!.innerHTML = here ? `<i class="st-light" data-status="${social.here ? 'online' : 'offline'}"></i>${esc(here)}` : '';
      bar.querySelector('.mm-here')!.classList.toggle('is-none', !social.here);
      bar.querySelector('.mm-friends')!.setAttribute('aria-label', [t('friends.title'), here, waiting ? `${t('friends.requests')}: ${waiting}` : ''].filter(Boolean).join(', '));
      const own = bar.querySelector<HTMLElement>('.mm-status')!;
      const name = t(`friends.${social.status}`);
      own.hidden = !ready;
      own.setAttribute('aria-label', t('status.change', { status: name }));
      own.innerHTML = `<span><i class="st-light" data-status="${social.status}"></i><b>${esc(name)}</b><i class="mm-up" aria-hidden="true"></i></span>`;
      if (!ready) this.closeStatus();
    }
    const mine = social.board?.me?.fair;
    el.querySelector('.mm-rosette')!.innerHTML = rosette(online.card?.fair ?? (mine ? { score: mine.score, votes: mine.votes, place: mine.rank } : undefined));
  }

  /** Online, Busy or Offline, each with what it means, over the friends bar. */
  private openStatus(): void {
    const bar = this.menuEl?.querySelector<HTMLElement>('.mm-social');
    if (!bar) return;
    const menu = h('div', 'mm-status-menu');
    menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-label', t('status.title'));
    menu.innerHTML = OWN_STATUSES.map(
      (s) => `<button role="menuitemradio" aria-checked="${s === social.status}" tabindex="-1" data-status="${s}"><i class="st-light" data-status="${s}"></i><span><b>${esc(t(`friends.${s}`))}</b><small>${esc(t(`status.${s}.note`))}</small></span></button>`,
    ).join('');
    bar.append(menu);
    bar.querySelector('.mm-status')!.setAttribute('aria-expanded', 'true');
    menu.querySelector<HTMLElement>('[aria-checked="true"]')?.focus({ preventScroll: true });
  }

  /** True when the status menu was open. */
  private closeStatus(focus = false): boolean {
    const menu = this.menuEl?.querySelector('.mm-status-menu');
    if (!menu) return false;
    menu.remove();
    const own = this.menuEl!.querySelector<HTMLElement>('.mm-status')!;
    own.setAttribute('aria-expanded', 'false');
    if (focus) own.focus({ preventScroll: true });
    return true;
  }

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

  /** Fills the strip and the main button for the open tab. Nothing on the menu moves. */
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
      main.innerHTML = mainFace(t('menu.play'), t(`mode.line.${this.host.playMode()}`));
      body.innerHTML = `<div class="mm-modes" style="--mm-modes:${playModes().length}" role="radiogroup" aria-label="${esc(t('mode.label'))}">${playModes().map((m) => {
        const on = this.host.playMode() === m.id;
        return `<button class="mm-mode${on ? ' selected' : ''}" role="radio" aria-checked="${on}" tabindex="${on ? 0 : -1}" data-mode="${m.id}" aria-label="${esc(t(`mode.${m.id}`))}" title="${esc(t(`mode.${m.id}.desc`))}">
            ${icon(m.icon)}<span class="mm-mode-name">${esc(t(`mode.short.${m.id}`))}</span></button>`;
      }).join('')}</div>`;
      this.rankedOff?.();
      this.rankedOff = null;
    } else {
      main.dataset.act = 'find-match';
      main.innerHTML = mainFace(t('menu.findMatch'), t('menu.rankedLine'));
      body.innerHTML = '<div class="mm-rk"></div>';
      this.loadRanked();
    }
  }

  private pickMode(b: HTMLElement, focus = false): void {
    this.host.setPlayMode(b.dataset.mode as PlayMode);
    b.parentElement!.querySelectorAll<HTMLElement>('.mm-mode').forEach((o) => {
      o.classList.toggle('selected', o === b);
      o.setAttribute('aria-checked', String(o === b));
      o.tabIndex = o === b ? 0 : -1;
    });
    const line = this.menuEl?.querySelector('.mm-main-line');
    if (line) line.textContent = t(`mode.line.${this.host.playMode()}`);
    if (focus) b.focus({ preventScroll: true });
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
        if (ours && !online.account && !e.match && !e.queued) online.disconnect();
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
    const cell = (kind: string, label: string, value: string) => `<div class="mm-rk-${kind}"><dt>${esc(label)}</dt><dd>${value}</dd></div>`;
    const none = loading || !sum ? dash : '0';
    box.innerHTML = `
      <dl class="mm-rk-stats">
        ${cell('rating', t('menu.rating'), loading ? '<i class="mm-rk-wait"></i>' : esc(sum ? num(sum.rating) : dash))}
        ${cell('wins', t('menu.wins'), esc(has ? num(sum!.wins) : none))}
        ${cell('losses', t('menu.loses'), esc(has ? num(sum!.losses) : none))}
        ${cell('rate', t('menu.winRate'), esc(has ? `${sum!.winRate.toLocaleString(getLanguage())}%` : dash))}
      </dl>
      <p class="mm-rk-note" role="status">${note ? `<span>${esc(note)}${state === 'offline' ? ` <button class="mm-rk-retry" data-act="ranked-retry">${esc(t('menu.retry'))}</button>` : ''}</span>` : ''}</p>`;
  }
}
