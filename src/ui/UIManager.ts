/**
 * UI Manager – screens (main menu, setup, game, settings) and modals
 * (promotion, game over, confirm). Talks to GameManager through its public
 * API and events only. All markup is built from a small component kit
 * (button / panel / medallion / icon) so the look stays consistent.
 */
import { isNativeIOS } from '../platform/native';
import type { Color, GameOverReason, MoveResult, PieceType, PromotionPiece, Square } from '../core/ChessEngine';
import { GameManager, type GameConfig, type GameEvent, type GameResult } from '../game/GameManager';
import type { MatchController } from '../game/MatchController';
import { online, type Boards, type MatchView, type Rating } from '../online/OnlineClient';
import { OnlineMatch, type OnlineNotice } from '../online/OnlineMatch';
import { LobbyView, type LobbyKind } from './LobbyView';
import { hallMarkup, paintHall, type HallState } from './hallOfChampions';
import { parsePosition } from '../core/positionInput';
import { explainHint, explainIllegal } from '../core/explain';
import { hintText, illegalText } from '../i18n/explainText';
import { AI_LEVELS, TIER_LEVEL, isAiLevel, tierOf, type AiLevel, type Difficulty } from '../ai/AIController';
import { clearSavedGame, loadSavedGame, storeSavedGame, type SavedGame, type SavedMode } from '../game/savedGame';
import { BoardController, DEFAULT_BOARD_THEME } from '../board/BoardController';
import { pieceTitle } from '../board/PieceController';
import { civilizations, type CivilizationId } from '../civ/CivilizationManager';
import { assets } from '../assets/AssetManager';
import { audio, SOUND_PACKS, type SoundPackId } from '../audio/AudioManager';
import { watchScrollEdges } from './scrollFade';
import { voice, CIV_VOICES } from '../audio/voice';
import { settings } from '../settings/SettingsManager';
import { DEFAULT_THEME, findTheme, themeImage } from '../profile/menuThemes';
import { prefersReducedMotion, showWallpaper, wallpaperMotion } from './wallpaper';
import { applyLanguage, getLanguage, LANGUAGE_NAMES, t, type Lang } from '../i18n/i18n';
import { icon, type IconName } from './icons';
import { h, esc, btn, iconBtn, sceneVar, bannerImg, heading, isDesktopShell, identity, civStyle, civFlag, civFlagHtml } from './kit';
import { ProfileView, type ProfileTab } from './ProfileView';
import { SetupView } from './SetupView';
import { avatarForCiv } from './civPicker';
import { installUiArt, appBar, windowHead, sectionHead, footBar, plate, toolButton } from './window';
import { profiles, normalize, cleanUsername, civRank, rankedSummary } from '../profile/ProfileStore';
import { rankInsignia } from './ranks';
import { AVATARS, TITLES, findById } from '../profile/catalog';
import { boardLook } from '../profile/boardLook';
import { isCivSet, pieceAsset, preloadPieceSets, ROLE, type PieceStyle } from '../board/pieceArt';
import { hallBackdrop, lookCivs, pieceSetName, pieceStyle } from '../profile/looks';
import { LESSONS, lessonById, type Lesson } from '../progress/lessons';
import { moveStats, nextUnlock, recordOf, type Report, type ResultEvent } from '../progress/progress';
import { rankedEvent } from '../progress/matchEvents';
import { GAME_POINTS, STARTER_SET_LEVELS, tierFor as tierMmr, type CosmeticCategory } from '../core/balance';

/** The approved game icon cut out of its ground (public/assets/brand/piyon.png → piyon-mark.png, see scripts/build-brand-icons.py). */
const BRAND_MARK = `${import.meta.env?.BASE_URL ?? './'}assets/brand/piyon-mark.png`;

type ScreenId = 'menu' | 'setup' | 'game' | 'settings' | 'profile' | 'onboarding' | 'lobby';
/**
 * The ways to play: Tutorial (lessons), Single (against the computer), VS (same device, ranked
 * online or a friend online) and Position (free play from a FEN/PGN, no rewards).
 */
export type PlayMode = 'local' | 'hotseat' | 'friend' | 'lesson' | 'training';
/** The Play tab's modes, in menu order (ranked play has its own tab). */
const PLAY_MODES: { id: PlayMode; icon: IconName }[] = [
  { id: 'local', icon: 'cpu' },
  { id: 'hotseat', icon: 'users' },
  { id: 'friend', icon: 'link' },
  { id: 'lesson', icon: 'book' },
  { id: 'training', icon: 'dice' },
];
/** Same-device clock choices (minutes + increment seconds); null = no clock. */
/** Clock choices of a local game (same device or against the computer): none, 5+0, 10+5. */
const CLOCKS: ({ minutes: number; increment: number } | null)[] = [null, { minutes: 5, increment: 0 }, { minutes: 10, increment: 5 }];
/** The computer's level and the clock chosen last (kept for the next visit). */
const SETUP_KEY = 'cc.aiSetup';
const MODE_KEY = 'cc.playMode';
type MenuTab = 'play' | 'ranked';
/** How often an open menu asks the server for the boards again. */
const BOARD_REFRESH_MS = 20_000;
type RankedState = 'loading' | 'ready' | 'offline';
/** Set once this browser has a guest session on the game server (so a refresh can reconnect). */
const ONLINE_KEY = 'cc.online';

