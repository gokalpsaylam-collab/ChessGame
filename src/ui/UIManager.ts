/**
 * UI Manager – screens (main menu, setup, game, settings) and modals
 * (promotion, game over, confirm). Talks to GameManager through its public
 * API and events only. All markup is built from a small component kit
 * (button / panel / medallion / icon) so the look stays consistent.
 */
import type { Color, GameOverReason, MoveResult, PieceType, PromotionPiece, Square } from '../core/ChessEngine';
import { STARTING_FEN } from '../core/ChessEngine';
import { openingName, openingOf, type Opening } from '../core/openings';
import { materialAt } from '../core/material';
import { AnalysisPanel } from './AnalysisView';
import { AccountView, type AccountTab } from './AccountView';
import { GameManager, type GameConfig, type GameEvent, type GameResult } from '../game/GameManager';
import type { MatchController } from '../game/MatchController';
import { online, type MatchView, type PlayerInfo, type Rating } from '../online/OnlineClient';
import { QUICK_PHRASES, PHRASE_GAP_MS, aiAnswer, isQuickPhrase, type AiAnswer, type QuickPhrase } from '../online/phrases';
import { social } from '../online/social';
import { FriendsView } from './FriendsView';
import { face, playerCard, rateBox, rosette, socialError } from './social';
import { keepScroll, readScroll } from './keepScroll';
import { OnlineMatch, type OnlineNotice, type WatchCommand } from '../online/OnlineMatch';
import { LobbyView, webLink, type LobbyKind } from './LobbyView';
import { MenuView, playModes, type PlayMode } from './MenuView';
import { settingsScreen } from './SettingsView';
import { lessonDoneWindow, nextPuzzle, puzzleDoneWindow, puzzleTask, tutorialWindow, type TutorialTab } from './TutorialView';
import { rewardHtml } from './rewards';
import { parsePosition } from '../core/positionInput';
import { explainHint, explainIllegal } from '../core/explain';
import { hintText, illegalText } from '../i18n/explainText';
import { AI_LEVELS, TIER_LEVEL, isAiLevel, tierOf, type AiLevel, type Difficulty } from '../ai/AIController';
import { clearSavedGame, loadSavedGame, storeSavedGame, type SavedGame, type SavedMode } from '../game/savedGame';
import { BoardController, DEFAULT_BOARD_THEME } from '../board/BoardController';
import { pieceTitle } from '../board/PieceController';
import { civilizations, type CivilizationId } from '../civ/CivilizationManager';
import { assets } from '../assets/AssetManager';
import { audio } from '../audio/AudioManager';
import { watchScrollEdges } from './scrollFade';
import { voice, CIV_VOICES, primeSpeech } from '../audio/voice';
import { DEFAULT_SETTINGS, musicLevel, settings } from '../settings/SettingsManager';
import { getLanguage, t } from '../i18n/i18n';
import { icon } from './icons';
import { h, esc, btn, iconBtn, sceneVar, bannerImg, heading, civStyle, ringPortrait, wornFrame } from './kit';
import { ProfileView, type ProfileTab } from './ProfileView';
import { SetupView } from './SetupView';
import { cloud } from '../online/cloudSync';
import { ShopView } from './ShopView';
import { WelcomeView } from './WelcomeView';
import { providerName } from './signIn';
import { installUiArt, appBar, windowHead, footBar, plate, toolButton } from './window';
import { profiles, cleanUsername, civRank } from '../profile/ProfileStore';
import { exitApp } from '../platform/native';
import { rankInsignia } from './ranks';
import { AVATARS, TITLES, findById } from '../profile/catalog';
import { boardLook } from '../profile/boardLook';
import { isCivSet, pieceAsset, preloadPieceSets, ROLE, type PieceStyle } from '../board/pieceArt';
import { hallBackdrop, lookCivs, pieceSetName, pieceStyle } from '../profile/looks';
import { LESSONS, lessonById, type Lesson } from '../progress/lessons';
import { dailyPuzzle, dayNumber, puzzleAccepts, puzzleById, puzzleDone, puzzleReply, puzzleSide, solverMoves, type Puzzle } from '../progress/puzzles';
import { recordPuzzleSolve } from '../progress/puzzleProgress';
import { moveStats, nextUnlock, recordOf, type Report, type ResultEvent } from '../progress/progress';
import { rankedEvent } from '../progress/matchEvents';
import { tierFor as tierMmr, type CosmeticCategory } from '../core/balance';

type ScreenId = 'menu' | 'welcome' | 'setup' | 'game' | 'settings' | 'profile' | 'onboarding' | 'lobby' | 'account' | 'shop' | 'friends';
/** Same-device clock choices (minutes + increment seconds); null = no clock. */
/** Clock choices of a local game (same device or against the computer): none, 5+0, 10+5. */
const CLOCKS: ({ minutes: number; increment: number } | null)[] = [null, { minutes: 5, increment: 0 }, { minutes: 10, increment: 5 }];
/** The computer's level and the clock chosen last (kept for the next visit). */
const SETUP_KEY = 'cc.aiSetup';
const MODE_KEY = 'cc.playMode';
/** Set once this browser has a guest session on the game server (so a refresh can reconnect). */
const ONLINE_KEY = 'cc.online';