const newId = (): string => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`);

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
  private setup: GameConfig = { playerCiv: 'turkish', aiCiv: 'roman', playerColor: 'w', difficulty: 'normal', level: 5 };
  private gameEls: Record<string, HTMLElement> = {};
  private modal: HTMLElement | null = null;
  private screenCleanup: (() => void) | null = null;
  /** Notified on every screen change (e.g. to dim the throne hall). */
  onScreen: (id: ScreenId) => void = () => undefined;
  /** The controller of the match on screen: the local AI game / training, or an online match. */
  private game: MatchController;
  /** Mode chosen on the main menu (PLAY starts it). */
  private playMode: PlayMode = 'local';
  /** Open main-menu tab (kept while the player visits the profile / settings and comes back). */
  private menuTab: MenuTab = 'play';
  private menuEl: HTMLElement | null = null;
  private watchMenuScroll: (() => void) | null = null;
  private rankedState: RankedState = 'loading';
  private rankedOff: (() => void) | null = null;
  /** What the match screen is running right now. */
  private matchMode: 'local' | 'training' | 'online' | 'lesson' | 'hotseat' = 'local';
  /** Same-device game: clock choice (index into CLOCKS). */
  private hotseatClock = 0;
  /** Against the computer: clock choice (index into CLOCKS). */
  private aiClock = 0;
  /** The local game about to start has a clock (the screen is drawn before the game takes its config). */
  private startingClock: boolean | null = null;
  /** The lesson on the board, its mistakes and the id of this attempt (one reward per attempt id). */
  private lesson: Lesson | null = null;
  private lessonMistakes = 0;
  private lessonRun = '';
  /** Unique id of the local game on the board (Single / same device): its result is applied once. */
  private resultId = '';
  /** What the last finished lesson or match earned (shown in its result window). */
  private lastReport: Report | null = null;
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
      // ranked rewards come only from the server's final record, once per match id
      if ((e.type === 'state' || e.type === 'welcome') && e.match) this.applyRanked(e.match);
      if (e.type === 'welcome' && e.rating) this.syncRating(e.rating);
    });
    // cosmetics opened earlier (e.g. on another visit) whose notice was not shown yet
    queueMicrotask(() => this.unlockNotice([]));
  }

  private onGameEvent(e: GameEvent): void {
      if (e.type === 'turn' && this.matchMode === 'online') this.refreshRematch();
      if (e.type === 'move') this.onMove(e.move, e.by);
      else if (e.type === 'turn') this.refreshGameInfo();
      else if (e.type === 'over') this.onGameOver(e.result);
      else if (e.type === 'reset') {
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

  start(): void {
    // a share link opened while the app is already running
    window.addEventListener('hashchange', () => this.takeJoinLink());
    if (this.takeJoinLink()) return;
    this.show(profiles.isOnboarded() ? 'menu' : 'onboarding');
    if (profiles.isOnboarded()) this.offerLocalResume();
    this.resumeOnline();
    // the clocks are saved when the page is hidden or closed, too
    const keep = () => this.screen === 'game' && this.saveLocalGame();
    window.addEventListener('pagehide', keep);
    document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && keep());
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
    if (this.onlineMatch && !this.onlineMatch.gameResult) return this.enterOnline(this.onlineMatch.view);
    this.lobbyKind = kind;
    this.lobbyAutoSearch = autoSearch && kind === 'queue';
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
      avatar: p.avatarId,
      joinCode: this.joinCode,
      autoSearch: this.lobbyAutoSearch,
      play: (v) => this.enterOnline(v),
      menu: () => this.show(profiles.isOnboarded() ? 'menu' : 'onboarding'),
      toast: (m) => this.toast(m),
    });
    this.joinCode = undefined;
    this.lobbyAutoSearch = false;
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
    this.lesson = null;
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

  private toast(message: string, tone: 'ok' | 'warn' = 'ok'): void {
    const el = h('div', `toast toast-${tone}`, `${icon(tone === 'warn' ? 'shield' : 'check')}<span>${esc(message)}</span>`);
    el.setAttribute('role', 'status');
    document.body.append(el);
    setTimeout(() => el.classList.add('out'), 1800);
    setTimeout(() => el.remove(), 2300);
  }

  /** The piece set both sides are drawn with: the profile's choice (a starter set or a civilization). */
  private pieceStyle(): PieceStyle {
    return pieceStyle(profiles.get().look);
  }

  // ───────────────────────── modes: lessons and VS ─────────────────────────

  /** Tutorial: the lessons, with their first-completion reward and whether each is done. */
  private lessonPicker(): void {
    const lang = getLanguage() === 'tr' ? 'tr' : 'en';
    const done = profiles.get().progress.lessons;
    const count = LESSONS.filter((l) => done[l.id]).length;
    // the same window as Profile and Settings: kicker + engraved title, a sunken well, the stone foot bar
    const content = h(
      'div',
      'mode-pick lesson-pick w-lessons',
      `${windowHead(t('lesson.pickKicker'), t('lesson.pickTitle'))}
       <div class="w-lessons-body">
         <p class="mp-lead">${esc(t('lesson.pickLead'))}</p>
         <ol class="mode-list w-well">${LESSONS.map(
           (l, i) => `<li><button class="mode-opt" data-lesson="${l.id}">
              <span class="mode-no">${i + 1}</span>
              <span class="mode-text"><b>${esc(l.title[lang])}</b><small>${esc(l.task[lang])}</small></span>
              <span class="mode-state ${done[l.id] ? 'done' : ''}">${done[l.id] ? `${icon('check')}<span>${esc(t('lesson.done'))}</span>` : `<span>${esc(t('reward.gameShort', { n: GAME_POINTS.tutorial.lessonFirst }))}</span>`}</span>
            </button></li>`,
         ).join('')}</ol>
       </div>
       ${footBar(`<b>${esc(t('lesson.progress', { n: count, total: LESSONS.length }))}</b>`, plate(t('common.back'), { act: 'close', icon: 'back' }))}`,
    );
    content.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-lesson]');
      if (b) {
        this.closeModal();
        return void this.startLesson(b.dataset.lesson!);
      }
      if ((e.target as HTMLElement).closest('[data-act="close"]')) this.closeModal();
    });
    this.openModal(content, () => this.closeModal());
  }

  /** Opens a lesson: its position on the board, the task in the status, the learner's side only. */
  private async startLesson(id: string): Promise<void> {
    const l = lessonById(id);
    if (!l) return;
    this.lesson = l;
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
    if (!l) return;
    this.lessonMistakes++;
    audio.play('illegal');
    const lang = getLanguage() === 'tr' ? 'tr' : 'en';
    this.setCaption('refused', `<b>${esc(t('lesson.notYet'))}</b> ${esc(l.hint[lang])}`);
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
    const lang = getLanguage() === 'tr' ? 'tr' : 'en';
    const i = LESSONS.indexOf(l);
    const next = LESSONS[i + 1];
    const content = h(
      'div',
      'result result-victory lesson-result',
      `<div class="result-rays" aria-hidden="true"></div>
       <p class="result-kicker">${esc(t('lesson.kicker', { n: i + 1 }))}</p>
       <h2 style="--len:${[...t('lesson.complete')].length}">${esc(t('lesson.complete'))}</h2>
       <div class="result-divider" aria-hidden="true"></div>
       <p class="result-reason">${esc(l.title[lang])}${this.lessonMistakes ? ` · ${esc(t('lesson.mistakes', { n: this.lessonMistakes }))}` : ` · ${esc(t('lesson.flawless'))}`}</p>
       ${this.rewardHtml(report, 'tutorial')}
       <div class="modal-buttons">
         ${next ? plate(t('lesson.next'), { act: 'next', icon: 'next', gold: true }) : ''}
         ${plate(t('lesson.replay'), { act: 'replay', icon: 'restart', gold: !next })}
         ${plate(t('lesson.all'), { act: 'lessons', icon: 'history' })}
         ${plate(t('result.mainMenu'), { act: 'menu', icon: 'home' })}
       </div>`,
    );
    content.addEventListener('click', (e) => {
      const act = (e.target as HTMLElement).closest<HTMLElement>('[data-act]')?.dataset.act;
      if (!act) return;
      this.closeModal();
      if (act === 'next' && next) void this.startLesson(next.id);
      if (act === 'replay') void this.startLesson(l.id);
      if (act === 'lessons') {
        this.show('menu');
        this.lessonPicker();
      }
      if (act === 'menu') this.show('menu');
    });
    this.openModal(content, undefined, 'cinematic');
    this.unlockNotice(report.unlocked);
  }

  /**
   * What a lesson or match earned, every line naming its point type: game points (and the mode),
   * achievement points (and the achievement), achievements that moved closer, level, MMR.
   */
  private rewardHtml(r: Report | null, mode: 'tutorial' | 'single' | 'vs', note?: string): string {
    if (!r) return note ? `<p class="reward-note">${esc(note)}</p>` : '';
    const lang = getLanguage() === 'tr' ? 'tr' : 'en';
    const lines: string[] = [];
    if (r.duplicate) lines.push(`<li class="rw-none">${esc(t('reward.already'))}</li>`);
    for (const p of r.points) {
      if (p.source === 'short') lines.push(`<li class="rw-none">${esc(t('reward.short'))}</li>`);
      else lines.push(`<li class="rw-game"><span>${esc(t(`reward.src.${p.source}`, { mode: t(`pmode.${p.mode}`) }))}</span><b>${esc(t('reward.game', { n: p.amount }))}</b></li>`);
    }
    if (!r.duplicate && !r.points.length && mode === 'tutorial') lines.push(`<li class="rw-none">${esc(t('reward.lessonRepeat'))}</li>`);
    // milestones right under the game points (the list scrolls; these must not hide below achievements)
    if (r.levelAfter > r.levelBefore) lines.push(`<li class="rw-level"><b>${esc(t('result.levelUp', { n: r.levelAfter }))}</b></li>`);
    // starter piece sets that open at the level just reached
    for (const [set, lvl] of Object.entries(STARTER_SET_LEVELS)) {
      if (r.levelBefore < lvl && r.levelAfter >= lvl) lines.push(`<li class="rw-level rw-unlock"><b>${esc(t('reward.setUnlocked', { set: pieceSetName(set as PieceStyle) }))}</b></li>`);
    }
    // a game can complete many goals at once: the biggest few by name, the rest as one line (all in the Achievements tab)
    const awards = [...r.awards].sort((a, b) => b.points - a.points);
    const shown = awards.length > 3 ? awards.slice(0, 2) : awards;
    for (const a of shown) {
      const tierTag = a.achievement.tiers.length > 1 ? ` ${['I', 'II', 'III', 'IV'][a.tier] ?? a.tier + 1}` : '';
      lines.push(`<li class="rw-ach"><span>${esc(t('reward.achName', { name: a.achievement.name[lang] + tierTag }))}</span><b>${esc(t('reward.ach', { n: a.points }))}</b></li>`);
    }
    if (shown.length < awards.length) {
      const rest = awards.slice(shown.length);
      lines.push(`<li class="rw-ach rw-more"><span>${esc(t('reward.more', { n: rest.length }))}</span><b>${esc(t('reward.ach', { n: rest.reduce((s, a) => s + a.points, 0) }))}</b></li>`);
    }
    for (const a of r.advanced.slice(0, awards.length > 1 ? 1 : 2)) lines.push(`<li class="rw-adv"><span>${esc(a.achievement.name[lang])}</span><b>${esc(`${Math.min(a.value, a.target)} / ${a.target}`)}</b></li>`);
    if (r.rating?.after) {
      const before = r.rating.before?.mmr;
      const d = before === undefined ? 0 : r.rating.after.mmr - before;
      lines.push(`<li class="rw-mmr"><span>${esc(t('reward.mmr'))}</span><b>${esc(`${r.rating.after.mmr}${before === undefined ? '' : ` (${d >= 0 ? '+' : ''}${d})`}`)}</b></li>`);
    }
    return `<ul class="reward-list" aria-label="${esc(t('reward.title'))}">${lines.join('')}</ul>${note ? `<p class="reward-note">${esc(note)}</p>` : ''}`;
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
    this.rankedState = 'ready';
    this.paintRanked();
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
        afterReset: () => this.show('onboarding'),
        toast: (m) => this.toast(m),
        play: () => this.startMode('local'),
      },
      this.profileTab,
      this.profileColCat,
    );
    this.profileView = view;
    return view.render();
  }

  /**
   * Main menu, one shared panoramic layout for every civilization:
   *   scene layer – the profile's main-menu theme (a wallpaper, see profile/menuThemes.ts) across the
   *                 whole width; the floating king stays in view on every screen shape
   *   top bar     – the pawn mark + game name, PLAY / RANKED tabs, the player (opens the profile), exit
   *   dock        – full-width stone panel along the bottom (the open tab): the five mode cards (Play) or
   *                 the ranked record (Ranked); below them Profile (left), the main button (centre),
   *                 the civilization selector over Settings (right). The main button never moves.
   */
  private menuScreen(): HTMLElement {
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
          ${(['play', 'ranked'] as const)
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
      if (e.key === 'Enter' && i >= 0) this.startMode(this.playMode);
    });
    // a double click / double tap on a mode starts it straight away
    el.addEventListener('dblclick', (e) => {
      if ((e.target as HTMLElement).closest('.mm-mode')) this.startMode(this.playMode);
    });
    el.addEventListener('click', (e) => {
      const target = e.target as HTMLElement;
      const tab = target.closest<HTMLElement>('.mm-tab');
      if (tab) return selectTab(tab.dataset.tab as MenuTab);
      const mode = target.closest<HTMLElement>('.mm-mode');
      if (mode) return this.pickMode(mode);
      const act = target.closest<HTMLElement>('[data-act]')?.dataset.act;
      if (act === 'play') this.startMode(this.playMode);
      if (act === 'find-match') this.openLobby('queue', true);
      if (act === 'ranked-retry') this.loadRanked(true);
      if (act === 'profile') this.openProfile('profile');
      if (act === 'change-civ') return this.toggleCivMenu();
      const choose = target.closest<HTMLElement>('[data-civ-choose]')?.dataset.civChoose;
      if (choose) return this.chooseCiv(choose as CivilizationId);
      if (act === 'settings') this.show('settings');
      if (act === 'exit') {
        window.close();
        // a browser tab that the page did not open itself stays open: say how to leave
        if (!isDesktopShell()) window.setTimeout(() => !window.closed && this.toast(t('menu.exitWeb')), 150);
      }
      if (act === 'toggle-motion') settings.update({ backgroundMotion: !settings.get().backgroundMotion });
    });
    // the boards: filled from the server now, then kept current while the menu is open
    this.refreshBoards(true);
    const boardTimer = window.setInterval(() => this.refreshBoards(), BOARD_REFRESH_MS);
    const onVisible = () => document.visibilityState === 'visible' && this.refreshBoards();
    document.addEventListener('visibilitychange', onVisible);
    this.screenCleanup = () => {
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
      if (box) paintHall(box, kind, this.boards?.[kind] ?? [], state, { civ: p.civ, avatarId: p.avatarId });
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
      main.innerHTML = `${icon('play')}<span>${esc(t('menu.play'))}</span><span class="sr-only" id="mm-play-mode">${esc(t(`mode.${this.playMode}`))}</span>`;
      main.setAttribute('aria-describedby', 'mm-play-mode');
      body.innerHTML = `<div class="mm-modes" role="radiogroup" aria-label="${esc(t('mode.label'))}">${PLAY_MODES.map(
        (m) => `<button class="plate mm-mode ${this.playMode === m.id ? 'selected gold' : ''}" role="radio" aria-checked="${this.playMode === m.id}" tabindex="${this.playMode === m.id ? 0 : -1}" data-mode="${m.id}" title="${esc(t(`mode.${m.id}.desc`))}">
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
    this.show('menu');
    this.menuEl?.querySelector<HTMLElement>('.mm-civsel')?.focus();
    if (lookReset) this.toast(t('col.civReset', { civ: prevName, next: civName }));
    else if (avatar.changed) this.toast(t('setup.avatarSwitched', { avatar: findById(AVATARS, avatar.avatarId)?.name ?? t('setup.emblemAvatar'), civ: civName }));
    else this.toast(t('menu.civChanged', { civ: civName }));
  }

  private pickMode(b: HTMLElement, focus = false): void {
    this.setPlayMode(b.dataset.mode as PlayMode);
    b.parentElement!.querySelectorAll<HTMLElement>('.mm-mode').forEach((o) => {
      o.classList.toggle('selected', o === b);
      o.classList.toggle('gold', o === b);
      o.setAttribute('aria-checked', String(o === b));
      o.tabIndex = o === b ? 0 : -1;
    });
    const label = this.menuEl?.querySelector('#mm-play-mode');
    if (label) label.textContent = t(`mode.${this.playMode}`);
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
        .then((ack) => (ack.rating ? this.syncRating(ack.rating) : done('ready')))
        .catch(() => done('offline'));
    if (online.status === 'online') {
      void ask();
      this.rankedOff = () => undefined;
      return;
    }
    const off = online.on((e) => {
      if (e.type === 'welcome') {
        off();
        if (e.rating) this.syncRating(e.rating);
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

  private paintRanked(): void {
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
    const hotseat = this.matchMode === 'hotseat';
    const set = this.pieceStyle();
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
    const toggle = (key: 'showLegalMoves' | 'animations' | 'voiceLines' | 'backgroundMotion', ic: IconName, label: string, hint: string) =>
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
            ${audio.hasMusic ? slider('musicVolume', 'music', t('settings.music'), t('settings.musicHint')) : ''}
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
            ${toggle('backgroundMotion', 'image', t('settings.bgMotion'), t('settings.bgMotionHint'))}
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
      if (key === 'showLegalMoves' || key === 'animations' || key === 'voiceLines' || key === 'backgroundMotion') settings.update({ [key]: input.checked });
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
    this.local.onRejected = null;
    this.matchMode = saved.mode as SavedMode;
    this.setup = { ...this.setup, playerCiv: cfg.playerCiv, aiCiv: cfg.aiCiv, playerColor: cfg.playerColor, difficulty: cfg.difficulty, level: cfg.level };
    this.game = this.local;
    this.flipped = false;
    preloadPieceSets([this.pieceStyle()]);
    this.board.setOrientation(cfg.playerColor);
    this.startingClock = !!cfg.clock;
    this.show('game');
    this.startingClock = null;
    await this.local.start(cfg, saved.snap);
    // the rewards of a resumed game count under its first id, once
    this.resultId = saved.resultId;
    this.saveLocalGame();
  }

  private async startGame(): Promise<void> {
    const level = this.aiLevel();
    let cfg: GameConfig = { playerCiv: this.setup.playerCiv, aiCiv: this.setup.aiCiv, playerColor: this.setup.playerColor, difficulty: tierOf(level), level };
    this.lesson = null;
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
    this.show('game');
    this.startingClock = null;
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
    const clocked = onlineMode || (!lessonMode && this.game === this.local && (this.startingClock ?? this.local.hasClock));
    const art = (path: string) => (import.meta.env?.BASE_URL ?? './') + 'assets/' + path;
    // Each side hangs its civilization's own long banner (symbol, portrait in a laurel ring, name, side,
    // rank, seal laid over the plain cloth); the civilization's small banner hangs on its own rod outside it.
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
                ? t('lesson.coach')
                : t(`ai.${cfg.aiCiv}.${cfg.difficulty}`)
          : cleanUsername(pp.username) || t('game.you');
      const meta = [t(civ.nameKey), t(color === 'w' ? 'setup.white' : 'setup.black')];
      // same device: which side is the profile (and earns the rewards) and which is the guest
      if (hotseat) meta.unshift(t(who === 'ai' ? 'vs.guestTag' : 'vs.profileTag'));
      // the computer's exact level, against the computer
      const aiLevel = cfg.level ?? TIER_LEVEL[cfg.difficulty];
      if (who === 'ai' && !onlineMode && !hotseat && !lessonMode) meta.push(t('setup.levelShort', { n: aiLevel }));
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
              <span class="mb-portrait-wrap"><span class="strip-avatar mb-portrait" data-role="avatar-${who}"></span>
                <span class="turn-flag" data-role="turn-${who}">${icon('play')}<span>${esc(t('game.toMoveShort'))}</span></span></span>
              <span class="strip-text">
                <span class="strip-name uname" title="${esc(name)}">${esc(name)}</span>
                <span class="strip-meta"><span class="side-chip side-chip-${color === 'w' ? 'white' : 'black'}" aria-hidden="true"></span>${meta.map(esc).join(' · ')}${who === 'ai' && !onlineMode && !hotseat && !lessonMode ? `<span class="sr-only"> · ${esc(t('game.aiLevel', { level: t('setup.levelName', { n: aiLevel, tier: t(`difficulty.${cfg.difficulty}`) }) }))}</span>` : ''}</span>
              </span>
              <span class="mb-rank">${rankInsignia(title.id, 96, 'mb-insignia')}<span class="mb-rank-name">${esc(title.name)}</span></span>
            </div>
            <span class="mb-seal" aria-hidden="true"><img class="mb-seal-wreath" src="${laurel}" alt="" draggable="false"><img class="mb-seal-symbol" src="${symbol}" alt="" draggable="false"></span>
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
    if (clocked) el.dataset.clock = '';
    el.style.setProperty('--tool-grain', `url('${new URL(art('ui/match/tool-grain.webp'), document.baseURI).href}')`);
    el.innerHTML = `
      <header class="match-bar">
        <div class="match-brand"><i class="mb-line" aria-hidden="true"></i><span class="mb-mark" aria-hidden="true">${icon('crown')}</span><span lang="en">Chess Civilizations</span><i class="mb-line" aria-hidden="true"></i></div>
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
      <div class="match-backdrop" aria-hidden="true" data-cloak="${cloak}" style="--bd-base:${abs('ui/match/backdrop-base.webp')};--bd-hall:${hall ? absUrl(hall.soft) : 'none'};${hall ? `--cloak-l:${abs(`ui/match/cloak-left-${cloak}.webp`)};--cloak-r:${abs(`ui/match/cloak-right-${cloak}.webp`)}` : ''}">
        <i class="mbd-cloak mbd-cloak-l"></i><i class="mbd-cloak mbd-cloak-r"></i><i class="mbd-haze"></i>
      </div>
      <div class="match-layout match-col">
        ${banner('ai')}
        <div class="board-slot"><p class="board-caption" data-role="caption" role="status" aria-live="polite" hidden><span class="bc-ic"></span><span class="bc-text"></span></p></div>
        ${banner('player')}
      </div>
      <aside class="match-panel" aria-label="${esc(t('game.matchPanel'))}">
        ${
          clocked
            ? `<section class="mp-section mp-clocks" aria-label="${esc(t('online.clocks'))}">
            <div class="mp-clock" data-role="clock-ai"><span class="side-chip side-chip-${aiColor === 'w' ? 'white' : 'black'}" aria-hidden="true"></span><span class="mc-name uname"></span>${onlineMode ? `<span class="mc-net" data-role="opp-net"></span>` : ''}<time class="mc-time" role="timer" aria-live="off"></time></div>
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
                : lessonMode
                  ? toolButton(t('game.hint'), { act: 'hint', icon: 'bulb', attrs: 'data-role="hint"' })
                  : toolButton(t('game.takeBack'), { act: 'takeback', icon: 'undo', attrs: 'data-role="takeback"' }) +
                    toolButton(t('game.redo'), { act: 'redo', icon: 'redo', attrs: 'data-role="redo"' }) +
                    (hotseat ? '' : toolButton(t('game.hint'), { act: 'hint', icon: 'bulb', attrs: 'data-role="hint"' }))
            }
            ${toolButton(t('review.prev'), { act: 'review-prev', icon: 'prev', attrs: `data-role="review-prev" data-review-tool hidden aria-label="${esc(t('review.prevFull'))}" title="${esc(t('review.prevFull'))}"` })}
            ${toolButton(t('review.next'), { act: 'review-next', icon: 'next', attrs: `data-role="review-next" data-review-tool hidden aria-label="${esc(t('review.nextFull'))}" title="${esc(t('review.nextFull'))}"` })}
            ${toolButton(t('review.back'), { act: 'review-live', icon: 'live', attrs: `data-role="review-live" data-review-tool hidden aria-label="${esc(t('review.backFull'))}" title="${esc(t('review.backFull'))}"` })}
            ${toolButton(t('game.flipShort'), { act: 'flip', icon: 'flip', full: t('game.flip'), attrs: 'aria-pressed="false" data-role="flip"' })}
          </div>
        </div>
      </aside>`;
    el.querySelector('.board-slot')!.append(this.board.root);
    if (matchMedia('(max-width: 900px)').matches) {
      el.querySelector('.mp-moves')!.classList.add('collapsed');
      el.querySelector('[data-act="toggle-moves"]')!.setAttribute('aria-expanded', 'false');
    }
    // Banners: the opponent's civilization portrait in its laurel oval; your side your own picture in the same ring.
    const portrait = (civ: CivilizationId, g: 'man' | 'woman', alt: string) => `<img class="mb-face" src="${art(`civilizations/${civ}/portrait-${g}.webp`)}" alt="${esc(alt)}" draggable="false">`;
    el.querySelector('[data-role="avatar-ai"]')!.innerHTML = portrait(cfg.aiCiv, 'man', t(civilizations.get(cfg.aiCiv).nameKey));
    // your own side shows your profile picture – the chosen avatar of the civilization you play, else that
    // civilization's emblem – inside the same laurel ring as the opponent's portrait
    const own = profiles.get();
    const ownAvatar = findById(AVATARS, own.avatarId);
    const ownUrl = (ownAvatar && ownAvatar.civ === cfg.playerCiv ? assets.avatar(ownAvatar.id) : null) ?? assets.civImage(cfg.playerCiv, 'emblem');
    el.querySelector('[data-role="avatar-player"]')!.innerHTML = ownUrl
      ? `<span class="mb-medal ${ownAvatar && ownAvatar.civ === cfg.playerCiv ? 'is-avatar' : 'is-emblem'}"><img class="mb-face mb-face-own" src="${ownUrl}" alt="" draggable="false"><img class="mb-ring" src="${art('ui/match/portrait-ring.webp')}" alt="" draggable="false"></span>`
      : portrait(cfg.playerCiv, 'woman', '');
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
    const clockTimer = clocked ? window.setInterval(() => this.renderClocks(), 200) : 0;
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
      if (act === 'hint') void (lessonMode ? this.showLessonHint() : this.showHint());
      if (act === 'settings') this.show('settings');
      if (act === 'flip') this.flipBoard();
      if (act === 'toggle-moves') {
        const sec = el.querySelector<HTMLElement>('.mp-moves')!;
        const open = sec.classList.toggle('collapsed') === false;
        el.querySelector('[data-act="toggle-moves"]')!.setAttribute('aria-expanded', String(open));
      }
      if (act === 'restart') void (lessonMode && this.lesson ? this.startLesson(this.lesson.id) : this.confirmIfPlaying('game.confirmRestart', () => void this.game.restart()));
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
    if (this.matchMode === 'lesson' && by === 'player') this.completeLesson();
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
    const hotseat = this.matchMode === 'hotseat';
    const mover = hotseat ? eng.turn() : this.setup.playerColor;
    this.board.setMovable(playerTurn ? [...eng.pieces()].filter(([sq, p]) => p.color === mover && eng.legalMovesFrom(sq).length).map(([sq]) => sq) : []);
    const guestTurn = hotseat && !over && eng.turn() !== this.setup.playerColor;
    for (const [who, active] of [['ai', aiThinking || guestTurn], ['player', !over && playerTurn && !guestTurn]] as [string, boolean][]) {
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
    if (this.matchMode === 'lesson' && this.lesson && !reviewing) {
      const lang = getLanguage() === 'tr' ? 'tr' : 'en';
      title = this.lesson.title[lang];
      sub = this.lesson.task[lang];
      tone = 'turn';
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
    if (this.screen !== 'game' || !this.gameEls.clockAi) return;
    const om = this.matchMode === 'online' ? this.onlineMatch : null;
    const local = !om && this.matchMode !== 'lesson' && this.local.hasClock ? this.local : null;
    if (!om && !local) return;
    const me = this.setup.playerColor;
    const them: Color = me === 'w' ? 'b' : 'w';
    if (local) {
      this.gameEls.clockAi.querySelector('.mc-name')!.textContent = this.matchMode === 'hotseat' ? t('vs.guest') : t(`ai.${this.setup.aiCiv}.${this.setup.difficulty}`);
      this.gameEls.clockPlayer.querySelector('.mc-name')!.textContent = cleanUsername(profiles.get().username) || t('game.you');
    }
    for (const [el, c] of [[this.gameEls.clockAi, them], [this.gameEls.clockPlayer, me]] as [HTMLElement, Color][]) {
      const ms = om ? om.clockMs(c) : local!.clockMs(c);
      const txt = fmtClock(ms);
      const time = el.querySelector('time')!;
      if (time.textContent !== txt) time.textContent = txt;
      el.classList.toggle('running', om ? om.view.clocks.running === c && !om.gameResult : local!.runningClock() === c);
      el.classList.toggle('low', ms < 20_000);
    }
  }

  /** Lessons: the hint points at the piece to move and says what to do. */
  private showLessonHint(): void {
    const l = this.lesson;
    if (!l || !this.game.isPlayerTurn()) return;
    const lang = getLanguage() === 'tr' ? 'tr' : 'en';
    const a = l.answers[0];
    this.board.showHint(a.slice(0, 2) as Square, a.slice(2, 4) as Square);
    this.setCaption('hint', esc(l.hint[lang]));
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
      const victimCiv = this.pieceStyle();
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
    dialog.querySelector<HTMLElement>('button')?.focus({ preventScroll: true });
  }

  private closeModal(): void {
    this.modal?.remove();
    this.modal = null;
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
       <h2 style="--len:${[...t(`result.${r.outcome}`)].length}">${esc(t(`result.${r.outcome}`))}</h2>
       <div class="result-divider" aria-hidden="true"></div>
       <p class="result-reason">${esc(t(`reason.${r.reason}`, { who }))}</p>
       <p class="result-moves">${esc(t('result.moves', { n: r.fullMoves }))}</p>
       ${moveList}
       ${this.resultRewards()}
       <p class="result-rematch" data-role="rematch-note" role="status" aria-live="polite"></p>
       <div class="modal-buttons">
         ${buttons}
       </div>`,
    );
    const winnerColor = r.winner ?? this.setup.playerColor;
    const winCiv = this.civFor(winnerColor);
    const set = this.pieceStyle();
    const fig = content.querySelector<HTMLElement>('.result-figure')!;
    fig.style.cssText = civStyle(winCiv);
    fig.querySelector('img')!.src = pieceAsset(set, 'k', winnerColor);
    fig.style.setProperty('--fig', `url("${new URL(pieceAsset(set, 'k', winnerColor), document.baseURI).href}")`);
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
    if (this.lastReport?.unlocked.length) this.unlockNotice(this.lastReport.unlocked);
  }

  /** The reward lines of the result window (or why this game gives none). */
  private resultRewards(): string {
    const om = this.matchMode === 'online' ? this.onlineMatch : null;
    if (om) {
      const v = om.view;
      if (!v.rated) return this.rewardHtml(null, 'vs', t('reward.friendNone'));
      if (v.rating && 'aborted' in v.rating) return this.rewardHtml(null, 'vs', t('reward.aborted'));
      return this.lastReportFor === `ranked:${v.id}` ? this.rewardHtml(this.lastReport, 'vs') : this.rewardHtml(null, 'vs', t('reward.pending'));
    }
    if (this.matchMode === 'training') return this.rewardHtml(null, 'single', t('reward.positionNone'));
    const id = `${this.matchMode}:${this.resultId}`;
    if (this.lastReportFor !== id) return '';
    const note = this.matchMode === 'hotseat' ? t('reward.hotseatNote', { side: t(this.setup.playerColor === 'w' ? 'setup.white' : 'setup.black') }) : undefined;
    return this.rewardHtml(this.lastReport, this.matchMode === 'hotseat' ? 'vs' : 'single', note);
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
    await Promise.all([assets.preloadCivArt(), assets.preloadAvatars(AVATARS)]);
  }
}