const newId = (): string => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`);

const CAPTURE_ORDER: PieceType[] = ['q', 'r', 'b', 'n', 'p'];
const DIFFICULTIES: Difficulty[] = ['easy', 'normal', 'hard'];
/** The AI commander's rank on its banner, by difficulty. */
const AI_RANK: Record<Difficulty, string> = { easy: 'tactician', normal: 'regent', hard: 'sovereign' };
/** The cloaks draped around the match, by the host's civilization. */
/** Tone of the worn warrior cloaks behind the banners, by the host's civilization (one geometry, four dyes). */
const MATCH_CLOAK: Record<CivilizationId, string> = { japanese: 'navy', roman: 'charcoal', turkish: 'crimson', egyptian: 'teal' };

const art = (path: string) => (import.meta.env?.BASE_URL ?? './') + 'assets/' + path;
/** Held so that the browser keeps the pictures (preloadMatchArt). */
let matchArt: HTMLImageElement[] = [];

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
  private setup: GameConfig = { playerCiv: 'turkish', aiCiv: 'roman', playerColor: 'w', difficulty: 'normal', level: 5 };
  private gameEls: Record<string, HTMLElement> = {};
  private modal: HTMLElement | null = null;
  /** What a click beside the open window (or Escape) does; null: the window must be answered. */
  private dismiss: (() => void) | null = null;
  private screenCleanup: (() => void) | null = null;
  /** Notified on every screen change (e.g. to dim the throne hall). */
  onScreen: (id: ScreenId) => void = () => undefined;
  /** The controller of the match on screen: the local AI game / training, or an online match. */
  private game: MatchController;
  /** Mode chosen on the main menu (PLAY starts it). */
  private playMode: PlayMode = 'local';
  /** The main menu (kept: its open tab and ranked state last across visits). */
  private menu = new MenuView({
    playMode: () => this.playMode,
    setPlayMode: (m) => this.setPlayMode(m),
    startMode: (m) => this.startMode(m),
    findMatch: () => this.openLobby('queue', true),
    openProfile: () => this.openProfile('profile'),
    openSettings: () => this.show('settings'),
    openShop: () => this.openShop('menu'),
    openFriends: () => this.show('friends'),
    showMenu: () => this.show('menu'),
    toast: (m, tone) => this.toast(m, tone),
    syncRating: (r) => this.syncRating(r),
  });
  /** What the match screen is running right now. */
  private matchMode: 'local' | 'training' | 'online' | 'lesson' | 'hotseat' = 'local';
  /** Same-device game: clock choice (index into CLOCKS). */
  private hotseatClock = 0;
  /** Against the computer: clock choice (index into CLOCKS). */
  private aiClock = 0;
  /** The local game about to start has a clock (the screen is drawn before the game takes its config). */
  private startingClock: boolean | null = null;
  /** The time control of the game being opened (the header names it before the game has started). */
  private startingTc: { minutes: number; increment: number } | null = null;
  /** The lesson on the board, its mistakes and the id of this attempt (one reward per attempt id). */
  private lesson: Lesson | null = null;
  private lessonMistakes = 0;
  private lessonRun = '';
  /** The day number while the open puzzle is that day's puzzle of the day. */
  private puzzleDaily: number | null = null;
  /** A puzzle on the board (played like a lesson: lesson mode, no clock, no save). */
  private puzzle: Puzzle | null = null;
  /** The Tutorial window's tab. */
  private tutorialTab: TutorialTab = 'lessons';
  /** Where its list stood when a lesson was opened from it. */
  private tutorialPlace: { tab: TutorialTab; put: (root: ParentNode) => void } | null = null;
  /** Unique id of the local game on the board (Single / same device): its result is applied once. */
  private resultId = '';
  /** What the last finished lesson or match earned (shown in its result window). */
  private lastReport: Report | null = null;
  private analysis = new AnalysisPanel();
  private lastReportFor = '';
  private onlineMatch: OnlineMatch | null = null;
  private lobbyKind: LobbyKind = 'friend';
  private lobbyAutoSearch = false;
  private joinCode: string | undefined;
  /** Training start position (FEN or PGN text as typed) and its parse error, if any. */
  private trainingText = '';
  private trainingError = '';

  constructor(root: HTMLElement, private local: GameManager) {
    this.app = root;
    this.game = local;
    try {
      const m = localStorage.getItem(MODE_KEY) as PlayMode | null;
      if (m && playModes().some((x) => x.id === m)) this.playMode = m;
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
    this.board.pieces.setCivResolver(() => this.pieceStyle());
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
    watchScrollEdges(root);
    this.loadAiSetup();
    // Audio may only start in a user gesture (on phones: the end of a touch), and resumes after a phone suspends it.
    audio.listen();
    window.addEventListener('click', primeSpeech, { capture: true, once: true });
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
      // ranked rewards come only from the server's final record, once per match id
      if ((e.type === 'state' || e.type === 'welcome') && e.match) this.applyRanked(e.match);
      if (e.type === 'welcome' && e.rating) this.syncRating(e.rating);
      if (e.type === 'state' && e.match.role === 'spectator') this.onSpectatorState(e.match);
      // signed in on this device: the account's name becomes the profile's (the rest of the look stays the device's)
      if (e.type === 'account' && e.account) this.playedOnline();
      if (e.type === 'account' && e.name) {
        const cur = profiles.get();
        if (cleanUsername(e.name) && cleanUsername(e.name) !== cleanUsername(cur.username)) profiles.save({ ...profiles.draft(), username: cleanUsername(e.name) });
      }
      if (e.type === 'account') this.profileView?.accountChanged();
    });
    cloud.onLoadFailed = () => this.toast(t('account.loadLater'));
    cloud.onNameGiven = (name) => {
      this.toast(t('account.nameGiven', { name }));
      this.profileView?.nameGiven();
    };
    // everybody starts anew (the server's players were reset): this device begins at the entry screen again
    cloud.onStartedOver = () => {
      this.closeModal();
      this.show(this.homeScreen());
      this.toast(t('account.startedOver'));
    };
    // friends: the list, presence, a friend's call to a game
    social.onRequest = (from) => this.friendToast(t('friends.wantsToast', { name: from.name }));
    social.onWaiting = (list) => this.screen === 'menu' && this.friendToast(list.length === 1 ? t('friends.wantsToast', { name: list[0].name }) : t('friends.waitingToast', { n: list.length }));
    social.onAccepted = (who) => this.friendToast(t('friends.acceptedToast', { name: who.name }));
    social.start();
    window.setInterval(() => this.tickSocial(), 1000);
    // cosmetics opened earlier (e.g. on another visit) whose notice was not shown yet
    queueMicrotask(() => this.unlockNotice([]));
  }

  private onGameEvent(e: GameEvent): void {
      if (e.type === 'turn' && this.matchMode === 'online') this.refreshRematch();
      if (e.type === 'move') this.onMove(e.move, e.by);
      else if (e.type === 'turn') this.refreshGameInfo();
      else if (e.type === 'over') this.onGameOver(e.result);
      else if (e.type === 'reset') {
        this.analysis.reset();
        this.resultId = newId();
        this.onReset();
        audio.play('gameStart');
      }
      else if (e.type === 'sync') this.onSync();
      // the unfinished local game is kept after every change; a finished one is let go
      if (this.game === this.local) {
        if (e.type === 'over') clearSavedGame();
        else if (e.type === 'move' || e.type === 'sync' || e.type === 'reset') this.saveLocalGame();
      }
  }

  private setupName: string | undefined;

  start(): void {
    // a share link opened while the app is already running
    window.addEventListener('hashchange', () => this.takeJoinLink());
    if (this.takeJoinLink()) return;
    this.show(this.homeScreen());
    if (profiles.isOnboarded()) this.offerLocalResume();
    this.resumeOnline();
    // the clocks are saved when the page is hidden or closed, too
    const keep = () => this.screen === 'game' && this.saveLocalGame();
    window.addEventListener('pagehide', keep);
    document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && keep());
  }

  /** The main menu; before there is a profile, how to enter (account or guest) – or the profile form alone where there is no game server. */
  private homeScreen(): ScreenId {
    return profiles.isOnboarded() ? 'menu' : online.available ? 'welcome' : 'onboarding';
  }

  private welcomeScreen(): HTMLElement {
    const view = new WelcomeView({
      client: online,
      profile: (name) => {
        this.setupName = name;
        this.show('onboarding');
      },
      menu: () => this.show('menu'),
      toast: (m) => this.toast(m),
    });
    this.screenCleanup = () => view.dispose();
    return view.render();
  }

  /** A share link (#join=CODE) opens the friend lobby and joins right away; the code leaves the address bar. */
  private takeJoinLink(): boolean {
    // without a game server (a static web copy) an invite or watch link has nothing to open
    if (!online.available && /^#(join|watch)=/.test(location.hash)) {
      history.replaceState(null, '', location.pathname + location.search);
      return false;
    }
    const w = /^#watch=([A-Za-z0-9-]{4,16})$/.exec(location.hash);
    if (w) {
      // a watch link (#watch=CODE): the game opens read-only, a few seconds behind
      history.replaceState(null, '', location.pathname + location.search);
      if (!this.app.firstElementChild) this.show(this.homeScreen());
      void this.startWatching(w[1]);
      return true;
    }
    const m = /^#join=([A-Za-z0-9-]{4,16})$/.exec(location.hash);
    if (!m) return false;
    history.replaceState(null, '', location.pathname + location.search);
    if (this.screen === 'game' && this.onlineMatch && !this.onlineMatch.gameResult && !this.onlineMatch.spectating) return true; // finish the running game first
    if (this.onlineMatch?.spectating) this.stopWatching();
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
          // a signed-in player stays connected: friends see them and can call them to a game
          if (online.account && e.type === 'welcome') return;
          if (this.screen !== 'lobby' && !this.onlineMatch) online.disconnect();
        } else if (e.type === 'welcome') off();
      }
    });
    void online.connect(cleanUsername(p.username) || t('game.you'), p.civ, p.avatarId);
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
    if (m === 'lesson') return this.lessonPicker();
    if (m === 'friend') return this.openLobby('friend');
    this.matchMode = m;
    // the engine loads in its Web Worker as soon as the computer-opponent setup opens
    this.local.preloadAI();
    this.show('setup');
  }

  private openLobby(kind: LobbyKind, autoSearch = false): void {
    if (this.onlineMatch?.spectating) this.stopWatching();
    if (this.onlineMatch && !this.onlineMatch.gameResult) return this.enterOnline(this.onlineMatch.view);
    this.lobbyKind = kind;
    this.lobbyAutoSearch = autoSearch && kind === 'queue';
    this.show('lobby');
  }

  /** From now on this browser reconnects to the game server by itself (a running game, a signed-in player's friends). */
  private playedOnline(): void {
    try {
      localStorage.setItem(ONLINE_KEY, '1');
    } catch {
      /* resume after refresh needs storage */
    }
  }

  // ───────── friends ─────────
  /** The friend the next room is for. */
  private invited: PlayerInfo | undefined;

  private friendsScreen(): HTMLElement {
    const p = profiles.get();
    void online.ensureSession(cleanUsername(p.username) || t('game.you'), p.civ, p.avatarId).then((ok) => {
      if (!ok && social.state === 'loading') void social.refresh();
    });
    const view = new FriendsView({
      toast: (m, tone) => this.toast(m, tone),
      confirm: (m) => this.confirm(m),
      openModal: (c, onBackdrop) => this.openModal(c, onBackdrop),
      closeModal: () => this.closeModal(),
      menu: () => this.show('menu'),
      account: () => this.openAccount('account'),
      watch: (f) => void this.watch({ type: 'friend.watch', playerId: f.id }),
      invite: (f) => {
        this.invited = f;
        this.openLobby('friend');
      },
    });
    this.screenCleanup = () => view.dispose();
    return view.render();
  }

  /** Every second: the list is read again now and then, and a friend's call waits for a free moment. */
  private tickSocial(): void {
    social.poll(this.screen);
    if (!social.hasCall || this.modal || document.querySelector('.intro') || (this.onlineMatch && !this.onlineMatch.spectating && !this.onlineMatch.gameResult)) return;
    const call = social.takeCall();
    if (!call) return;
    audio.play('gameStart');
    const el = h('div', 'friend-call', `${face(call.from)}<h2 class="uname">${rosette(call.from.fair)}${esc(call.from.name)}</h2><p>${esc(t('friends.call', { tc: call.tc }))}</p>
      <div class="modal-buttons">${plate(t('friends.callNo'), { act: 'no' })}${plate(t('friends.callJoin'), { act: 'join-friend', gold: true, icon: 'swords' })}</div>`);
    el.querySelector('[data-act="no"]')!.addEventListener('click', () => this.closeModal());
    el.querySelector('[data-act="join-friend"]')!.addEventListener('click', () => {
      this.closeModal();
      void online.send({ type: 'friend.join', matchId: call.matchId }).catch(() => null).then((ack) => {
        if (!ack?.ok) return this.toast(socialError(ack?.error ?? 'offline'), 'warn');
        // the lobby asks the server for the room
        if (this.screen === 'lobby') return;
        this.openLobby('friend');
      });
    });
    this.openModal(el, () => this.closeModal());
  }

  private lobbyScreen(): HTMLElement {
    const p = profiles.get();
    this.playedOnline();
    const invited = this.invited;
    this.invited = undefined;
    const view = new LobbyView({
      ...(invited ? { invited } : {}),
      client: online,
      kind: this.lobbyKind,
      name: cleanUsername(p.username) || t('game.you'),
      civ: p.civ,
      avatar: p.avatarId,
      joinCode: this.joinCode,
      autoSearch: this.lobbyAutoSearch,
      play: (v) => this.enterOnline(v),
      watch: (code) => void this.startWatching(code),
      menu: () => this.show(this.homeScreen()),
      account: () => this.openAccount('account'),
      toast: (m) => this.toast(m),
    });
    this.joinCode = undefined;
    this.lobbyAutoSearch = false;
    this.screenCleanup = () => view.dispose();
    return view.render();
  }

  private accountTab: AccountTab = 'account';

  /** The account window: sign-in / sign-up, the online game archive, blocked players. */
  private openAccount(tab: AccountTab = 'account', reportMatch: string | null = null): void {
    this.accountTab = tab;
    this.accountReport = reportMatch;
    this.show('account');
  }
  private accountReport: string | null = null;

  private accountScreen(): HTMLElement {
    const p = profiles.get();
    const view = new AccountView({
      client: online,
      name: cleanUsername(p.username) || t('game.you'),
      civ: p.civ,
      avatar: p.avatarId,
      tab: this.accountTab,
      ...(this.accountReport ? { reportMatch: this.accountReport } : {}),
      pieceStyle: () => this.pieceStyle(),
      boardId: p.look.board,
      toast: (m) => this.toast(m),
      confirm: (m) => this.confirm(m),
      openModal: (c, onBackdrop, cls) => this.openModal(c, onBackdrop, cls),
      closeModal: () => this.closeModal(),
      menu: () => this.show(this.previousScreen === 'profile' || this.previousScreen === 'friends' ? this.previousScreen : 'menu'),
    });
    this.accountReport = null;
    this.screenCleanup = () => view.dispose();
    return view.render();
  }

  private shopScreen(): HTMLElement {
    const view = new ShopView({
      client: online,
      toast: (m) => this.toast(m),
      confirm: (m) => this.confirm(m),
      account: () => this.openAccount('account'),
      back: () => this.show(this.shopFrom),
      menu: () => this.show('menu'),
      changed: () => {
        this.setup.playerCiv = profiles.get().civ;
      },
    });
    this.screenCleanup = () => view.dispose();
    return view.render();
  }
  /** Where the shop's way back leads (the screen it was opened from). */
  private shopFrom: 'menu' | 'profile' = 'menu';
  private openShop(from: 'menu' | 'profile'): void {
    this.shopFrom = from;
    this.show('shop');
  }

  /** Opens the match screen on an online match (from the lobby, a reconnect or a rematch). */
  private enterOnline(v: MatchView, watching: WatchCommand | null = null): void {
    if (this.onlineMatch?.id !== v.id) {
      this.onlineMatch?.dispose();
      const match = new OnlineMatch(online, v, watching ?? (v.role === 'spectator' ? this.onlineMatch?.watching ?? null : null));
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
    const civOf = (p: { civ: string } | null | undefined, fallback: CivilizationId) => (civIds.includes(p?.civ as CivilizationId) ? p!.civ : fallback) as CivilizationId;
    const oppCiv = civOf(opp, 'roman');
    // a spectator sees white at the bottom, each side under its own player's banner
    const ownCiv = match.spectating ? civOf(match.seat('w'), 'turkish') : profiles.get().civ;
    this.setup = { ...this.setup, playerCiv: ownCiv, aiCiv: oppCiv, playerColor: match.playerColor };
    this.lesson = null;
    this.puzzle = null;
    this.flipped = false;
    this.board.setOrientation(match.playerColor);
    this.show('game');
    this.onReset();
    if (match.gameResult) setTimeout(() => this.resultDialog(match.gameResult!), 100);
    else audio.play('gameStart');
  }

  // ───────── spectators ─────────
  /** What was asked to be watched, until the first (delayed) picture of that match arrives. */
  private watchPending: { cmd: WatchCommand; matchId: string | null } | null = null;
  /** The abandon countdown on screen (seconds), so the banner is redrawn only when it changes. */
  private claimShown: number | null = null;

  /** Watching someone else's game (the online match on screen has no seat). */
  private get spectating(): boolean {
    return this.matchMode === 'online' && !!this.onlineMatch?.spectating;
  }

  /** Asks the server to watch the game with this code; the game opens with its first picture. */
  private startWatching(raw: string): Promise<void> {
    return this.watch({ type: 'match.watch', code: raw.toUpperCase().replace(/[^A-Z0-9]/g, '') });
  }

  /** Watches by code or a friend's running game. */
  private async watch(cmd: WatchCommand): Promise<void> {
    if (this.onlineMatch && !this.onlineMatch.spectating && !this.onlineMatch.gameResult) return this.toast(t('watch.err.already_in_match'), 'warn');
    if (this.onlineMatch?.spectating) this.stopWatching();
    const p = profiles.get();
    this.playedOnline();
    this.watchPending = { cmd, matchId: null };
    if (!(await online.connect(cleanUsername(p.username) || t('game.you'), p.civ, p.avatarId))) {
      this.watchPending = null;
      return this.toast(t('watch.err.offline'), 'warn');
    }
    const ack = await online.send(cmd).catch(() => null);
    if (!ack?.ok) {
      this.watchPending = null;
      if (ack?.error === 'friend_not_playing') {
        void social.refresh();
        return this.toast(socialError(ack.error), 'warn');
      }
      const known = ['watch_invalid', 'watch_closed', 'watch_full', 'watch_own_match', 'already_in_match', 'rate_limited', 'invalid_field'];
      const err = ack?.error === 'invalid_field' ? 'watch_invalid' : ack?.error;
      return this.toast(t(err && known.includes(err) ? `watch.err.${err}` : 'watch.err.other'), 'warn');
    }
    if (this.watchPending?.cmd === cmd) this.watchPending.matchId = ack.watching ?? null;
    this.toast(t('watch.opening', { s: Math.round((ack.delayMs ?? 3000) / 1000) }));
  }

  /** A spectator's picture: the first one opens the game; one of another match is the players' rematch. */
  private onSpectatorState(v: MatchView): void {
    const w = this.watchPending;
    if (w && w.matchId === v.id) {
      this.watchPending = null;
      this.closeModal();
      return this.enterOnline(v, w.cmd);
    }
    const om = this.onlineMatch;
    if (om?.spectating && om.id !== v.id && this.screen === 'game') {
      this.closeModal();
      this.toast(t('watch.rematch'));
      this.enterOnline(v);
    }
  }

  /** Stops watching: the server is told, the match is let go. */
  private stopWatching(): void {
    const om = this.onlineMatch;
    if (!om?.spectating) return;
    om.unwatch();
    om.dispose();
    this.onlineMatch = null;
    if (this.game === om) this.game = this.local;
  }

  /** Players: copy the link spectators open (or the bare code where there is no web address). */
  private async copyWatchLink(): Promise<void> {
    const code = this.onlineMatch?.view.watch?.code;
    if (!code) return;
    const pretty = `${code.slice(0, 5)}-${code.slice(5)}`;
    const link = webLink(`watch=${code}`);
    try {
      await navigator.clipboard.writeText(link || pretty);
      this.toast(t(link ? 'watch.linkCopied' : 'watch.codeCopied', { code: pretty }));
    } catch {
      this.toast(t('watch.codeIs', { code: pretty }));
    }
  }

  /** A live online game exists (e.g. after a refresh): take the player back to it. */
  private offerResume(v: MatchView): void {
    if (this.screen === 'game' && this.matchMode !== 'online' && this.game.gameResult === null && this.game.engine.history().length) {
      this.toast(t('net.resumeLater'));
      return;
    }
    this.enterOnline(v);
  }

  // ───────── quick phrases ─────────
  private bubbleTimers: Record<string, number> = {};
  private phraseTimer = 0;
  private aiAnswerTimer = 0;

  /** Playing against the computer (not a lesson, not two people on one device). */
  private get vsAi(): boolean {
    return this.matchMode === 'local' || this.matchMode === 'training';
  }

  /** Sends a quick phrase; the picker's items wait out the gap between two phrases. */
  private sayPhrase(p: QuickPhrase): void {
    const om = this.onlineMatch;
    let wait = PHRASE_GAP_MS;
    if (this.vsAi) {
      // the computer takes a moment, then answers; a newer phrase replaces an answer still to come
      clearTimeout(this.aiAnswerTimer);
      const over = this.game.gameResult;
      const answer = aiAnswer(p, !!over, !!over && over.winner !== null && over.winner !== this.setup.playerColor);
      this.aiAnswerTimer = window.setTimeout(() => settings.get().opponentPhrases && this.showBubble('ai', answer), 1100);
    } else {
      if (!om || this.matchMode !== 'online' || !om.say(p)) return;
      wait = om.phraseReadyAt - performance.now();
    }
    this.showBubble('player', p);
    const opts = document.querySelectorAll<HTMLButtonElement>('.phrase-opt');
    opts.forEach((b) => (b.disabled = true));
    clearTimeout(this.phraseTimer);
    this.phraseTimer = window.setTimeout(() => opts.forEach((b) => (b.disabled = false)), Math.max(0, wait));
  }

  /** A phrase in a speech bubble out of that side's portrait, for four seconds (the text in this game's own language). */
  private showBubble(who: 'ai' | 'player', p: AiAnswer): void {
    if (this.screen !== 'game') return;
    const el = document.querySelector<HTMLElement>(`[data-role="bubble-${who}"]`);
    if (!el) return;
    el.textContent = t(`phrase.${p}`);
    el.dataset.phrase = p;
    el.hidden = false;
    el.classList.remove('is-in');
    void el.offsetWidth; // restart the pop-in
    el.classList.add('is-in');
    clearTimeout(this.bubbleTimers[who]);
    this.bubbleTimers[who] = window.setTimeout(() => (el.hidden = true), 4000);
  }

  private clearBubbles(): void {
    Object.values(this.bubbleTimers).forEach((id) => clearTimeout(id));
    this.bubbleTimers = {};
    clearTimeout(this.phraseTimer);
    clearTimeout(this.aiAnswerTimer);
  }

  private onOnlineNotice(n: OnlineNotice): void {
    if (n.type === 'rejected') {
      const known = ['stale_version', 'not_your_turn', 'illegal_move', 'time_expired', 'timeout', 'rate_limited', 'not_active', 'promotion_required', 'claim_too_early', 'opponent_online'];
      this.toast(t(known.includes(n.error) ? `net.rejected.${n.error}` : 'net.rejected.other'), 'warn');
      audio.play('illegal');
    }
    if (n.type === 'drawDeclined') this.toast(t('online.drawDeclined'), 'warn');
    if (n.type === 'phrase') {
      if (settings.get().opponentPhrases) this.showBubble('ai', n.phrase);
      return;
    }
    if (n.type === 'watchEnd') {
      this.stopWatching();
      this.closeModal();
      if (this.screen === 'game') this.show('menu');
      this.toast(t('watch.closed'), 'warn');
      return;
    }
    // spectators follow a rematch from the server's own push (they cannot sync a match they sit out)
    if (n.type === 'next' && this.onlineMatch && this.screen === 'game' && !this.onlineMatch.spectating) {
      const next = n.matchId;
      if (next !== this.onlineMatch.id) void online.send({ type: 'match.sync', matchId: next }).then((a) => a.ok && a.match && this.enterOnline(a.match)).catch(() => undefined);
    }
    this.refreshOnline();
  }

  private profileView: ProfileView | null = null;
  private profileTab: ProfileTab = 'profile';
  /** Collection tab to open on (the category an unlock notice announced). */
  private profileColCat: CosmeticCategory | undefined;

  /** Profile cosmetics → the next match (civilization) and the board material. */
  private applyProfile(): void {
    const p = profiles.get();
    if (this.screen !== 'game') {
      this.setup.playerCiv = p.civ;
      if (this.setup.aiCiv === p.civ) this.setup.aiCiv = civilizations.all().find((c) => c.id !== p.civ)!.id;
    }
    this.board.setLook(boardLook(p.look.board));
    preloadPieceSets([pieceStyle(p.look)]);
  }

  private openProfile(tab: ProfileTab = 'profile', colCat?: CosmeticCategory): void {
    this.profileTab = tab;
    this.profileColCat = colCat;
    this.show('profile');
  }

  /** News about friends: on the menu and in the shop their button leads to the list. */
  private friendToast(message: string): void {
    this.toast(message, 'ok', this.screen !== 'menu' && this.screen !== 'shop' ? undefined : { label: t('friends.show'), run: () => (this.closeModal(), this.show('friends')) });
  }

  /** A short message under the top edge; it lets taps through, only its own button (if any) takes them. */
  private toast(message: string, tone: 'ok' | 'warn' = 'ok', act?: { label: string; run: () => void }): void {
    const el = h('div', `toast toast-${tone}`, `${icon(tone === 'warn' ? 'shield' : 'check')}<span>${esc(message)}</span>`);
    el.setAttribute('role', 'status');
    if (act) {
      const b = h('button', 'toast-act', esc(act.label)) as HTMLButtonElement;
      b.addEventListener('click', () => {
        el.remove();
        act.run();
      });
      el.append(b);
    }
    let stack = document.querySelector('.toasts');
    if (!stack) document.body.append((stack = h('div', 'toasts')));
    stack.append(el);
    const stay = act ? 6000 : 1800;
    setTimeout(() => el.classList.add('out'), stay);
    setTimeout(() => el.remove(), stay + 500);
  }

  /** The piece set both sides are drawn with: the profile's choice (a starter set or a civilization). */
  private pieceStyle(): PieceStyle {
    return pieceStyle(profiles.get().look);
  }

  // ───────────────────────── modes: lessons and VS ─────────────────────────

  /** Tutorial: the lessons and puzzles window. */
  private lessonPicker(tab = this.tutorialTab): void {
    this.tutorialTab = tab;
    const start = (go: () => void) => {
      this.tutorialPlace = { tab: this.tutorialTab, put: readScroll(content) };
      this.closeModal();
      go();
    };
    const content: HTMLElement = tutorialWindow(tab, {
      tab: (x) => (this.tutorialTab = x),
      lesson: (id) => start(() => void this.startLesson(id)),
      puzzle: (id, daily) => start(() => void this.startPuzzle(id, daily)),
      close: () => this.closeModal(),
    });
    this.openModal(content, () => this.closeModal());
    // back from a lesson: the list stands where it was left
    if (this.tutorialPlace?.tab === tab) this.tutorialPlace.put(content);
    this.tutorialPlace = null;
  }

  /** Opens a puzzle: the solver's side only, each right move answered by the defender's scripted reply. */
  private async startPuzzle(id: string, daily = false): Promise<void> {
    const p = puzzleById(id);
    if (!p) return;
    // the daily flag only holds while that puzzle is still today's one
    this.puzzleDaily = daily && dailyPuzzle().id === p.id ? dayNumber() : null;
    this.lessonRun = `puzzle:${p.id}:${newId()}`;
    const side = puzzleSide(p);
    this.lesson = null;
    this.puzzle = p;
    this.lessonMistakes = 0;
    this.matchMode = 'lesson';
    this.setup = { ...this.setup, playerColor: side };
    this.game = this.local;
    this.local.onRejected = () => this.onLessonMiss();
    this.board.setOrientation(side);
    this.show('game');
    const played = () => this.local.engine.history().map((m) => m.lan);
    await this.local.start({
      ...this.setup,
      playerColor: side,
      startFen: p.fen,
      opponent: 'none',
      accept: (uci) => puzzleAccepts(p, played(), uci),
      reply: (moves) => puzzleReply(p, moves),
    });
  }

  /** The puzzle's last move was found: record it and show the solved window. */
  private completePuzzle(p: Puzzle): void {
    const clean = this.lessonMistakes === 0;
    recordPuzzleSolve(p.id, clean);
    const daily = this.puzzleDaily !== null && dailyPuzzle(this.puzzleDaily).id === p.id;
    const report = profiles.applyResult({ kind: 'puzzle', id: this.lessonRun, puzzleId: p.id, puzzleKind: p.kind, clean, ...(daily ? { daily: this.puzzleDaily! } : {}) });
    const streak = profiles.get().progress.counters['puzzles.dailyStreak'] ?? 0;
    const rewards = rewardHtml(report, 'puzzle', daily && !report.duplicate ? t('reward.streak', { n: streak }) : undefined);
    audio.play('victory');
    setTimeout(() => {
      if (this.screen !== 'game' || this.puzzle !== p) return;
      const next = nextPuzzle(p);
      const content = puzzleDoneWindow(p, this.lessonMistakes, daily, rewards, (act) => {
        this.closeModal();
        if (act === 'next' && next) void this.startPuzzle(next.id);
        if (act === 'replay') void this.startPuzzle(p.id);
        if (act === 'list') {
          this.show('menu');
          this.lessonPicker('puzzles');
        }
        if (act === 'menu') this.show('menu');
      });
      this.openModal(content, undefined, 'cinematic');
    }, settings.get().animations ? 700 : 150);
  }

  /** Opens a lesson: its position on the board, the task in the status, the learner's side only. */
  private async startLesson(id: string): Promise<void> {
    const l = lessonById(id);
    if (!l) return;
    this.lesson = l;
    this.puzzle = null;
    this.lessonMistakes = 0;
    this.lessonRun = `lesson:${l.id}:${newId()}`;
    this.matchMode = 'lesson';
    this.setup = { ...this.setup, playerColor: l.side };
    this.game = this.local;
    this.local.onRejected = () => this.onLessonMiss();
    this.board.setOrientation(l.side);
    this.show('game');
    await this.local.start({ ...this.setup, playerColor: l.side, startFen: l.fen, opponent: 'none', accept: (uci) => l.answers.includes(uci) });
  }

  /** A legal move that is not the lesson's answer: refused, counted, and the hint shown. */
  private onLessonMiss(): void {
    const l = this.lesson;
    if (!l && !this.puzzle) return;
    this.lessonMistakes++;
    audio.play('illegal');
    const lang = getLanguage() === 'tr' ? 'tr' : 'en';
    this.setCaption('refused', `<b>${esc(t('lesson.notYet'))}</b> ${esc(l ? l.hint[lang] : t('puzzle.tryAgain'))}`);
    clearTimeout(this.captionTimer);
    this.captionTimer = window.setTimeout(() => this.clearCaption(), 4200);
  }

  /** The lesson's answer was played: apply the result (once per attempt) and show the completion window. */
  private completeLesson(): void {
    const l = this.lesson;
    if (!l || this.matchMode !== 'lesson') return;
    const report = profiles.applyResult({ kind: 'lesson', id: this.lessonRun, lessonId: l.id, mistakes: this.lessonMistakes });
    this.lastReport = report;
    this.lastReportFor = this.lessonRun;
    audio.play('victory');
    setTimeout(() => this.lessonDialog(l, report), settings.get().animations ? 600 : 100);
  }

  private lessonDialog(l: Lesson, report: Report): void {
    if (this.screen !== 'game' || this.lesson !== l) return;
    const next = LESSONS[LESSONS.indexOf(l) + 1];
    const content = lessonDoneWindow(l, this.lessonMistakes, rewardHtml(report, 'tutorial'), (act) => {
      this.closeModal();
      if (act === 'next' && next) void this.startLesson(next.id);
      if (act === 'replay') void this.startLesson(l.id);
      if (act === 'list') {
        this.show('menu');
        this.lessonPicker('lessons');
      }
      if (act === 'menu') this.show('menu');
    });
    this.openModal(content, undefined, 'cinematic');
    this.unlockNotice(report.unlocked);
  }

  /** Shows the "unlocked" window for categories opened by MMR whose notice was not shown yet. */
  private unlockNotice(fresh: CosmeticCategory[]): void {
    const p = profiles.get().progress;
    const peak = p.rating?.peak ?? 0;
    const open = (['board', 'hall', 'pieces'] as CosmeticCategory[]).filter((c) => !p.unlocksSeen.includes(c) && (fresh.includes(c) || peak >= tierMmr(c)));
    if (!open.length || !profiles.isOnboarded()) return;
    profiles.markUnlocksSeen(open);
    const show = () => {
      const next = nextUnlock(profiles.get().progress);
      const content = h(
        'div',
        'unlock-notice',
        `${heading(t('unlock.title'))}
         <ul class="unlock-list">${open.map((c) => `<li>${icon('sparkle')}<span><b>${esc(t(`unlock.${c}`))}</b><small>${esc(t('unlock.at', { n: tierMmr(c) }))}</small></span></li>`).join('')}</ul>
         <p>${esc(next ? t('unlock.next', { what: t(`unlock.${next.category}`), n: next.mmr }) : t('unlock.all'))}</p>
         <div class="modal-buttons">${plate(t('unlock.open'), { act: 'collection', icon: 'eye', gold: true })}${plate(t('common.close'), { act: 'close', icon: 'close' })}</div>`,
      );
      content.addEventListener('click', (e) => {
        const act = (e.target as HTMLElement).closest<HTMLElement>('[data-act]')?.dataset.act;
        if (!act) return;
        this.closeModal();
        if (act === 'collection') this.openProfile('appearance', open[0]);
      });
      this.openModal(content, () => this.closeModal());
    };
    // never on top of another window: after the current one closes
    if (this.modal) this.toast(t('unlock.toast', { what: open.map((c) => t(`unlock.${c}`)).join(', ') }));
    else show();
  }

  /** A ranked match the server finished: its rewards, built from the server's record (idempotent). */
  private applyRanked(v: MatchView): void {
    if (v.myRating) this.syncRating(v.myRating);
    const ev = rankedEvent(v, lookCivs(profiles.get().look));
    if (!ev) return;
    const report = profiles.applyResult(ev, { mode: 'ranked', civ: profiles.get().civ, opponentCiv: this.setup.aiCiv, color: ev.color, outcome: ev.outcome, reason: v.reason ?? '', moves: Math.ceil(v.moves.length / 2) });
    if (!report.duplicate) {
      this.lastReport = report;
      this.lastReportFor = ev.id;
    }
  }

  private syncRating(r: Rating): void {
    const res = profiles.syncRating({ mmr: r.mmr, peak: r.peak, games: r.games, record: recordOf(r) });
    this.menu.rankedState = 'ready';
    this.menu.paintRanked();
    if (res.unlocked.length && this.screen !== 'game') this.unlockNotice(res.unlocked);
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
    if (id === 'menu' || id === 'setup' || id === 'lobby' || id === 'onboarding') this.preloadMatchArt();
    this.onScreen(id);
    this.profileView = null;
    const el = {
      menu: () => {
        const el = this.menu.render();
        this.screenCleanup = () => this.menu.cleanup();
        return el;
      },
      setup: () => this.setupScreen(),
      game: () => this.gameScreen(),
      settings: () =>
        settingsScreen({
          redraw: () => {
            this.show('settings');
            return this.app.querySelector<HTMLElement>('.screen-settings');
          },
          toast: (m, tone) => this.toast(m, tone),
          back: () => this.show(this.previousScreen === 'game' ? 'game' : 'menu'), // a finished match too: its board is still being looked at
        }),
      profile: () => this.profileScreen(),
      welcome: () => this.welcomeScreen(),
      onboarding: () => this.onboardingScreen(),
      lobby: () => this.lobbyScreen(),
      account: () => this.accountScreen(),
      shop: () => this.shopScreen(),
      friends: () => this.friendsScreen(),
    }[id]();
    el.classList.add('screen', `screen-${id}`);
    if (changed) el.classList.add('enter');
    // drawn again (a new language, a new list of friends): the player stays where they were; a match keeps its own order
    if (changed || id === 'game') this.app.replaceChildren(el);
    else keepScroll(this.app, () => this.app.replaceChildren(el));
    // a new screen opens at its top: on a short phone browser the page scrolls, and the last screen's
    // position (the Start button at the foot of the setup) would open the match with the opponent out of view
    if (changed) window.scrollTo(0, 0);
  }

  /** The pictures behind the match are loaded on the screens before it, so a match does not open on an empty backdrop. */
  private preloadMatchArt(): void {
    const hall = hallBackdrop(profiles.get().look.hall);
    const cloak = hall && MATCH_CLOAK[hall.civ];
    const urls = [art('ui/match/backdrop-base.webp'), ...(hall ? [hall.soft, art(`ui/match/cloak-left-${cloak}.webp`), art(`ui/match/cloak-right-${cloak}.webp`)] : [])];
    if (urls.join() === matchArt.map((i) => i.dataset.src).join()) return;
    matchArt = urls.map((src) => {
      const img = new Image();
      img.src = img.dataset.src = src;
      void img.decode().catch(() => undefined);
      return img;
    });
  }

  private onboardingScreen(): HTMLElement {
    const name = this.setupName;
    this.setupName = undefined;
    return new SetupView({
      name,
      ...(online.account ? { provider: providerName(online.account.provider), civFixed: cloud.civFixed, nameFixed: cloud.nameFixed } : {}),
      ...(online.available ? { back: () => this.show('welcome'), takeName: (n: string) => cloud.takeName(n) } : {}),
      // a session made on the sign-in screen has no name of its own yet
      created: () => {
        const p = profiles.get();
        if (online.me) void online.nameSession(cleanUsername(p.username), p.civ, p.avatarId);
      },
      play: () => this.startMode('local'),
      lesson: () => void this.startLesson('castle'),
      customize: () => this.openProfile('appearance'),
      menu: () => this.show('menu'),
    }).render();
  }

  private profileScreen(): HTMLElement {
    const view = new ProfileView(
      {
        confirm: (m) => this.confirm(m),
        exit: () => this.show('menu'),
        afterReset: () => this.show(online.account ? 'onboarding' : this.homeScreen()),
        toast: (m) => this.toast(m),
        play: () => this.startMode('local'),
        ...(online.available ? { account: () => this.openAccount('account'), shop: () => this.openShop('profile') } : {}),
      },
      this.profileTab,
      this.profileColCat,
    );
    this.profileView = view;
    return view.render();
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
    // you lead the civilization of your profile (a resumed older game may have had another)
    this.setup.playerCiv = profiles.get().civ;
    const aiColor: Color = this.setup.playerColor === 'w' ? 'b' : 'w';
    const training = this.matchMode === 'training';
    const hotseat = this.matchMode === 'hotseat';
    const set = this.pieceStyle();
    const trainingBlock = training
      ? `<div class="training-pos w-well">
          <h3 class="option-label">${icon('history')}<span>${esc(t('training.position'))}</span></h3>
          <textarea class="lb-input tr-pos" data-role="position" rows="3" spellcheck="false" aria-describedby="tr-err" placeholder="${esc(t('training.positionHint'))}">${esc(this.trainingText)}</textarea>
          <p class="tr-err" id="tr-err" role="alert">${this.trainingError ? esc(t(`training.err.${this.trainingError}`)) : ''}</p>
          <p class="tr-license">${esc(t('training.engine'))}</p>
        </div>`
      : '';
    const civCards = (group: 'playerCiv' | 'aiCiv') =>
      civilizations
        .all()
        .map((c) => {
          const sel = this.setup[group] === c.id;
          const locked = group === 'playerCiv' && !sel;
          return `<button class="civ-card ${sel ? 'selected' : ''}" data-group="${group}" data-civ="${c.id}" aria-pressed="${sel}" ${locked ? `disabled title="${esc(t('civ.fixed'))}"` : ''}
                     style="--civ-primary:${c.palette.primary};--civ-secondary:${c.palette.secondary};--civ-accent:${c.palette.accent};${sceneVar(c.id)}">
                    <span class="civ-scene" aria-hidden="true"></span>
                    ${bannerImg(c.id, 'civ-flag')}
                    <span class="civ-portrait medallion" data-portrait="${c.id}"></span>
                    <span class="civ-name">${esc(t(c.nameKey))}</span>
                    <span class="civ-tag">${esc(t(`${c.nameKey}.tag`))}</span>
                    <span class="civ-check">${icon(locked ? 'lock' : 'check')}</span>
                  </button>`;
        })
        .join('');
    const sideOpt = (c: Color) =>
      `<button data-seg="color" data-value="${c}" class="seg-opt ${this.setup.playerColor === c ? 'selected' : ''}" aria-pressed="${this.setup.playerColor === c}">
         <span class="side-chip side-chip-${c === 'w' ? 'white' : 'black'}"></span><span class="seg-title">${esc(t(c === 'w' ? 'setup.white' : 'setup.black'))}</span>
       </button>`;
    const level = this.aiLevel();
    const diffOpt = (d: Difficulty, i: number) =>
      `<button data-seg="difficulty" data-value="${d}" class="seg-opt ${tierOf(level) === d ? 'selected' : ''}" aria-pressed="${tierOf(level) === d}">
         <span class="pips">${'<i></i>'.repeat(i + 1)}</span>
         <span class="seg-title">${esc(t(`difficulty.${d}`))}</span><span class="seg-desc">${esc(t(`difficulty.${d}.desc`))}</span>
       </button>`;

    // the exact level, 1–8, under the three tiers: each tier owns its run of levels
    const levelRow = `<div class="level-row" role="group" aria-label="${esc(t('setup.level'))}">${DIFFICULTIES.map(
      (d) =>
        `<span class="lvl-tier">${AI_LEVELS.filter((l) => tierOf(l) === d)
          .map(
            (l) =>
              `<button data-seg="level" data-value="${l}" class="lvl-chip ${l === level ? 'selected' : ''}" aria-pressed="${l === level}" aria-label="${esc(t('setup.levelName', { n: l, tier: t(`difficulty.${d}`) }))}">${l}</button>`,
          )
          .join('')}</span>`,
    ).join('')}</div>`;
    const clockGroup = (seg: 'clock' | 'ai-clock', chosen: number) =>
      `<section class="option-group" aria-label="${esc(t('vs.clock'))}"><h3 class="option-label">${icon('history')}<span>${esc(t('vs.clock'))}</span></h3><div class="segmented">${CLOCKS.map(
        (c, i) => `<button data-seg="${seg}" data-value="${i}" class="seg-opt ${chosen === i ? 'selected' : ''}" aria-pressed="${chosen === i}">
           <span class="seg-title">${esc(c ? `${c.minutes}+${c.increment}` : t('vs.noClock'))}</span><span class="seg-desc">${esc(c ? t('vs.clockDesc', { m: c.minutes, s: c.increment }) : t('vs.noClockDesc'))}</span></button>`,
      ).join('')}</div></section>`;
    const aiClock = training ? null : CLOCKS[this.aiClock];

    const civName = (c: CivilizationId) => t(civilizations.get(c).nameKey);
    const faceoff = `
      <div class="faceoff" aria-hidden="true">
        ${(['player', 'ai'] as const)
          .map((who) => {
            const civ = who === 'player' ? this.setup.playerCiv : this.setup.aiCiv;
            const col: Color = who === 'player' ? this.setup.playerColor : aiColor;
            return `<figure class="fo-side fo-${who} side-${col === 'w' ? 'white' : 'black'}" style="${civStyle(civ)}">
                <span class="fo-glow"></span>
                <img src="${pieceAsset(set, 'k', col)}" alt="" draggable="false">
                <figcaption><b>${esc(t(civilizations.get(civ).nameKey))}</b><span>${esc(hotseat ? t(who === 'player' ? 'vs.profileTag' : 'vs.guestTag') : isCivSet(set) ? t(`char.${set}.king`) : pieceSetName(set))}</span></figcaption>
              </figure>`;
          })
          .join('<span class="fo-vs">VS</span>')}
      </div>`;
    el.classList.add('w-screen', 'w-fit', 'setup-screen');
    if (training) el.classList.add('training-screen');
    el.innerHTML = `
      ${appBar(t('win.setup.section'))}
      <div class="w-window su-window">
        ${windowHead(t(training ? 'training.kicker' : hotseat ? 'vs.setupKicker' : 'win.setup.kicker'), t(training ? 'training.title' : hotseat ? 'vs.setupTitle' : 'setup.title'), faceoff)}
        <div class="w-body su-body">
      <div class="setup-armies">
        <div class="army w-well" data-side="player">
          <header class="army-head">${icon('user')}<h3>${esc(t('setup.playerCiv'))}</h3><em class="side-tag"><span class="side-chip side-chip-${this.setup.playerColor === 'w' ? 'white' : 'black'}"></span>${esc(t(this.setup.playerColor === 'w' ? 'setup.white' : 'setup.black'))}</em></header>
          <div class="civ-cards">${civCards('playerCiv')}</div>
        </div>
        <div class="versus" aria-hidden="true"><span>${esc(t('setup.vs'))}</span></div>
        <div class="army w-well" data-side="ai">
          <header class="army-head">${icon(hotseat ? 'user' : 'cpu')}<h3>${esc(t(hotseat ? 'vs.guestCiv' : 'setup.aiCiv'))}</h3><em class="side-tag"><span class="side-chip side-chip-${aiColor === 'w' ? 'white' : 'black'}"></span>${esc(t(aiColor === 'w' ? 'setup.white' : 'setup.black'))}</em></header>
          <div class="civ-cards">${civCards('aiCiv')}</div>
        </div>
      </div>
      <div class="setup-options w-well ${!hotseat && !training ? 'has-clock' : ''}">
        <section class="option-group" aria-label="${esc(t('setup.color'))}"><h3 class="option-label">${icon('shield')}<span>${esc(t('setup.color'))}</span></h3><div class="segmented">${sideOpt('w')}${sideOpt('b')}</div></section>
        <div class="option-divider" aria-hidden="true"><i></i></div>
        ${
          hotseat
            ? clockGroup('clock', this.hotseatClock)
            : `<section class="option-group" aria-label="${esc(t('setup.difficulty'))}"><h3 class="option-label">${icon('cpu')}<span>${esc(t('setup.difficulty'))}</span><em class="lvl-now">${esc(t('setup.levelName', { n: level, tier: t(`difficulty.${tierOf(level)}`) }))}</em></h3><div class="segmented">${DIFFICULTIES.map(diffOpt).join('')}</div>${levelRow}</section>`
        }
        ${!hotseat && !training ? `<div class="option-divider" aria-hidden="true"><i></i></div>${clockGroup('ai-clock', this.aiClock)}` : ''}
      </div>
      ${trainingBlock}
        </div>
        ${footBar(
          `<b>${esc(t('win.setup.status', { a: civName(this.setup.playerCiv), b: civName(this.setup.aiCiv) }))}</b><span>${esc(
            hotseat
              ? t('vs.setupNote', { side: t(this.setup.playerColor === 'w' ? 'setup.white' : 'setup.black') })
              : t('win.setup.statusNote', {
                  side: t(this.setup.playerColor === 'w' ? 'setup.white' : 'setup.black'),
                  level: t('setup.levelName', { n: level, tier: t(`difficulty.${tierOf(level)}`) }),
                  clock: training ? '' : ` · ${aiClock ? t('vs.clockDesc', { m: aiClock.minutes, s: aiClock.increment }) : t('vs.noClock')}`,
                }),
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
        if (seg.dataset.seg === 'difficulty') this.setAiLevel(TIER_LEVEL[seg.dataset.value as Difficulty]);
        if (seg.dataset.seg === 'level') this.setAiLevel(Number(seg.dataset.value) as AiLevel);
        if (seg.dataset.seg === 'clock') this.hotseatClock = Number(seg.dataset.value);
        if (seg.dataset.seg === 'ai-clock') {
          this.aiClock = Number(seg.dataset.value);
          this.storeAiSetup();
        }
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
    }
    return el;
  }

  // ───────────────────────── game screen ─────────────────────────

  /** The computer's level chosen in the setup (1–8). */
  private aiLevel(): AiLevel {
    return this.setup.level ?? TIER_LEVEL[this.setup.difficulty];
  }

  private setAiLevel(level: AiLevel): void {
    this.setup = { ...this.setup, level, difficulty: tierOf(level) };
    this.storeAiSetup();
  }

  private loadAiSetup(): void {
    try {
      const v = JSON.parse(localStorage.getItem(SETUP_KEY) ?? 'null') as { level?: unknown; clock?: unknown } | null;
      if (isAiLevel(v?.level)) this.setup = { ...this.setup, level: v.level, difficulty: tierOf(v.level) };
      if (typeof v?.clock === 'number' && CLOCKS[v.clock] !== undefined) this.aiClock = v.clock;
    } catch {
      /* nothing stored */
    }
  }

  private storeAiSetup(): void {
    try {
      localStorage.setItem(SETUP_KEY, JSON.stringify({ level: this.aiLevel(), clock: this.aiClock }));
    } catch {
      /* no storage */
    }
  }

  /** Keeps the running local game (Single, Custom position, same device) so a refresh does not lose it. */
  private saveLocalGame(): void {
    const mode = this.matchMode;
    if (this.game !== this.local || (mode !== 'local' && mode !== 'training' && mode !== 'hotseat')) return;
    const snap = this.local.snapshot();
    if (!snap || !snap.moves.length) return clearSavedGame();
    storeSavedGame({ mode, cfg: this.local.config, snap, resultId: this.resultId, savedAt: Date.now() });
  }

  /** At start-up: an unfinished local game was kept – offer to carry on (or let it go). */
  private offerLocalResume(): void {
    const saved = loadSavedGame();
    if (!saved) return;
    const civ = (c: CivilizationId) => t(civilizations.get(c).nameKey);
    const what =
      saved.mode === 'hotseat'
        ? t('resume.hotseat', { a: civ(saved.cfg.playerCiv), b: civ(saved.cfg.aiCiv) })
        : t('resume.ai', { a: civ(saved.cfg.playerCiv), b: civ(saved.cfg.aiCiv), level: saved.cfg.level ?? TIER_LEVEL[saved.cfg.difficulty] });
    const moves = Math.ceil(saved.snap.moves.length / 2);
    const content = h(
      'div',
      'confirm resume-offer',
      `${heading(t('resume.title'))}<p>${esc(what)}</p><p class="resume-sub">${esc(t('resume.moves', { n: moves }))}${saved.cfg.clock ? ` · ${esc(t('vs.clockDesc', { m: saved.cfg.clock.minutes, s: saved.cfg.clock.increment }))}` : ''}</p>
        <div class="modal-buttons">${plate(t('resume.continue'), { act: 'resume', icon: 'play', gold: true })}${plate(t('resume.discard'), { act: 'discard', icon: 'close' })}</div>`,
    );
    content.addEventListener('click', (e) => {
      const act = (e.target as HTMLElement).closest<HTMLElement>('[data-act]')?.dataset.act;
      if (act === 'resume') {
        this.closeModal();
        void this.resumeLocalGame(saved);
      }
      if (act === 'discard') {
        this.closeModal();
        clearSavedGame();
      }
    });
    // closing the dialog keeps the game for later
    this.openModal(content, () => this.closeModal());
  }

  private async resumeLocalGame(saved: SavedGame): Promise<void> {
    const cfg: GameConfig = { ...saved.cfg };
    this.lesson = null;
    this.puzzle = null;
    this.local.onRejected = null;
    this.matchMode = saved.mode as SavedMode;
    this.setup = { ...this.setup, playerCiv: cfg.playerCiv, aiCiv: cfg.aiCiv, playerColor: cfg.playerColor, difficulty: cfg.difficulty, level: cfg.level };
    this.game = this.local;
    this.flipped = false;
    preloadPieceSets([this.pieceStyle()]);
    this.board.setOrientation(cfg.playerColor);
    this.startingClock = !!cfg.clock;
    this.startingTc = cfg.clock ?? null;
    this.show('game');
    this.startingClock = null;
    this.startingTc = null;
    await this.local.start(cfg, saved.snap);
    // the rewards of a resumed game count under its first id, once
    this.resultId = saved.resultId;
    this.saveLocalGame();
  }

  private async startGame(): Promise<void> {
    const level = this.aiLevel();
    let cfg: GameConfig = { playerCiv: this.setup.playerCiv, aiCiv: this.setup.aiCiv, playerColor: this.setup.playerColor, difficulty: tierOf(level), level };
    this.lesson = null;
    this.puzzle = null;
    this.local.onRejected = null;
    if (this.matchMode === 'hotseat') {
      const clock = CLOCKS[this.hotseatClock];
      cfg = { ...cfg, opponent: 'human', clock: clock ?? undefined };
    } else if (this.matchMode === 'training') {
      if (this.trainingText.trim()) {
        const pos = parsePosition(this.trainingText);
        if (!pos.ok) {
          this.trainingError = pos.error;
          return this.rerenderKeepingFocus('[data-role="position"]');
        }
        cfg = { ...cfg, startFen: pos.fen, startMoves: pos.moves };
      }
      this.trainingError = '';
    } else {
      this.matchMode = 'local';
      const clock = CLOCKS[this.aiClock];
      if (clock) cfg = { ...cfg, clock };
    }
    this.setup = { ...this.setup, difficulty: cfg.difficulty, level };
    this.game = this.local;
    // the active set is fetched once, before the first board render
    preloadPieceSets([this.pieceStyle()]);
    this.board.setOrientation(this.setup.playerColor);
    this.startingClock = !!cfg.clock;
    this.startingTc = cfg.clock ?? null;
    this.show('game');
    this.startingClock = null;
    this.startingTc = null;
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
    const hotseat = this.matchMode === 'hotseat';
    const lessonMode = this.matchMode === 'lesson';
    const talk = onlineMode ? !this.spectating : this.vsAi;
    const clocked = onlineMode || (!lessonMode && this.game === this.local && (this.startingClock ?? this.local.hasClock));
    // the header's centre line: mode · time control · level (only what is true of this game)
    const tc = onlineMode
      ? this.onlineMatch?.view.tc
        ? `${Math.round(this.onlineMatch.view.tc.initialMs / 60000)}+${Math.round(this.onlineMatch.view.tc.incrementMs / 1000)}`
        : ''
      : (() => {
          const c = this.startingTc ?? (this.startingClock === null ? this.local.clockConfig : null);
          return c ? `${c.minutes}+${c.increment}` : t('game.untimed');
        })();
    const modeLine: string[] = lessonMode
      ? [t(this.puzzle ? 'lesson.tabPuzzles' : 'mode.lesson')]
      : onlineMode
        ? [t(this.onlineMatch?.view.rated ? 'hist.ranked' : 'mode.friend'), tc].filter(Boolean)
        : hotseat
          ? [t('mode.hotseat'), tc]
          : this.matchMode === 'training'
            ? [t('mode.training')]
            : [t('mode.local'), tc, t('setup.levelShort', { n: cfg.level ?? TIER_LEVEL[cfg.difficulty] })];
    // Each side hangs its civilization's own long banner (symbol, portrait in a laurel ring, name, side,
    // rank, seal laid over the plain cloth); the civilization's small banner hangs on its own rod outside it.
    // the clock hangs on its side's banner, under the name and rank (same element roles as before: renderClocks fills it)
    const clockHtml = (who: 'ai' | 'player', color: Color) =>
      `<div class="mp-clock mb-clock" data-role="clock-${who}"><span class="sr-only"><span class="side-chip side-chip-${color === 'w' ? 'white' : 'black'}"></span><span class="mc-name uname"></span></span>${onlineMode && who === 'ai' ? `<span class="mc-net" data-role="opp-net"></span>` : ''}<span class="mc-alert" aria-hidden="true">${icon('alert')}</span><time class="mc-time" role="timer" aria-live="off"></time></div>`;
    const banner = (who: 'ai' | 'player') => {
      const civId = who === 'ai' ? cfg.aiCiv : cfg.playerCiv;
      const civ = civilizations.get(civId);
      const color = who === 'ai' ? aiColor : cfg.playerColor;
      const name =
        who === 'ai'
          ? onlineMode
            ? this.onlineMatch?.opponent?.name || t('online.opponent')
            : hotseat
              ? t('vs.guest')
              : lessonMode
                ? t(this.puzzle ? 'puzzle.defender' : 'lesson.coach')
                : t(`ai.${cfg.aiCiv}.${cfg.difficulty}`)
          : this.myName();
      const meta = [t(civ.nameKey), t(color === 'w' ? 'setup.white' : 'setup.black')];
      // same device: which side is the profile (and earns the rewards) and which is the guest
      if (hotseat) meta.unshift(t(who === 'ai' ? 'vs.guestTag' : 'vs.profileTag'));
      // the computer's exact level, against the computer
      const aiLevel = cfg.level ?? TIER_LEVEL[cfg.difficulty];
      if (who === 'ai' && !onlineMode && !hotseat && !lessonMode) meta.push(t('setup.levelShort', { n: aiLevel }));
      // online: the rank and MMR the server gives for that player; else the profile's own rank, or the computer's by its level
      const info = onlineMode ? this.sideInfo(who) : null;
      const titleId = onlineMode && (who === 'ai' || this.spectating) ? (info?.title ?? TITLES[0].id) : who === 'ai' ? AI_RANK[cfg.difficulty] : civRank(pp, cfg.playerCiv).titleId;
      const title = findById(TITLES, titleId) ?? TITLES[0];
      const symbol = art(`civilizations/${civId}/symbol.webp`);
      // long names step the type down so the column keeps its shape (and an ellipsis catches the rest)
      const len = name.length > 15 ? 'l' : name.length > 11 ? 'm' : 's';
      return `<div class="player-strip mb-side strip-${who}" data-who="${who}" data-civ="${civId}" data-len="${len}" style="${civStyle(civ.id)};--banner-art:url('${new URL(art(`civilizations/${civId}/banner-plain.webp`), document.baseURI).href}')">
          <div class="mb-cloth">
            <span class="mb-banner" aria-hidden="true"></span>
            <div class="mb-content">
              <img class="mb-symbol" src="${symbol}" alt="" draggable="false">
              <span class="mb-portrait-wrap"><span class="strip-avatar mb-portrait" data-role="avatar-${who}"></span><img class="mb-badge" src="${assets.civImage(civId, 'emblem') ?? symbol}" alt="" draggable="false">${info?.id && (who === 'ai' || this.spectating) ? `<button type="button" class="mb-card" data-act="player-card" data-side="${who}" aria-label="${esc(t('friends.openCard', { name }))}"></button>` : ''}${talk ? `<span class="phrase-bubble" data-role="bubble-${who}" role="status" aria-live="polite" hidden></span>` : ''}</span>
              <span class="strip-text">
                <span class="strip-name uname" title="${esc(name)}">${rosette(info?.fair)}${esc(name)}</span>
                <span class="strip-meta"><span class="side-chip side-chip-${color === 'w' ? 'white' : 'black'}" aria-hidden="true"></span>${meta.map(esc).join(' · ')}${who === 'ai' && !onlineMode && !hotseat && !lessonMode ? `<span class="sr-only"> · ${esc(t('game.aiLevel', { level: t('setup.levelName', { n: aiLevel, tier: t(`difficulty.${cfg.difficulty}`) }) }))}</span>` : ''}</span>
              </span>
              <span class="mb-rank">${rankInsignia(title.id, 96, 'mb-insignia')}<span class="mb-rank-name">${esc(title.name)}${info?.mmr ? `<span class="mb-mmr"> · ${info.mmr}</span>` : ''}</span></span>
              ${clocked ? clockHtml(who, color) : ''}
              <span class="turn-flag" data-role="turn-${who}">${icon('play')}<span>${esc(t('game.toMoveShort'))}</span></span>
            </div>
          </div>
        </div>`;
    };
    // the hall around the match is the profile's chosen hall: classic (neutral dock, no cloaks) or a civilization's
    // hall (its cloaks, dock, metal and its painting behind the board). Each banner keeps its own civilization's palette.
    const hall = hallBackdrop(pp.look.hall);
    const cloak = hall ? MATCH_CLOAK[hall.civ] : 'none';
    const abs = (p: string) => `url('${new URL(art(p), document.baseURI).href}')`;
    const absUrl = (u: string) => `url('${new URL(u, document.baseURI).href}')`;
    el.dataset.mtheme = hall?.civ ?? 'classic';
    el.dataset.hall = pp.look.hall;
    el.dataset.board = pp.look.board;
    el.dataset.pieces = pp.look.pieces;
    el.dataset.mode = this.matchMode;
    if (this.spectating) el.dataset.spectator = '';
    if (clocked) el.dataset.clock = '';
    el.style.setProperty('--tool-grain', `url('${new URL(art('ui/match/tool-grain.webp'), document.baseURI).href}')`);
    el.innerHTML = `
      <header class="match-bar">
        <div class="match-brand"><i class="mb-line" aria-hidden="true"></i><span class="mb-mark" aria-hidden="true">${icon('crown')}</span><span lang="en">Chess Civilizations</span><i class="mb-line" aria-hidden="true"></i></div>
        <p class="match-mode" data-role="mode-line">${modeLine.map((x) => `<span>${esc(x)}</span>`).join('<i aria-hidden="true">·</i>')}</p>
        <div class="match-actions">
          ${
            onlineMode && !this.spectating
              ? `<span class="watch-chip" data-role="watchers" role="status" aria-live="polite" hidden>${icon('eye')}<b></b></span>`
              : ''
          }
          ${
            talk
              ? `<div class="phrase-wrap">
            <button class="icon-btn" data-act="phrases" aria-haspopup="menu" aria-expanded="false" aria-controls="phrase-menu" aria-label="${esc(t('phrase.openFull'))}" title="${esc(t('phrase.openFull'))}"><span class="btn-face">${icon('chat')}</span></button>
            <div class="phrase-menu" id="phrase-menu" role="menu" aria-label="${esc(t('phrase.openFull'))}" hidden>${QUICK_PHRASES.map((p) => `<button type="button" role="menuitem" class="phrase-opt" data-phrase="${p}">${esc(t(`phrase.${p}`))}</button>`).join('')}</div>
          </div>`
              : ''
          }
          ${iconBtn('settings', t('menu.settings'), 'settings')}
          <div class="match-menu-wrap">
            <button class="icon-btn" data-act="match-menu" aria-haspopup="menu" aria-expanded="false" aria-controls="match-menu" aria-label="${esc(t('game.matchMenu'))}" title="${esc(t('game.matchMenu'))}"><span class="btn-face">${icon('menu')}</span></button>
            <div class="match-menu" id="match-menu" role="menu" hidden>
              ${onlineMode ? '' : `<button role="menuitem" data-act="restart">${icon('restart')}<span>${esc(t('game.restart'))}</span></button>`}
              ${onlineMode && !this.spectating ? `<button role="menuitem" data-act="watch-link" data-role="watch-link">${icon('link')}<span>${esc(t('watch.copyLink'))}</span></button>
              <button role="menuitem" data-act="watch-toggle" data-role="watch-toggle">${icon('eye')}<span></span></button>` : ''}
              ${lessonMode ? '' : `<button role="menuitem" data-act="analysis" data-role="menu-analysis" hidden>${icon('target')}<span>${esc(t('analysis.open'))}</span></button>`}
              <button role="menuitem" data-act="match-music" data-role="match-music">${icon('music')}<span></span></button>
              <button role="menuitem" data-act="pgn">${icon('history')}<span>${esc(t('game.copyPgn'))}</span></button>
              <button role="menuitem" data-act="menu">${icon('home')}<span>${esc(t('game.menu'))}</span></button>
            </div>
          </div>
        </div>
      </header>
      <div class="match-backdrop" aria-hidden="true" data-cloak="${cloak}" style="--bd-base:${abs('ui/match/backdrop-base.webp')};--bd-hall:${hall ? absUrl(hall.soft) : 'none'};${hall ? `--cloak-l:${abs(`ui/match/cloak-left-${cloak}.webp`)};--cloak-r:${abs(`ui/match/cloak-right-${cloak}.webp`)}` : ''}">
        <i class="mbd-cloak mbd-cloak-l"></i><i class="mbd-cloak mbd-cloak-r"></i><i class="mbd-haze"></i>
      </div>
      <div class="match-layout match-col">
        ${banner('ai')}
        <div class="board-slot"><p class="board-caption" data-role="caption" role="status" aria-live="polite" hidden><span class="bc-ic"></span><span class="bc-text"></span></p></div>
        ${banner('player')}
      </div>
      <aside class="match-panel" aria-label="${esc(t('game.matchPanel'))}">
        <section class="mp-section mp-moves">
          <h3 class="mp-title"><button class="mp-toggle" data-act="toggle-moves" aria-expanded="true" aria-controls="move-list">${esc(t('game.history'))}<span class="mp-sum" data-role="moves-sum"></span><span class="mp-chev" aria-hidden="true">${icon('next')}</span></button></h3>
          <p class="mp-opening" data-role="opening" hidden><abbr class="mp-eco"></abbr><span class="mp-oname"></span></p>
          <ol class="move-list" id="move-list" data-role="moves" aria-label="${esc(t('game.history'))}"></ol>
        </section>
        <section class="mp-section mp-statebox">
          <h3 class="mp-title">${esc(t('game.state'))}</h3>
          <div class="mp-state">
            <p class="mp-status" data-role="status-box"><span class="mp-status-title" role="status" aria-live="polite" data-role="status"></span><span class="mp-status-sub" data-role="status-sub"></span></p>
            <div class="mp-task" data-role="task" role="status" aria-live="polite" hidden><p class="mp-task-kicker" data-role="task-kicker"></p><p class="mp-task-text" data-role="task-text"></p><p class="mp-task-hint" data-role="task-hint" hidden></p></div>
            <span class="claim-slot" data-role="claim"></span>
            ${onlineMode ? `<p class="net-banner" data-role="net" role="status" aria-live="polite" hidden></p>` : ''}
          </div>
        </section>
        <section class="mp-section mp-captured">
          <h3 class="mp-title">${esc(t('game.captured'))}</h3>
          <div data-role="captured"></div>
        </section>
        <div class="mp-footer">
          <div class="mp-tools">
            ${
              this.spectating
                ? toolButton(t('watch.leave'), { act: 'leave-watch', icon: 'leave', attrs: 'data-role="leave-watch"' })
                : onlineMode
                ? toolButton(t('online.resign'), { act: 'resign', icon: 'flag', attrs: 'data-role="resign"' }) +
                  toolButton(t('online.drawShort'), { act: 'offer-draw', icon: 'half', full: t('online.offerDraw'), attrs: 'data-role="offer-draw"' })
                : lessonMode
                  ? toolButton(t('game.hint'), { act: 'hint', icon: 'bulb', attrs: 'data-role="hint"' })
                  : toolButton(t('game.takeBack'), { act: 'takeback', icon: 'undo', attrs: 'data-role="takeback"' }) +
                    toolButton(t('game.redo'), { act: 'redo', icon: 'redo', attrs: 'data-role="redo"' }) +
                    (hotseat ? '' : toolButton(t('game.hint'), { act: 'hint', icon: 'bulb', attrs: 'data-role="hint"' }))
            }
            ${toolButton(t('review.prev'), { act: 'review-prev', icon: 'prev', attrs: `data-role="review-prev" data-review-tool hidden aria-label="${esc(t('review.prevFull'))}" title="${esc(t('review.prevFull'))}"` })}
            ${toolButton(t('review.next'), { act: 'review-next', icon: 'next', attrs: `data-role="review-next" data-review-tool hidden aria-label="${esc(t('review.nextFull'))}" title="${esc(t('review.nextFull'))}"` })}
            ${toolButton(t('review.back'), { act: 'review-live', icon: 'live', attrs: `data-role="review-live" data-review-tool hidden aria-label="${esc(t('review.backFull'))}" title="${esc(t('review.backFull'))}"` })}
            ${lessonMode ? '' : toolButton(t('result.tool'), { act: 'result', icon: 'crown', full: t('result.toolFull'), attrs: 'data-role="result" data-result-tool hidden' })}
            ${toolButton(t('game.flipShort'), { act: 'flip', icon: 'flip', full: t('game.flip'), attrs: 'aria-pressed="false" data-role="flip"' })}
          </div>
        </div>
      </aside>`;
    el.querySelector('.board-slot')!.append(this.board.root);
    this.paintMatchMusic(el);
    if (matchMedia('(max-width: 900px)').matches) {
      el.querySelector('.mp-moves')!.classList.add('collapsed');
      el.querySelector('[data-act="toggle-moves"]')!.setAttribute('aria-expanded', 'false');
    }
    // Banners: the opponent's civilization portrait and your own picture, both in the same engraved ring.
    // (the civilization portraits come with an oval ring of their own: `is-oval` shows only the picture inside it)
    const portrait = (civ: CivilizationId, g: 'man' | 'woman', alt: string) => ringPortrait(art(`civilizations/${civ}/portrait-${g}.webp`), civ, { cls: 'is-oval', alt });
    const oppInfo = onlineMode ? this.sideInfo('ai') : null;
    el.querySelector('[data-role="avatar-ai"]')!.innerHTML = oppInfo ? face(oppInfo) : portrait(cfg.aiCiv, 'man', t(civilizations.get(cfg.aiCiv).nameKey));
    // your own side shows your profile picture – the chosen avatar of the civilization you play, else that
    // civilization's emblem
    const own = profiles.get();
    const ownAvatar = findById(AVATARS, own.avatarId);
    const ownUrl = (ownAvatar && ownAvatar.civ === cfg.playerCiv ? assets.avatar(ownAvatar.id) : null) ?? assets.civImage(cfg.playerCiv, 'emblem');
    const whiteInfo = this.spectating ? this.sideInfo('player') : null;
    el.querySelector('[data-role="avatar-player"]')!.innerHTML = whiteInfo
      ? face(whiteInfo)
      : ownUrl && !this.spectating
        ? `<span class="soc-face">${ringPortrait(ownUrl, cfg.playerCiv, { metal: wornFrame(own.ranks[cfg.playerCiv]?.frameId), cls: ownAvatar && ownAvatar.civ === cfg.playerCiv ? 'is-avatar' : 'is-emblem' })}</span>`
        : portrait(cfg.playerCiv, 'woman', '');
    const q = (r: string) => el.querySelector<HTMLElement>(`[data-role="${r}"]`)!;
    this.gameEls = {
      col: el.querySelector('.match-col')!,
      status: q('status'),
      statusSub: q('status-sub'),
      statusBox: q('status-box'),
      task: q('task'),
      taskKicker: q('task-kicker'),
      taskText: q('task-text'),
      taskHint: q('task-hint'),
      moves: q('moves'),
      captured: q('captured'),
      claim: q('claim'),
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
    const phraseBtn = el.querySelector<HTMLButtonElement>('[data-act="phrases"]');
    const phraseMenu = el.querySelector<HTMLElement>('.phrase-menu');
    const setPhrases = (open: boolean) => {
      if (!phraseMenu || !phraseBtn) return;
      phraseMenu.hidden = !open;
      phraseBtn.setAttribute('aria-expanded', String(open));
      if (open) phraseMenu.querySelector<HTMLElement>('.phrase-opt:not(:disabled)')?.focus();
    };
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && phraseMenu && !phraseMenu.hidden) {
        e.stopPropagation();
        setPhrases(false);
        phraseBtn?.focus();
        return;
      }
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
      if (phraseMenu && !phraseMenu.hidden && !(e.target as HTMLElement).closest('.phrase-wrap')) setPhrases(false);
    };
    document.addEventListener('click', closeOutside);
    // online clocks count down between server updates
    const clockTimer = clocked ? window.setInterval(() => this.renderClocks(), 200) : 0;
    this.screenCleanup = () => {
      document.removeEventListener('click', closeOutside);
      clearInterval(clockTimer);
      this.clearBubbles();
    };
    el.addEventListener('click', (e) => {
      const target = e.target as HTMLElement;
      const act = target.closest<HTMLElement>('[data-act]')?.dataset.act;
      if (act === 'phrases') return setPhrases(phraseBtn?.getAttribute('aria-expanded') !== 'true');
      const said = target.closest<HTMLElement>('[data-phrase]')?.dataset.phrase;
      if (said && isQuickPhrase(said)) {
        setPhrases(false);
        phraseBtn?.focus();
        return this.sayPhrase(said);
      }
      if (act === 'player-card') {
        const info = this.sideInfo(target.closest<HTMLElement>('[data-side]')!.dataset.side as 'ai' | 'player');
        if (info) this.openModal(playerCard(info, { toast: (m, tone) => this.toast(m, tone), confirm: (m) => this.confirm(m), close: () => this.closeModal() }), () => this.closeModal());
        return;
      }
      if (act === 'match-menu') return setMenu(menuBtn.getAttribute('aria-expanded') !== 'true');
      if (act === 'restart' || act === 'menu' || act === 'pgn' || act === 'analysis' || act === 'watch-link' || act === 'watch-toggle' || act === 'match-music') setMenu(false);
      if (act === 'watch-link') void this.copyWatchLink();
      if (act === 'watch-toggle') {
        const om = this.onlineMatch;
        const allow = !(om?.view.watch?.youAllow ?? true);
        void om?.allowSpectators(allow).then((a) => a?.ok && this.toast(t(allow ? 'watch.opened' : 'watch.closedByYou')));
      }
      if (act === 'leave-watch') {
        this.stopWatching();
        this.show('menu');
        return;
      }
      if (act === 'pgn') void this.copyPgn();
      if (act === 'analysis') this.openAnalysis();
      if (act === 'takeback') this.game.takeBack();
      if (act === 'redo') this.game.redo();
      if (act === 'review-prev') this.reviewAt((this.reviewPly ?? this.game.engine.history().length) - 1);
      if (act === 'result' && this.game.gameResult) this.resultDialog(this.game.gameResult);
      if (act === 'match-music') this.switchMatchMusic();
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
      if (act === 'claim-win' || act === 'claim-draw') void this.onlineMatch?.claimAbandon(act === 'claim-win' ? 'win' : 'draw');
      if (act === 'decline-draw') void this.onlineMatch?.declineDraw();
      if (act === 'hint') void (lessonMode ? this.showLessonHint() : this.showHint());
      if (act === 'settings') this.show('settings');
      if (act === 'flip') this.flipBoard();
      if (act === 'toggle-moves') {
        const sec = el.querySelector<HTMLElement>('.mp-moves')!;
        const open = sec.classList.toggle('collapsed') === false;
        el.querySelector('[data-act="toggle-moves"]')!.setAttribute('aria-expanded', String(open));
      }
      if (act === 'restart') void (lessonMode && this.puzzle ? this.startPuzzle(this.puzzle.id) : lessonMode && this.lesson ? this.startLesson(this.lesson.id) : this.confirmIfPlaying('game.confirmRestart', () => void this.game.restart()));
      if (act === 'menu' && this.spectating) {
        this.stopWatching();
        this.show('menu');
        return;
      }
      if (act === 'menu')
        void this.confirmIfPlaying(onlineMode ? 'online.confirmMenu' : 'game.confirmMenu', () => {
          this.game.abandon();
          if (this.game === this.local) clearSavedGame();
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

  /** The bottom side's name: the profile's, or (watching) white's player. */
  /** Online: the player whose banner this is, as the server shows them (watching: white below, black above). */
  private sideInfo(who: 'ai' | 'player'): PlayerInfo | null {
    const om = this.onlineMatch;
    if (!om) return null;
    return (who === 'ai' ? om.opponent : om.spectating ? om.seat('w') : om.mine) ?? null;
  }

  private myName(): string {
    const om = this.matchMode === 'online' ? this.onlineMatch : null;
    if (om?.spectating) return om.seat('w')?.name ?? t('setup.white');
    return cleanUsername(profiles.get().username) || t('game.you');
  }

  /** The other side's name: the online opponent, the guest on one device, or the computer's commander. */
  private opponentName(): string {
    const om = this.matchMode === 'online' ? this.onlineMatch : null;
    if (om) return om.opponent?.name ?? t('online.opponent');
    if (this.matchMode === 'hotseat') return t('vs.guest');
    return t(`ai.${this.setup.aiCiv}.${this.setup.difficulty}`);
  }

  /** Whether the music is heard in matches now (its switch, its volume and the game's sound). */
  private get matchMusicOn(): boolean {
    const s = settings.get();
    return s.matchMusic && musicLevel(s) > 0;
  }

  /** The match menu's music switch: off for matches only; on again also undoes a silent volume or "Sound off". */
  private switchMatchMusic(): void {
    const s = settings.get();
    settings.update(this.matchMusicOn ? { matchMusic: false } : { matchMusic: true, soundOn: true, musicVolume: s.musicVolume || DEFAULT_SETTINGS.musicVolume });
    this.paintMatchMusic(this.app);
  }

  private paintMatchMusic(root: HTMLElement): void {
    const label = root.querySelector('[data-role="match-music"] span');
    if (label) label.textContent = t(this.matchMusicOn ? 'game.musicOff' : 'game.musicOn');
  }

  /** The post-game analysis of the game on the board (from the result window or the game menu). */
  private openAnalysis(): void {
    const eng = this.game.engine;
    const moves = eng.history().map((m) => m.lan);
    if (moves.length < 2) return;
    const me = this.myName();
    const other = this.opponentName();
    const o = this.openingNow();
    this.analysis.open({
      startFen: eng.startFen(),
      moves,
      names: { w: this.game.playerColor === 'w' ? me : other, b: this.game.playerColor === 'w' ? other : me },
      opening: o ? `${o.eco} · ${openingName(o, getLanguage())}` : null,
      openModal: (c, onBackdrop, cls) => this.openModal(c, onBackdrop, cls),
      closeModal: () => this.closeModal(),
      showMoment: (m, text) => {
        this.reviewAt(m.ply);
        if (m.bestUci) this.board.showHint(m.bestUci.slice(0, 2) as Square, m.bestUci.slice(2, 4) as Square);
        this.setCaption('hint', `<b>${esc(text)}</b>`);
      },
    });
  }

  /** The game so far as PGN, with the players' names, the result and (online) the time control. */
  private pgnText(): string {
    const me = this.myName();
    const om = this.matchMode === 'online' ? this.onlineMatch : null;
    const other = this.opponentName();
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
    const opening = this.openingNow();
    if (opening) {
      headers.ECO = opening.eco;
      headers.Opening = opening.en;
    }
    if (om) {
      headers.TimeControl = `${om.view.tc.initialMs / 1000}+${om.view.tc.incrementMs / 1000}`;
      if (r) headers.Termination = r.reason === 'timeout' || r.reason === 'timeout_insufficient' ? 'time forfeit' : r.reason === 'abandoned' || r.reason === 'abandoned_draw' ? 'abandoned' : 'normal';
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
    if (this.gameEls.taskHint) this.gameEls.taskHint.hidden = true;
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
    if (this.matchMode === 'lesson' && by === 'player') {
      if (this.puzzle) {
        if (puzzleDone(this.puzzle, this.game.engine.history().map((m) => m.lan))) this.completePuzzle(this.puzzle);
      } else this.completeLesson();
    }
  }

  private refreshGameInfo(): void {
    if (this.screen !== 'game' || !this.gameEls.status) return;
    // the analysis opens once the game is over (never as help during it)
    const an = this.gameEls.col?.closest('.screen-game')?.querySelector<HTMLElement>('[data-role="menu-analysis"]');
    if (an) an.hidden = !this.game.gameResult || this.game.engine.history().length < 2;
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
    const hotseat = this.matchMode === 'hotseat';
    const mover = hotseat ? eng.turn() : this.setup.playerColor;
    this.board.setMovable(playerTurn ? [...eng.pieces()].filter(([sq, p]) => p.color === mover && eng.legalMovesFrom(sq).length).map(([sq]) => sq) : []);
    const guestTurn = hotseat && !over && eng.turn() !== this.setup.playerColor;
    // watching: the side to move carries the flag (white is the bottom banner)
    const watchTurn = this.spectating && !over ? eng.turn() : null;
    // the banners follow the live game (whose clock runs), not the position under review
    const liveTurn = this.game.isPlayerTurn();
    const theirTurn = this.matchMode === 'online' && !this.spectating && !over && !liveTurn;
    for (const [who, active] of [['ai', aiThinking || guestTurn || theirTurn || watchTurn === 'b'], ['player', (!over && liveTurn && !guestTurn) || watchTurn === 'w']] as [string, boolean][]) {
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
    if (this.spectating && !reviewing) {
      // watching: nobody here is "you" – name the side to move, or the winner
      const om = this.onlineMatch!;
      const nameOf = (c: Color) => om.seat(c)?.name ?? sideName(c);
      if (over) {
        sub = over.winner === null ? t('result.draw') : t('watch.wins', { name: nameOf(over.winner) });
      } else {
        title = check ? t('game.check') : t('watch.toMove', { name: nameOf(eng.turn()) });
        sub = `${t('game.toMove', { side: sideName(eng.turn()) })} · ${t('game.move', { n: Math.floor(history.length / 2) + 1 })}`;
        tone = check ? 'check' : 'turn';
      }
    }
    // a lesson or a puzzle: its task in a block of its own (kicker, the whole task, the hint when asked)
    let task: { kicker: string; text: string } | null = null;
    if (this.matchMode === 'lesson' && this.lesson && !reviewing) {
      const lang = getLanguage() === 'tr' ? 'tr' : 'en';
      title = this.lesson.title[lang];
      sub = this.lesson.task[lang];
      tone = 'turn';
      const n = LESSONS.indexOf(this.lesson) + 1;
      task = { kicker: `${t('lesson.kicker', { n: String(n).padStart(2, '0') })} / ${title}`, text: sub };
    } else if (this.puzzle && !reviewing) {
      const p = this.puzzle;
      const left = solverMoves(p) - Math.floor(history.length / 2);
      title = aiThinking ? t('puzzle.reply') : over || left <= 0 ? t('puzzle.solved') : t(`puzzle.kind.${p.kind}`);
      sub = puzzleTask(p);
      tone = aiThinking ? 'thinking' : 'turn';
      task = { kicker: title, text: sub };
    } else if (hotseat && !over && !reviewing) {
      const name = eng.turn() === this.setup.playerColor ? cleanUsername(profiles.get().username) || t('game.you') : t('vs.guest');
      title = check ? t('game.check') : t('vs.turnOf', { name });
      sub = `${t('game.toMove', { side: sideName(eng.turn()) })} · ${t('game.move', { n: Math.floor(history.length / 2) + 1 })}`;
      tone = check ? 'check' : 'turn';
    }
    if (reviewing) {
      const ply = this.reviewPly!;
      const m = history[ply - 1];
      title = t('review.title');
      sub = m ? t(over ? 'review.afterDone' : 'review.after', { move: `${Math.ceil(ply / 2)}.${m.color === 'b' ? '..' : ''} ${m.san}` }) : t(over ? 'review.startDone' : 'review.start');
    }
    this.gameEls.status.textContent = title;
    this.gameEls.statusSub.textContent = sub;
    this.gameEls.statusBox.dataset.tone = reviewing ? 'review' : tone;
    // the screen carries the real state (styles key the banners and the frame to it)
    const scr = this.gameEls.col.closest<HTMLElement>('.screen-game');
    if (scr) {
      scr.dataset.state = over ? (over.reason === 'checkmate' ? 'mate' : over.winner === null ? 'draw' : 'over') : check ? 'check' : tone;
      scr.toggleAttribute('data-review', reviewing);
    }
    this.gameEls.statusBox.hidden = !!task;
    this.gameEls.task.hidden = !task;
    if (task) {
      this.gameEls.task.dataset.tone = tone;
      if (this.gameEls.taskKicker.textContent !== task.kicker) this.gameEls.taskKicker.textContent = task.kicker;
      if (this.gameEls.taskText.textContent !== task.text) this.gameEls.taskText.textContent = task.text;
    }
    // review tools take the place of the live ones (flip stays); a finished match keeps them, beside its result window
    const done = !!over && this.matchMode !== 'lesson';
    const stepping = reviewing || done;
    this.gameEls.tools?.toggleAttribute('data-review', reviewing);
    this.gameEls.tools?.querySelectorAll<HTMLButtonElement>('.tool-btn').forEach((b) => {
      if (b.hasAttribute('data-result-tool')) b.hidden = !done;
      else if (b.dataset.act === 'review-live') b.hidden = done || !reviewing;
      else if (b.dataset.act !== 'flip') b.hidden = b.hasAttribute('data-review-tool') !== stepping;
    });
    if (stepping) {
      this.gameEls.tools?.querySelector('[data-act="review-prev"]')?.toggleAttribute('disabled', (this.reviewPly ?? history.length) === 0);
      this.gameEls.tools?.querySelector('[data-act="review-next"]')?.toggleAttribute('disabled', !reviewing);
    }

    const claims = this.game.playerDrawClaims();
    let claimHtml = claims
      .map((c) => btn(t(c === 'threefold_repetition' ? 'game.claimThreefold' : 'game.claimFifty'), { icon: 'scale', size: 'sm', attrs: `data-claim="${c}"` }))
      .join('');
    const om = onlineMode ? this.onlineMatch : null;
    if (om && !over && om.view.drawOffer && om.view.drawOffer !== om.playerColor)
      claimHtml += `<span class="draw-offer" role="alert"><span>${esc(t('online.drawOfferIn'))}</span>${btn(t('online.accept'), { icon: 'check', size: 'sm', attrs: 'data-act="accept-draw"' })}${btn(t('online.decline'), { icon: 'close', size: 'sm', attrs: 'data-act="decline-draw"' })}</span>`;
    if (this.gameEls.claim.innerHTML !== claimHtml) this.gameEls.claim.innerHTML = claimHtml;

    if (this.gameEls.takeback) (this.gameEls.takeback as HTMLButtonElement).disabled = reviewing || !this.game.canTakeBack();
    if (this.gameEls.redo) (this.gameEls.redo as HTMLButtonElement).disabled = reviewing || !this.game.canRedo();
    if (this.gameEls.hint) (this.gameEls.hint as HTMLButtonElement).disabled = !playerTurn;
    if (om?.spectating) this.refreshOnline();
    else if (om) {
      const live = om.view.status === 'active' && !over;
      (this.gameEls.resign as HTMLButtonElement).disabled = !live;
      const mine = om.view.drawOffer === om.playerColor;
      const btnDraw = this.gameEls.offerDraw as HTMLButtonElement;
      btnDraw.disabled = !live || mine;
      btnDraw.setAttribute('aria-pressed', String(mine));
      const drawKey = mine ? 'online.drawPending' : om.view.drawOffer ? 'online.acceptDraw' : 'online.offerDraw';
      btnDraw.querySelector('.tool-label')!.textContent = t(drawKey === 'online.offerDraw' ? 'online.drawShort' : drawKey === 'online.acceptDraw' ? 'online.acceptShort' : drawKey);
      btnDraw.setAttribute('aria-label', t(drawKey));
      btnDraw.title = t(drawKey);
      this.refreshOnline();
    }
    this.gameEls.ai.classList.toggle('thinking', aiThinking);
    this.renderCaptured();
    // the clocks change side with the move, not on the next tick
    if (this.matchMode !== 'online') this.renderClocks();
  }

  /** Online extras: names on the clocks, connection / opponent banner. */
  private refreshOnline(): void {
    const om = this.onlineMatch;
    if (this.screen !== 'game' || this.matchMode !== 'online' || !om || !this.gameEls.net) return;
    const opp = om.opponent;
    this.gameEls.clockAi.querySelector('.mc-name')!.textContent = opp?.name ?? t('online.opponent');
    this.gameEls.clockPlayer.querySelector('.mc-name')!.textContent = this.myName();
    const live = om.view.status === 'active' && !om.gameResult;
    const claimWait = om.claimInMs();
    this.claimShown = claimWait === null ? null : Math.ceil(claimWait / 1000);
    let msg = '';
    let tone = 'warn';
    if (om.net === 'reconnecting' || om.net === 'connecting') msg = t('net.reconnecting');
    else if (om.net === 'unavailable' || om.net === 'idle') msg = t('net.offline');
    else if (om.spectating) {
      // always on screen while watching: whose game this is and how far behind it runs
      msg = t('watch.live', { s: Math.round((om.view.delayMs ?? 3000) / 1000) });
      tone = 'watch';
    } else if (live && !om.opponentOnline) {
      // the opponent is gone: a countdown, then the player may take the game (FIDE-style abandonment)
      msg = claimWait === null ? t('online.opponentAway') : claimWait > 0 ? t('online.claimIn', { s: Math.ceil(claimWait / 1000) }) : t('online.claimNow');
    } else tone = 'ok';
    if (!om.spectating) this.refreshWatchers(om);
    const claimable = !om.spectating && live && !om.opponentOnline && claimWait === 0;
    this.gameEls.net.hidden = !msg;
    this.gameEls.net.dataset.tone = claimable ? 'claim' : tone;
    if (claimable)
      this.gameEls.net.innerHTML = `<span>${esc(msg)}</span><span class="claim-acts">${btn(t('online.claimWin'), { act: 'claim-win', variant: 'primary', size: 'sm' })}${btn(t('online.claimDraw'), { act: 'claim-draw', size: 'sm' })}</span>`;
    else this.gameEls.net.textContent = msg;
    const dot = this.gameEls.clockAi.querySelector<HTMLElement>('.mc-net')!;
    dot.dataset.online = String(om.opponentOnline);
    dot.title = t(om.opponentOnline ? 'online.opponentOnline' : 'online.opponentOffline');
    this.renderClocks();
  }

  /** Players: how many watch, and the menu's spectator items (copy link, open / close). */
  private refreshWatchers(om: OnlineMatch): void {
    const chip = document.querySelector<HTMLElement>('[data-role="watchers"]');
    const w = om.view.watch;
    const n = w ? om.spectatorCount : 0;
    if (chip) {
      chip.hidden = n === 0;
      chip.querySelector('b')!.textContent = String(n);
      chip.title = t('watch.count', { n });
      chip.setAttribute('aria-label', t('watch.count', { n }));
    }
    const link = document.querySelector<HTMLButtonElement>('[data-role="watch-link"]');
    const toggle = document.querySelector<HTMLButtonElement>('[data-role="watch-toggle"]');
    if (link) link.hidden = !w || !w.open;
    if (toggle) {
      toggle.hidden = !w;
      toggle.querySelector('span')!.textContent = t(w?.youAllow === false ? 'watch.allow' : 'watch.close');
    }
  }

  private renderClocks(): void {
    if (this.screen !== 'game' || !this.gameEls.clockAi) return;
    const om = this.matchMode === 'online' ? this.onlineMatch : null;
    if (om) {
      const wait = om.claimInMs();
      if ((wait === null ? null : Math.ceil(wait / 1000)) !== this.claimShown) return this.refreshOnline();
    }
    const local = !om && this.matchMode !== 'lesson' && this.local.hasClock ? this.local : null;
    if (!om && !local) return;
    const me = this.setup.playerColor;
    const them: Color = me === 'w' ? 'b' : 'w';
    const setText = (node: Element, txt: string) => {
      if (node.textContent !== txt) node.textContent = txt;
    };
    if (local) {
      setText(this.gameEls.clockAi.querySelector('.mc-name')!, this.matchMode === 'hotseat' ? t('vs.guest') : t(`ai.${this.setup.aiCiv}.${this.setup.difficulty}`));
      setText(this.gameEls.clockPlayer.querySelector('.mc-name')!, cleanUsername(profiles.get().username) || t('game.you'));
    }
    for (const [el, c] of [[this.gameEls.clockAi, them], [this.gameEls.clockPlayer, me]] as [HTMLElement, Color][]) {
      const ms = om ? om.clockMs(c) : local!.clockMs(c);
      setText(el.querySelector('time')!, fmtClock(ms));
      el.classList.toggle('running', om ? om.view.clocks.running === c && !om.gameResult : local!.runningClock() === c);
      // warnings by time left (never by colour alone: the last ten seconds and the flag also show a mark)
      el.classList.toggle('low', ms < 20_000);
      el.classList.toggle('warn', ms <= 30_000 && ms > 10_000);
      el.classList.toggle('crit', ms <= 10_000 && ms > 0);
      el.classList.toggle('out', ms <= 0);
    }
  }

  /** Lessons: the hint points at the piece to move and says what to do. */
  private showLessonHint(): void {
    if (!this.game.isPlayerTurn()) return;
    const p = this.puzzle;
    if (p) {
      // a puzzle's hint costs it its clean solve
      const a = p.line[this.game.engine.history().length];
      if (!a) return;
      this.lessonMistakes = Math.max(1, this.lessonMistakes);
      this.board.showHint(a.slice(0, 2) as Square, a.slice(2, 4) as Square);
      this.showTaskHint(t('puzzle.hint'));
      return;
    }
    const l = this.lesson;
    if (!l) return;
    const lang = getLanguage() === 'tr' ? 'tr' : 'en';
    const a = l.answers[0];
    this.board.showHint(a.slice(0, 2) as Square, a.slice(2, 4) as Square);
    this.showTaskHint(l.hint[lang]);
  }

  /** A lesson's or puzzle's hint: under the task in the panel, never over the board. */
  private showTaskHint(text: string): void {
    const el = this.gameEls.taskHint;
    if (!el) return;
    el.innerHTML = `${icon('bulb')}<span>${esc(text)}</span>`;
    el.hidden = false;
  }

  /** Captured pieces per side, as small classic piece icons, plus material balance – of the position on the
   *  board: the live game, or the reviewed move while stepping through the record. */
  private renderCaptured(): void {
    const box = this.gameEls.captured;
    if (!box) return;
    const { taken: takenBy, onBoard, diff } = materialAt(this.game.engine, this.reviewPly);
    box.closest('section')?.toggleAttribute('data-empty', !takenBy.w.length && !takenBy.b.length);
    if (!takenBy.w.length && !takenBy.b.length) {
      box.innerHTML = `<p class="mp-empty">${esc(t('game.noCaptures'))}</p>`;
      return;
    }
    const row = (capturer: Color) => {
      const victim: Color = capturer === 'w' ? 'b' : 'w';
      const victimCiv = this.pieceStyle();
      const icons = [...takenBy[capturer]]
        .sort((a, b) => CAPTURE_ORDER.indexOf(a) - CAPTURE_ORDER.indexOf(b))
        .map((p) => `<img src="${pieceAsset(victimCiv, p, victim, true)}" alt="${esc(t(`piece.${p}`))}" title="${esc(t(`piece.${p}`))}">`)
        .join('');
      // the lead on the board (promotions and custom starts included), shown on the leading side
      const lead = capturer === 'w' ? diff : -diff;
      return `<div class="cap-row" data-side="${capturer}">
          <span class="cap-label"><span class="side-chip side-chip-${capturer === 'w' ? 'white' : 'black'}" aria-hidden="true"></span>${esc(t(capturer === 'w' ? 'setup.white' : 'setup.black'))}</span>
          <span class="cap-icons">${icons || `<span class="mp-empty">—</span>`}</span>
          ${lead > 0 ? `<span class="cap-diff">+${lead}</span>` : ''}
        </div>`;
    };
    // material still on the board: a balance bar (white share on the left)
    const share = Math.round((onBoard.w / Math.max(1, onBoard.w + onBoard.b)) * 100);
    box.innerHTML = row('w') + row('b') + `<div class="mat-bar" role="img" aria-label="${esc(t('game.material', { w: onBoard.w, b: onBoard.b }))}"><span style="width:${share}%"></span></div>`;
  }

  /** The opening of the game on the board (none for a lesson or a game from a custom position). */
  private openingNow(): Opening | null {
    if (this.matchMode === 'lesson' || this.game.engine.startFen() !== STARTING_FEN) return null;
    return openingOf(this.game.engine.history().map((m) => m.lan));
  }

  /** "# / White / Black" rows in standard algebraic notation; the latest move is highlighted. */
  private rebuildHistory(): void {
    const list = this.gameEls.moves;
    if (!list) return;
    const moves = this.game.engine.history();
    const section = this.gameEls.col?.closest('section');
    const sum = section?.querySelector<HTMLElement>('[data-role="moves-sum"]');
    if (sum) sum.textContent = moves.length ? ` · ${Math.ceil(moves.length / 2)} · ${moves[moves.length - 1].san}` : '';
    // the opening's name, while the game began from the standard position
    const line = section?.querySelector<HTMLElement>('[data-role="opening"]');
    if (line) {
      const o = this.openingNow();
      line.hidden = !o;
      if (o) {
        line.querySelector('.mp-eco')!.textContent = o.eco;
        line.querySelector('.mp-eco')!.setAttribute('title', t('game.eco'));
        line.querySelector('.mp-oname')!.textContent = openingName(o, getLanguage());
        line.title = openingName(o, getLanguage());
      }
    }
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

  /**
   * Rewards of a finished local game: Single (against the computer) and the profile's side of a
   * same-device VS game. Position play (imported FEN/PGN, free undo) and lessons that end in a
   * mate give nothing here; ranked games are rewarded from the server's record (applyRanked).
   */
  private localEvent(result: GameResult): ResultEvent | null {
    const me = this.setup.playerColor;
    const base = {
      id: `${this.matchMode}:${this.resultId}`,
      outcome: result.outcome,
      color: me,
      reason: result.reason,
      stats: moveStats(this.game.engine.history(), me, result.reason === 'checkmate' && result.winner === me),
      look: lookCivs(profiles.get().look),
    };
    if (this.matchMode === 'local') return { ...base, kind: 'single', difficulty: this.setup.difficulty };
    if (this.matchMode === 'hotseat') return { ...base, kind: 'vsLocal' };
    return null;
  }

  private onGameOver(result: GameResult): void {
    if (this.matchMode === 'lesson') return this.refreshGameInfo();
    const ev = this.localEvent(result);
    if (ev) {
      this.lastReport = profiles.applyResult(ev, {
        mode: ev.kind === 'single' ? 'single' : 'vsLocal',
        civ: this.setup.playerCiv,
        opponentCiv: this.setup.aiCiv,
        difficulty: ev.kind === 'single' ? this.setup.difficulty : undefined,
        color: this.setup.playerColor,
        outcome: result.outcome,
        reason: result.reason as GameOverReason,
        moves: result.fullMoves,
      });
      this.lastReportFor = ev.id;
    } else if (this.matchMode !== 'online') this.lastReportFor = '';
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
    this.dismiss = onBackdrop ?? null;
    dialog.querySelector<HTMLElement>('button')?.focus({ preventScroll: true });
  }

  private closeModal(): void {
    this.modal?.remove();
    this.modal = null;
    this.dismiss = null;
  }

  private promotionDialog(): Promise<PromotionPiece | null> {
    return new Promise((resolve) => {
      const civ = this.pieceStyle();
      const color = this.game.engine.turn();
      const content = h('div', 'promotion', `${heading(t('promotion.title'))}<div class="promotion-options"></div>`);
      const opts = content.querySelector('.promotion-options')!;
      for (const p of ['q', 'r', 'b', 'n'] as PromotionPiece[]) {
        const b = h('button', 'promotion-option');
        b.dataset.piece = p;
        // the same character image the board will show after promoting
        const art = h('span', `promotion-art side-${color === 'w' ? 'white' : 'black'}`, `<img src="${pieceAsset(civ, p, color)}" alt="" draggable="false">`);
        b.title = pieceTitle(civ, p);
        b.append(art, h('span', 'promotion-name', esc(t(`piece.${p}`))), h('span', 'promotion-char', isCivSet(civ) ? esc(t(`char.${civ}.${ROLE[p]}`)) : ''));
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

  /** The result whose window was opened (it can be closed to look at the board, and opened again from the tools). */
  private resultShown: GameResult | null = null;

  private resultDialog(r: GameResult): void {
    if (this.screen !== 'game' || this.game.gameResult !== r) return;
    this.resultShown = r;
    const look = plate(t('result.board'), { act: 'board', icon: 'board' });
    const onlineMode = this.matchMode === 'online';
    const who = r.claimedBy ? t(r.claimedBy === 'player' ? 'who.player' : onlineMode ? 'who.opponent' : 'who.ai') : '';
    const moves = this.game.engine.history();
    const moveList = onlineMode
      ? `<ol class="result-movelist" aria-label="${esc(t('game.history'))}">${Array.from({ length: Math.ceil(moves.length / 2) }, (_, i) => `<li><span>${i + 1}.</span> ${esc(moves[i * 2]?.san ?? '')} ${esc(moves[i * 2 + 1]?.san ?? '')}</li>`).join('')}</ol>`
      : '';
    const analyse = moves.length >= 2 ? plate(t('analysis.open'), { act: 'analysis', icon: 'target' }) : '';
    const watching = this.spectating;
    // who won, not "victory" or "defeat": the winner's name under their civilization's king (a draw: both kings)
    const sideText = (c: Color) => t(c === 'w' ? 'setup.white' : 'setup.black');
    const nameOf = (c: Color) => {
      if (watching) return this.onlineMatch?.seat(c)?.name ?? sideText(c);
      // the names as the banners show them
      return this.gameEls[c === this.setup.playerColor ? 'player' : 'ai'].querySelector('.strip-name')?.textContent || sideText(c);
    };
    const heading = r.winner === null ? t('result.draw') : nameOf(r.winner);
    const seal = (c: Color) => {
      const civ = this.civFor(c);
      return ringPortrait(pieceAsset(civ, 'k', c), civ, { cls: `is-king side-${c === 'w' ? 'white' : 'black'}` });
    };
    const kings = r.winner === null
      ? [this.setup.playerColor, this.setup.playerColor === 'w' ? 'b' as Color : 'w' as Color].map((c) => `<figure class="result-seal">${seal(c)}<figcaption class="uname">${esc(nameOf(c))}</figcaption></figure>`).join('')
      : `<figure class="result-seal">${seal(r.winner)}</figure>`;
    const buttons = watching
      ? `${analyse}
         ${look}
         ${plate(t('online.downloadPgn'), { act: 'download-pgn', icon: 'history' })}
         ${plate(t('result.mainMenu'), { act: 'menu', icon: 'home', gold: true })}`
      : onlineMode
      ? `${plate(t('online.rematch'), { act: 'rematch', icon: 'swords', gold: true, attrs: 'data-role="rematch"' })}
         ${look}
         ${analyse}
         ${plate(t('online.downloadPgn'), { act: 'download-pgn', icon: 'history' })}
         ${plate(t('result.mainMenu'), { act: 'menu', icon: 'home' })}
         ${this.onlineMatch?.opponent ? plate(t('result.report'), { act: 'report', icon: 'shield' }) : ''}`
      : `${plate(t('result.playAgain'), { act: 'again', icon: 'restart', gold: true })}
         ${plate(t('result.rematchSwap', { side: t(this.setup.playerColor === 'w' ? 'setup.black' : 'setup.white') }), { act: 'swap', icon: 'swords' })}
         ${look}
         ${analyse}
         ${plate(t('result.mainMenu'), { act: 'menu', icon: 'home' })}`;
    const content = h(
      'div',
      `result result-${watching ? (r.winner === null ? 'draw' : 'victory') : r.outcome}`,
      `<div class="result-rays" aria-hidden="true"></div>
       <button type="button" class="result-close" data-act="board" aria-label="${esc(t('result.board'))}" title="${esc(t('result.board'))}">${icon('close')}</button>
       <div class="result-seals">${kings}</div>
       ${r.winner === null ? '' : `<p class="result-kicker"><span>${esc(t('result.winner'))}</span></p>`}
       <h2 class="uname" style="--len:${[...heading].length}">${esc(heading)}</h2>
       ${r.winner === null ? '' : `<p class="result-civ">${esc(t(civilizations.get(this.civFor(r.winner)).nameKey))} · ${esc(sideText(r.winner))}</p>`}
       <p class="result-how"><span class="result-reason">${esc(t(`reason.${r.reason}`, { who }))}</span><i aria-hidden="true">·</i><span class="result-moves">${esc(t('result.moves', { n: r.fullMoves }))}</span></p>
       ${moveList}
       ${this.resultRewards()}
       <p class="result-rematch" data-role="rematch-note" role="status" aria-live="polite"></p>
       <div class="modal-buttons">
         ${buttons}
       </div>`,
    );
    content.addEventListener('click', (e) => {
      const act = (e.target as HTMLElement).closest<HTMLElement>('[data-act]')?.dataset.act;
      if (act === 'again') {
        this.closeModal();
        void this.game.restart();
      }
      if (act === 'board') this.closeModal(); // the final position; its tools step through the game and bring this window back
      if (act === 'swap') {
        this.closeModal();
        this.setup.playerColor = this.setup.playerColor === 'w' ? 'b' : 'w';
        void this.startGame();
      }
      if (act === 'download-pgn') this.downloadPgn();
      if (act === 'analysis') this.openAnalysis();
      if (act === 'rematch') void this.onlineMatch?.rematch().then(() => this.refreshRematch());
      if (act === 'menu') {
        this.closeModal();
        this.game.abandon();
        this.stopWatching();
        this.show('menu');
      }
      if (act === 'report' && this.onlineMatch) {
        // the game's archive page, on its report step (reason, block too); Back leads to the menu
        const id = this.onlineMatch.id;
        this.closeModal();
        this.game.abandon();
        this.openAccount('games', id);
      }
    });
    // online: how was it to play with them, and are they a friend to keep
    const opp = onlineMode && !watching ? this.onlineMatch?.opponent : null;
    const rate = opp?.id ? rateBox(opp, this.onlineMatch!.id, moves.length, (m, tone) => this.toast(m, tone)) : null;
    if (rate) content.querySelector('.modal-buttons')!.before(rate);
    // beside the window or Escape closes it too, but not a tap still meant for the board as it opens
    const opened = performance.now();
    this.openModal(content, () => performance.now() - opened > 600 && this.closeModal(), 'cinematic');
    content.querySelector<HTMLElement>('.modal-buttons button')?.focus({ preventScroll: true });
    this.refreshRematch();
    if (this.lastReport?.unlocked.length) this.unlockNotice(this.lastReport.unlocked);
  }

  /** The reward lines of the result window (or why this game gives none). */
  private resultRewards(): string {
    const om = this.matchMode === 'online' ? this.onlineMatch : null;
    if (om?.spectating) return '';
    if (om) {
      const v = om.view;
      if (!v.rated) return rewardHtml(null, 'vs', t('reward.friendNone'));
      if (v.rating && 'aborted' in v.rating) return rewardHtml(null, 'vs', t('reward.aborted'));
      return this.lastReportFor === `ranked:${v.id}` ? rewardHtml(this.lastReport, 'vs') : rewardHtml(null, 'vs', t('reward.pending'));
    }
    if (this.matchMode === 'training') return rewardHtml(null, 'single', t('reward.positionNone'));
    const id = `${this.matchMode}:${this.resultId}`;
    if (this.lastReportFor !== id) return '';
    const note = this.matchMode === 'hotseat' ? t('reward.hotseatNote', { side: t(this.setup.playerColor === 'w' ? 'setup.white' : 'setup.black') }) : undefined;
    return rewardHtml(this.lastReport, this.matchMode === 'hotseat' ? 'vs' : 'single', note);
  }

  /** The match whose rematch request the player has been told about. */
  private rematchTold = '';

  /** Rematch button + note in the online result dialog, from the server's rematch flags. */
  private refreshRematch(): void {
    const om = this.onlineMatch;
    const b = this.modal?.querySelector<HTMLButtonElement>('[data-role="rematch"]');
    const note = this.modal?.querySelector<HTMLElement>('[data-role="rematch-note"]');
    if (!om) return;
    const { you, opponent } = om.view.rematch;
    const r = om.gameResult;
    // asked while the player looks at the board: say so once, with a way back to the window that answers it
    const news = opponent && !you && this.rematchTold !== om.id;
    if (news && (b || (r && this.resultShown === r))) {
      this.rematchTold = om.id;
      if (!b) this.toast(t('online.rematchAsked'), 'ok', { label: t('result.tool'), run: () => this.resultDialog(r!) });
    }
    if (!b || !note) return;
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

  /**
   * Android's Back key. Closes an open dialog or the match menu; in a match it opens the match menu (so a
   * stray press never leaves the game); on other screens it does what their own Back does; on the main
   * menu it asks before closing the app. Returns false when there was nothing to do.
   */
  async handleBack(): Promise<boolean> {
    if (this.modal) {
      this.modal.click(); // the backdrop: dialogs that can be dismissed close, the others stay
      return true;
    }
    const inScreen = (sel: string) => [...this.app.querySelectorAll<HTMLElement>(sel)].find((b) => b.offsetParent !== null && !(b as HTMLButtonElement).disabled);
    if (this.screen === 'game') {
      inScreen('[data-act="match-menu"]')?.click(); // opens the match menu, or closes it when open
      return true;
    }
    if (this.screen === 'profile') {
      void this.profileView?.requestClose();
      return true;
    }
    if (this.screen === 'menu' || this.screen === 'onboarding' || this.screen === 'welcome') {
      if (await this.confirm(t('menu.exitAsk'))) exitApp();
      return true;
    }
    const back = inScreen('[data-act="back"]') ?? inScreen('[data-act="close"]');
    if (back) back.click();
    else this.show(this.homeScreen());
    return true;
  }

  private onKey(e: KeyboardEvent): void {
    if (e.key !== 'Escape') return;
    if (this.modal && this.modal.querySelector('.promotion, .confirm')) {
      this.modal.click(); // backdrop click = cancel
    } else if (this.modal && this.dismiss) {
      this.dismiss();
    } else if (this.screen === 'game') {
      this.board.clearSelection();
      if (!this.modal) this.returnToLive();
    } else if (this.screen === 'profile' && !this.modal) {
      void this.profileView?.requestClose();
    }
  }

  /** Preload all portraits so swapping in real images needs no code change. */
  static async preloadAssets(): Promise<void> {
    await Promise.all([assets.preloadCivArt(), assets.preloadAvatars(AVATARS)]);
  }
}
