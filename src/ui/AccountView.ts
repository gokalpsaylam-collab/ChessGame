/**
 * Account window – three tabs:
 *
 *   Account   a guest signs in with Google or Apple (the provider's own page, in a popup or the system browser; no
 *             password of ours): a new identity turns the guest into the account, a known one moves this device
 *             to it. An account sees how it signs in and its masked address, signs out here or everywhere,
 *             downloads its data or deletes itself
 *   Games     the finished online games kept on the server, newest first; one opens on a board to step
 *             through, analyse, download as PGN, and to block or report the opponent
 *   Blocked   the players this one blocked (they never meet in the queue, rooms or as spectators)
 *
 * The account's progress travels with it (src/online/cloudSync.ts); a new account takes this device's
 * progress along.
 */
import { t, getLanguage } from '../i18n/i18n';
import { h, esc, icon } from './kit';
import { appBar, windowHead, footBar, plate, toggle } from './window';
import { BoardController } from '../board/BoardController';
import { boardLook } from '../profile/boardLook';
import type { PieceStyle } from '../board/pieceArt';
import { ChessEngine, type Square } from '../core/ChessEngine';
import { AnalysisPanel } from './AnalysisView';
import type { AccountInfo, ApiResult, ArchivedGame, OnlineClient, SignInProvider } from '../online/OnlineClient';
import { isNative } from '../platform/native';
import { legalLinks, signUpConsent } from './legal';

export type AccountTab = 'account' | 'games' | 'blocked';

export interface AccountDeps {
  client: OnlineClient;
  name: string;
  civ: string;
  avatar: string | null;
  tab: AccountTab;
  pieceStyle(): PieceStyle;
  boardId: string;
  toast(message: string): void;
  confirm(message: string): Promise<boolean>;
  openModal(content: HTMLElement, onBackdrop?: () => void, cls?: string): void;
  closeModal(): void;
  menu(): void;
  /** A finished online game to open straight on its report step (the result window's "Report or block"). */
  reportMatch?: string;
}

type GamesView = { at: 'list' } | { at: 'game'; game: ArchivedGame; ply: number } | { at: 'report'; game: ArchivedGame; ply: number };

const REPORT_REASONS = ['cheating', 'abuse', 'name', 'other'] as const;
/** How long a sign-in attempt is waited for, and how often it is asked about. */
const SIGN_IN_WAIT_MS = 10 * 60_000;
const POLL_MS = 1500;

/** The providers' marks, as their sign-in button guidelines ask (Google's four-colour G, Apple's logo). */
const GOOGLE_MARK = `<svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>`;
const APPLE_MARK = `<svg viewBox="0 0 384 512" aria-hidden="true"><path fill="currentColor" d="M318.7 268.7c-.2-36.7 16.4-64.4 50-84.8-18.8-26.9-47.2-41.7-84.7-44.6-35.5-2.8-74.3 20.7-88.5 20.7-15 0-49.4-19.7-76.4-19.7C63.3 141.2 4 184.8 4 273.5q0 39.3 14.4 81.2c12.8 36.7 59 126.7 107.2 125.2 25.2-.6 43-17.9 75.8-17.9 31.8 0 48.3 17.9 76.4 17.9 48.6-.7 90.4-82.5 102.6-119.3-65.2-30.7-61.7-90-61.7-91.9zm-56.6-164.2c27.3-32.4 24.8-61.9 24-72.5-24.1 1.4-52 16.4-67.9 34.9-17.5 19.8-27.8 44.3-25.6 71.9 26.1 2 49.9-11.4 69.5-34.3z"/></svg>`;
const MARK: Record<SignInProvider, string> = { google: GOOGLE_MARK, apple: APPLE_MARK };

export class AccountView {
  private el!: HTMLElement;
  private tab: AccountTab;
  private providers: ApiResult<Record<SignInProvider, boolean>> | null = null;
  private checkingProviders = false;
  /** A sign-in under way on the provider's page. */
  private pending: { provider: SignInProvider; id: string; popup: Window | null; until: number; timer: number } | null = null;
  private error = '';
  private busy = false;
  private games: ArchivedGame[] = [];
  private gamesMore = false;
  private gamesLoaded = false;
  private gamesView: GamesView = { at: 'list' };
  private blocked: { id: string; name: string; civ: string }[] | null = null;
  private reportReason: (typeof REPORT_REASONS)[number] = 'cheating';
  private reportBlock = true;
  private board: BoardController | null = null;
  private analysis = new AnalysisPanel();
  private off: (() => void) | null = null;

  constructor(private deps: AccountDeps) {
    this.tab = deps.tab;
  }

  render(): HTMLElement {
    this.el = h('section', 'account-screen w-screen w-fit');
    this.el.addEventListener('click', (e) => void this.onClick(e));
    this.el.addEventListener('input', (e) => this.onInput(e.target as HTMLInputElement));
    this.el.addEventListener('change', (e) => this.onInput(e.target as HTMLInputElement));
    this.el.addEventListener('keydown', (e) => {
      if (this.gamesView.at !== 'game' || this.tab !== 'games') return;
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'Home' || e.key === 'End') this.stepKey(e);
    });
    this.off = this.deps.client.on((e) => {
      if (e.type === 'account' || e.type === 'status') this.paint();
    });
    this.paint();
    void this.deps.client.ensureSession(this.deps.name, this.deps.civ, this.deps.avatar).then(async () => {
      // from a game's result window: that game, on the report step (reason, block too)
      if (this.deps.reportMatch) {
        this.tab = 'games';
        await this.openGame(this.deps.reportMatch);
        const v = this.gamesView;
        if (v.at === 'game' && !v.game.opponent.deleted) this.gamesView = { at: 'report', game: v.game, ply: v.ply };
        return this.paint();
      }
      return this.openTab(this.tab);
    });
    return this.el;
  }

  dispose(): void {
    this.off?.();
    this.stopWaiting();
  }

  // ───────────────────────── input ─────────────────────────

  private onInput(input: HTMLInputElement): void {
    const role = input.dataset?.role;
    if (role === 'reason') this.reportReason = input.value as (typeof REPORT_REASONS)[number];
    if (role === 'report-block') this.reportBlock = input.checked;
  }

  private stepKey(e: KeyboardEvent): void {
    const v = this.gamesView;
    if (v.at !== 'game') return;
    const n = v.game.moves?.length ?? 0;
    const ply = e.key === 'ArrowLeft' ? v.ply - 1 : e.key === 'ArrowRight' ? v.ply + 1 : e.key === 'Home' ? 0 : e.key === 'End' ? n : v.ply;
    if (ply === v.ply) return;
    e.preventDefault();
    this.showPly(Math.max(0, Math.min(n, ply)));
  }

  // ───────────────────────── actions ─────────────────────────

  private async onClick(e: Event): Promise<void> {
    const target = e.target as HTMLElement;
    const tab = target.closest<HTMLElement>('[data-tab]')?.dataset.tab as AccountTab | undefined;
    if (tab) return this.openTab(tab);
    const plyEl = target.closest<HTMLElement>('[data-ply]');
    if (plyEl) return this.showPly(Number(plyEl.dataset.ply));
    const gameEl = target.closest<HTMLElement>('[data-game]');
    if (gameEl) return this.openGame(gameEl.dataset.game!);
    const el = target.closest<HTMLElement>('[data-act]');
    const act = el?.dataset.act;
    switch (act) {
      case 'close':
      case 'back':
        return this.deps.menu();
      case 'retry-providers':
        return this.loadProviders(true);
      case 'sign-in':
        return this.signInWith(el!.dataset.provider as SignInProvider);
      case 'sign-in-cancel':
        this.stopWaiting();
        return this.paint();
      case 'delete':
        if (!(await this.deps.confirm(t('account.deleteConfirm')))) return;
        return this.result(await this.deps.client.deleteAccount(), () => this.deps.toast(t('account.done.deleted')));
      case 'delete-guest':
        if (!(await this.deps.confirm(t('account.deleteGuestConfirm')))) return;
        return this.result(await this.deps.client.deleteAccount(), () => this.deps.toast(t('account.deleted')));
      case 'logout':
      case 'logout-all':
        if (!(await this.deps.confirm(t(act === 'logout' ? 'account.logoutConfirm' : 'account.logoutAllConfirm')))) return;
        return this.result(await this.deps.client.logout(act === 'logout-all'), () => this.deps.toast(t('account.signedOut')));
      case 'export':
        return this.exportData();
      case 'more':
        return this.loadGames(true);
      case 'games-back':
        this.gamesView = { at: 'list' };
        this.board = null;
        // opened straight on a game (from a result window): the list is fetched now
        if (!this.gamesLoaded) return this.loadGames(false);
        return this.paint();
      case 'step':
        if (this.gamesView.at === 'game') this.showPly(this.gamesView.ply + Number(el!.dataset.d));
        return;
      case 'analyse':
        return this.analyse();
      case 'pgn':
        return this.downloadPgn();
      case 'block':
      case 'report':
        return this.blockOrReport(act);
      case 'report-send':
        return this.sendReport();
      case 'report-cancel':
        if (this.gamesView.at === 'report') this.gamesView = { at: 'game', game: this.gamesView.game, ply: this.gamesView.ply };
        return this.paint();
      case 'unblock':
        return this.unblock(el!.dataset.id!);
    }
  }

  private async openTab(tab: AccountTab): Promise<void> {
    this.tab = tab;
    this.error = '';
    this.paint();
    if (tab === 'account' && !this.deps.client.account && !this.pending) await this.loadProviders();
    if (tab === 'games' && !this.gamesLoaded) await this.loadGames(false);
    if (tab === 'blocked') await this.loadBlocked();
  }

  private async loadProviders(retry = false): Promise<void> {
    if (this.checkingProviders || this.busy || this.pending) return;
    this.checkingProviders = true;
    this.providers = null;
    this.error = '';
    this.paint();
    try {
      const { client, name, civ, avatar } = this.deps;
      if (retry) await client.ensureSession(name, civ, avatar);
      this.providers = await client.providers();
    } finally {
      this.checkingProviders = false;
      this.paint();
    }
  }

  private async run<T>(p: Promise<ApiResult<T>>): Promise<ApiResult<T>> {
    this.busy = true;
    this.error = '';
    this.paint();
    try {
      const r = await p;
      if (!r.ok) this.error = this.errorText(r.error);
      return r;
    } finally {
      this.busy = false;
      this.paint();
    }
  }

  private errorText(code: string): string {
    const key = `account.err.${code}`;
    const text = t(key);
    return text === key ? t('account.err.generic') : text;
  }

  private home(): void {
    this.error = '';
  }

  private result(r: ApiResult, ok: () => void): void {
    if (r.ok) {
      this.home();
      ok();
      if (!this.deps.client.account && this.tab === 'account') void this.loadProviders(true);
    } else this.error = this.errorText(r.error);
    this.paint();
  }

  /** Opens the provider's page (a popup on the web, the system browser in the apps) and waits for its answer. */
  private async signInWith(provider: SignInProvider): Promise<void> {
    if (this.busy || this.pending || !this.providers?.ok || !this.providers.body[provider]) return;
    const app = isNative();
    // the popup opens on the click itself (browsers block one opened later), then goes to the provider
    const popup = app ? null : window.open('', 'cc-signin', 'popup,width=480,height=680');
    if (!app && !popup) {
      this.error = t('account.err.popup_blocked');
      return this.paint();
    }
    const r = await this.run(this.deps.client.startSignIn(provider, app ? 'app' : 'web', getLanguage() === 'tr' ? 'tr' : 'en'));
    if (!r.ok) {
      popup?.close();
      return;
    }
    if (popup) popup.location.href = r.body.url;
    else window.open(r.body.url, '_blank');
    this.pending = { provider, id: r.body.id, popup, until: Date.now() + SIGN_IN_WAIT_MS, timer: 0 };
    this.paint();
    this.pending.timer = window.setTimeout(() => void this.poll(), POLL_MS);
  }

  private async poll(closedOnce = false): Promise<void> {
    const p = this.pending;
    if (!p) return;
    const r = await this.deps.client.pollSignIn(p.id);
    if (this.pending !== p) return;
    if (!r.ok) {
      this.stopWaiting();
      if (r.error !== 'cancelled') this.error = this.errorText(r.error);
      return this.paint();
    }
    if (r.body.result !== 'pending') {
      this.stopWaiting();
      this.error = '';
      this.deps.toast(t(r.body.result === 'account_created' ? 'account.done.account_created' : 'account.done.signed_in'));
      // a new player on this device: its games and blocks are someone else's now
      this.gamesLoaded = false;
      this.games = [];
      this.blocked = null;
      return this.paint();
    }
    // the popup was closed before the provider answered: one more look, then stop waiting
    const closed = !!p.popup && p.popup.closed;
    if ((closed && closedOnce) || Date.now() > p.until) {
      this.stopWaiting();
      return this.paint();
    }
    p.timer = window.setTimeout(() => void this.poll(closed), closed ? 1200 : POLL_MS);
  }

  private stopWaiting(): void {
    if (!this.pending) return;
    clearTimeout(this.pending.timer);
    this.pending = null;
  }

  private async exportData(): Promise<void> {
    this.busy = true;
    this.paint();
    const text = await this.deps.client.exportData();
    this.busy = false;
    this.paint();
    if (!text) return this.deps.toast(t('account.err.generic'));
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    a.download = 'chess-civilizations-data.json';
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  // ───────────────────────── games ─────────────────────────

  private async loadGames(more: boolean): Promise<void> {
    const before = more ? this.games.at(-1)?.endedAt : undefined;
    const r = await this.run(this.deps.client.archive(before));
    if (!r.ok) return;
    this.games = more ? [...this.games, ...r.body.matches] : r.body.matches;
    this.gamesMore = r.body.more;
    this.gamesLoaded = true;
    this.paint();
  }

  private async openGame(id: string): Promise<void> {
    this.busy = true;
    this.paint();
    const game = await this.deps.client.archived(id);
    this.busy = false;
    if (!game?.moves) {
      this.error = t('account.err.generic');
      return this.paint();
    }
    this.gamesView = { at: 'game', game, ply: game.moves.length };
    this.board = null;
    this.paint();
  }

  /** The archived game's position after `ply` moves, on the board. */
  private showPly(ply: number): void {
    const v = this.gamesView;
    if (v.at !== 'game' || !v.game.moves) return;
    const n = v.game.moves.length;
    v.ply = Math.max(0, Math.min(n, ply));
    const eng = new ChessEngine(v.game.startFen);
    for (const m of v.game.moves.slice(0, v.ply)) eng.moveUci(m.uci);
    const b = this.board!;
    b.clearHint();
    b.pieces.render(eng.pieces());
    b.markState(eng.history().at(-1) ?? null, eng.isCheck() ? eng.kingSquare(eng.turn()) : null);
    for (const li of this.el.querySelectorAll<HTMLElement>('[data-ply]')) {
      const on = Number(li.dataset.ply) === v.ply;
      li.classList.toggle('current', on);
      li.setAttribute('aria-current', on ? 'step' : 'false');
    }
    const out = this.el.querySelector('[data-role="ply"]');
    if (out) out.textContent = t('account.plyOf', { n: v.ply, of: n });
    this.el.querySelector<HTMLElement>('.acc-moves .current')?.scrollIntoView({ block: 'nearest' });
  }

  private names(g: ArchivedGame): { w: string; b: string } {
    const me = this.deps.client.me?.name ?? this.deps.name;
    const opp = this.oppName(g);
    return g.you === 'w' ? { w: me, b: opp } : { w: opp, b: me };
  }

  private oppName(g: ArchivedGame): string {
    return g.opponent.deleted ? t('account.deletedPlayer') : g.opponent.name;
  }

  private analyse(): void {
    const v = this.gamesView;
    if (v.at !== 'game' || !v.game.moves || v.game.moves.length < 2) return;
    this.analysis.open({
      startFen: v.game.startFen!,
      moves: v.game.moves.map((m) => m.uci),
      names: this.names(v.game),
      opening: null,
      openModal: (c, onBackdrop, cls) => this.deps.openModal(c, onBackdrop, cls),
      closeModal: () => this.deps.closeModal(),
      showMoment: (m) => {
        this.showPly(m.ply);
        if (m.bestUci) this.board?.showHint(m.bestUci.slice(0, 2) as Square, m.bestUci.slice(2, 4) as Square);
      },
    });
  }

  private pgn(g: ArchivedGame): string {
    const d = new Date(g.endedAt);
    const n = this.names(g);
    const head: Record<string, string> = {
      Event: t(g.kind === 'queue' ? 'mode.online' : 'mode.friend'),
      Site: 'Chess Civilizations',
      Date: `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`,
      White: n.w,
      Black: n.b,
      Result: g.result,
      TimeControl: (() => {
        const [m, s] = g.tc.split('+').map(Number);
        return `${m * 60}+${s}`;
      })(),
    };
    if (g.startFen && !g.startFen.startsWith('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w')) {
      head.SetUp = '1';
      head.FEN = g.startFen;
    }
    const start = new ChessEngine(g.startFen);
    let no = Number(g.startFen?.split(' ')[5]) || 1;
    let white = start.turn() === 'w';
    const parts: string[] = [];
    (g.moves ?? []).forEach((m, i) => {
      if (white) parts.push(`${no}.`);
      else if (i === 0) parts.push(`${no}...`);
      parts.push(m.san);
      if (!white) no++;
      white = !white;
    });
    const body = parts.join(' ');
    return `${Object.entries(head).map(([k, v]) => `[${k} "${v.replace(/"/g, "'")}"]`).join('\n')}\n\n${body} ${g.result}\n`;
  }

  private downloadPgn(): void {
    const v = this.gamesView;
    if (v.at !== 'game') return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([this.pgn(v.game)], { type: 'application/x-chess-pgn' }));
    const d = new Date(v.game.endedAt);
    a.download = `chess-civilizations-${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}.pgn`;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  private async blockOrReport(act: 'block' | 'report'): Promise<void> {
    const v = this.gamesView;
    if (v.at !== 'game') return;
    if (act === 'report') {
      this.gamesView = { at: 'report', game: v.game, ply: v.ply };
      this.board = null;
      return this.paint();
    }
    if (!(await this.deps.confirm(t('account.blockConfirm', { name: this.oppName(v.game) })))) return;
    const r = await this.run(this.deps.client.block(v.game.opponent.id));
    if (r.ok) {
      this.blocked = null;
      this.deps.toast(t('account.blockedNow', { name: this.oppName(v.game) }));
    }
  }

  private async sendReport(): Promise<void> {
    const v = this.gamesView;
    if (v.at !== 'report') return;
    const r = await this.run(this.deps.client.report({ playerId: v.game.opponent.id, matchId: v.game.id, reason: this.reportReason, block: this.reportBlock }));
    if (!r.ok) return;
    if (this.reportBlock) this.blocked = null;
    this.deps.toast(t('account.reported'));
    this.gamesView = { at: 'game', game: v.game, ply: v.ply };
    this.board = null;
    this.paint();
  }

  private async loadBlocked(): Promise<void> {
    const r = await this.run(this.deps.client.blocks());
    if (r.ok) this.blocked = r.body.blocked;
    this.paint();
  }

  private async unblock(id: string): Promise<void> {
    const r = await this.run(this.deps.client.unblock(id));
    if (r.ok) {
      this.blocked = (this.blocked ?? []).filter((b) => b.id !== id);
      this.deps.toast(t('account.unblocked'));
      this.paint();
    }
  }

  // ───────────────────────── layout ─────────────────────────

  private paint(focus = ''): void {
    if (!this.el) return;
    const net = this.deps.client.status;
    const acc = this.deps.client.account;
    const keepFocus = !focus && document.activeElement instanceof HTMLElement && this.el.contains(document.activeElement) ? document.activeElement : null;
    const keepSel = keepFocus?.dataset.role ? `[data-role="${keepFocus.dataset.role}"]` : keepFocus?.dataset.act ? `[data-act="${keepFocus.dataset.act}"]` : keepFocus?.dataset.tab ? `[data-tab="${keepFocus.dataset.tab}"]` : '';
    const status =
      net === 'unavailable'
        ? this.deps.client.banned
          ? `<b>${esc(t('net.banned'))}</b><span>${esc(t('net.bannedNote'))}</span>`
          : `<b>${esc(t('net.unavailable'))}</b><span>${esc(t('account.offlineNote'))}</span>`
        : acc
          ? `<b>${esc(t('account.signedInAs'))}</b><span class="uname">${esc(this.deps.client.me?.name ?? this.deps.name)}</span>`
          : `<b>${esc(t('account.guest'))}</b><span>${esc(t('account.guestNote'))}</span>`;
    const tabs = toggle(
      'tab',
      [
        { value: 'account', label: t('account.tab.account') },
        { value: 'games', label: t('account.tab.games') },
        { value: 'blocked', label: t('account.tab.blocked') },
      ],
      this.tab,
      t('account.title'),
    );
    const body = this.tab === 'account' ? this.accountHTML(acc ?? null) : this.tab === 'games' ? this.gamesHTML() : this.blockedHTML();
    this.el.innerHTML = `
      ${appBar(t('account.section'))}
      <div class="w-window acc-window">
        ${windowHead(t('account.kicker'), t('account.title'), tabs)}
        <div class="w-body acc-body" aria-busy="${this.busy}">${body}</div>
        ${footBar(status, plate(t('common.back'), { act: 'back', icon: 'back' }))}
      </div>`;
    this.mountBoard();
    const sel = focus || keepSel;
    if (sel) this.el.querySelector<HTMLElement>(sel)?.focus({ preventScroll: true });
  }

  private errorHTML(): string {
    return this.error ? `<p class="acc-error" role="alert">${icon('shield')}<span>${esc(this.error)}</span></p>` : '';
  }

  private accountHTML(acc: AccountInfo | null): string {
    const dis = this.busy || this.deps.client.status === 'unavailable' ? 'disabled' : '';
    if (acc) {
      const since = new Date(acc.since).toLocaleDateString(getLanguage() === 'tr' ? 'tr-TR' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
      const via = `<span class="acc-via acc-via-${acc.provider}">${MARK[acc.provider]}<span>${acc.provider === 'google' ? 'Google' : 'Apple'}</span></span>`;
      return `<div class="acc-grid">
          <div class="lb-card acc-card w-well">
            <h3 class="lb-h">${icon('shield')}<span>${esc(t('account.yours'))}</span></h3>
            <dl class="acc-facts">
              <div><dt>${esc(t('account.via'))}</dt><dd>${via}</dd></div>
              <div><dt>${esc(t('account.email'))}</dt><dd class="${acc.email ? '' : 'acc-none'}">${esc(acc.email ?? t('account.none'))}</dd></div>
              <div><dt>${esc(t('account.since'))}</dt><dd>${esc(since)}</dd></div>
            </dl>
            <p class="lb-hint">${esc(t('account.syncNote'))} ${esc(t('account.providerNote'))}</p>
          </div>
          <div class="lb-card acc-card w-well">
            <h3 class="lb-h">${esc(t('account.devices'))}</h3>
            ${this.errorHTML()}
            <div class="lb-actions acc-col">
              ${plate(t('account.logout'), { act: 'logout', icon: 'exit', attrs: dis })}
              ${plate(t('account.logoutAll'), { act: 'logout-all', icon: 'exit', attrs: dis })}
              ${plate(t('account.export'), { act: 'export', icon: 'history', attrs: dis })}
            </div>
            <button class="w-link-danger" data-act="delete" ${dis}>${icon('close')}<span>${esc(t('account.delete'))}</span></button>
          </div>
        </div>`;
    }
    // a guest: sign in with Google or Apple
    const p = this.pending;
    const methods = this.providers?.ok ? this.providers.body : null;
    const availability = this.providers === null ? t('account.loading')
      : !this.providers.ok ? this.errorText(this.providers.error)
      : !methods?.apple && !methods?.google ? t('account.err.accounts_unavailable')
      : !methods?.apple ? t('account.appleUnavailable')
      : !methods.google ? t('account.googleUnavailable') : '';
    const buttons = p
      ? `<div class="sso-wait" role="status"><span class="sso-spin" aria-hidden="true"></span><p>${esc(t(p.popup ? 'account.waitPopup' : 'account.waitBrowser').replace('{provider}', p.provider === 'google' ? 'Google' : 'Apple'))}</p>
          <button class="w-link" data-act="sign-in-cancel">${icon('close')}<span>${esc(t('common.cancel'))}</span></button></div>`
      : `<div class="sso">${(['apple', 'google'] as const)
          .map((x) => `<button class="sso-btn sso-${x}" data-act="sign-in" data-provider="${x}" ${methods?.[x] ? dis : 'disabled'}>${MARK[x]}<span>${esc(t(`account.continueWith.${x}`))}</span></button>`)
          .join('')}</div>
        ${availability ? `<p class="lb-hint" role="status">${esc(availability)}
          ${this.providers ? `<button class="w-link" data-act="retry-providers" ${this.busy ? 'disabled' : ''}>${esc(t('menu.retry'))}</button>` : ''}</p>` : ''}`;
    return `<div class="acc-grid">
        <div class="lb-card acc-card w-well">
          <h3 class="lb-h">${esc(t('account.signInTitle'))}</h3>
          <p class="acc-lead">${esc(t('account.ssoLead'))}</p>
          ${buttons}
          ${this.errorHTML()}
          ${signUpConsent()}
          <p class="lb-hint">${esc(t('account.ssoNote'))}</p>
        </div>
        <div class="lb-card acc-card w-well">
          <h3 class="lb-h">${esc(t('account.whyTitle'))}</h3>
          <ul class="acc-list">${['account.why1', 'account.why2', 'account.why3', 'account.why4'].map((k) => `<li>${icon('check')}<span>${esc(t(k))}</span></li>`).join('')}</ul>
          <div class="lb-actions acc-col">${plate(t('account.export'), { act: 'export', icon: 'history', attrs: dis })}</div>
          <button class="w-link-danger" data-act="delete-guest" ${dis}>${icon('close')}<span>${esc(t('account.deleteGuest'))}</span></button>
          ${legalLinks()}
        </div>
      </div>`;
  }

  private resultOf(g: ArchivedGame): 'win' | 'loss' | 'draw' {
    if (g.result === '1/2-1/2') return 'draw';
    return (g.result === '1-0') === (g.you === 'w') ? 'win' : 'loss';
  }

  private gamesHTML(): string {
    const v = this.gamesView;
    if (v.at === 'report') {
      const g = v.game;
      return `<div class="lb-card acc-card w-well">
          <h3 class="lb-h">${esc(t('account.reportTitle', { name: this.oppName(g) }))}</h3>
          <fieldset class="acc-reasons"><legend>${esc(t('account.reportWhy'))}</legend>
            ${REPORT_REASONS.map((r) => `<label class="acc-radio"><input type="radio" name="reason" data-role="reason" value="${r}" ${this.reportReason === r ? 'checked' : ''}><span>${esc(t(`account.reason.${r}`))}</span></label>`).join('')}
          </fieldset>
          <label class="acc-check"><input type="checkbox" data-role="report-block" ${this.reportBlock ? 'checked' : ''}><span>${esc(t('account.reportAlsoBlock'))}</span></label>
          <p class="lb-hint">${esc(t('account.reportNote'))}</p>
          ${this.errorHTML()}
          <div class="lb-actions">${plate(t('account.reportSend'), { act: 'report-send', gold: true, icon: 'shield', attrs: this.busy ? 'disabled' : '' })}${plate(t('common.cancel'), { act: 'report-cancel', icon: 'close' })}</div>
        </div>`;
    }
    if (v.at === 'game') {
      const g = v.game;
      const moves = g.moves ?? [];
      const pairs: string[] = [];
      for (let i = 0; i < moves.length; i += 2)
        pairs.push(`<li><span class="acc-no">${i / 2 + 1}.</span><button data-ply="${i + 1}">${esc(moves[i].san)}</button>${moves[i + 1] ? `<button data-ply="${i + 2}">${esc(moves[i + 1].san)}</button>` : ''}</li>`);
      const res = this.resultOf(g);
      return `<div class="acc-replay">
          <div class="acc-board" data-role="board"></div>
          <div class="acc-side">
            <p class="acc-vs"><b class="uname">${esc(this.oppName(g))}</b> · <span class="acc-res acc-${res}">${esc(t(`account.res.${res}`))}</span></p>
            <p class="lb-meta">${esc(this.meta(g))}</p>
            <div class="acc-nav">
              ${plate('', { act: 'step', icon: 'back', attrs: `data-d="-1000" aria-label="${esc(t('account.first'))}"` })}
              ${plate('', { act: 'step', icon: 'back', attrs: `data-d="-1" aria-label="${esc(t('account.prev'))}"` })}
              <output data-role="ply" class="acc-ply"></output>
              ${plate('', { act: 'step', icon: 'next', attrs: `data-d="1" aria-label="${esc(t('account.next'))}"` })}
              ${plate('', { act: 'step', icon: 'next', attrs: `data-d="1000" aria-label="${esc(t('account.last'))}"` })}
            </div>
            <ol class="acc-moves" aria-label="${esc(t('account.moves'))}"><li><button data-ply="0">${esc(t('account.start'))}</button></li>${pairs.join('')}</ol>
            ${this.errorHTML()}
            <div class="lb-actions acc-col">
              ${moves.length >= 2 ? plate(t('analysis.open'), { act: 'analyse', gold: true, icon: 'target' }) : ''}
              ${plate(t('online.downloadPgn'), { act: 'pgn', icon: 'history' })}
              ${g.opponent.deleted ? '' : plate(t('account.block'), { act: 'block', icon: 'close' })}
              ${g.opponent.deleted ? '' : plate(t('account.report'), { act: 'report', icon: 'shield' })}
              ${plate(t('account.backToList'), { act: 'games-back', icon: 'back' })}
            </div>
          </div>
        </div>`;
    }
    if (!this.gamesLoaded) return `<div class="lb-card w-well acc-empty">${this.busy ? `<span class="lb-spinner" aria-hidden="true"></span>` : ''}<p>${esc(this.error || t('account.loading'))}</p></div>`;
    if (!this.games.length) return `<div class="lb-card w-well acc-empty"><p>${esc(t('account.noGames'))}</p><p class="lb-hint">${esc(t('account.archiveNote'))}</p></div>`;
    const rows = this.games
      .map((g) => {
        const res = this.resultOf(g);
        const d = new Date(g.endedAt).toLocaleDateString(getLanguage() === 'tr' ? 'tr-TR' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
        const delta = g.rating ? g.rating.after - g.rating.before : null;
        return `<li><button class="acc-game" data-game="${esc(g.id)}">
            <span class="acc-res acc-${res}">${esc(t(`account.res.${res}`))}</span>
            <b class="uname">${esc(this.oppName(g))}</b>
            <span class="acc-meta">${esc(this.meta(g))}</span>
            ${delta != null ? `<span class="acc-delta ${delta >= 0 ? 'up' : 'down'}">${delta >= 0 ? '+' : ''}${delta}</span>` : ''}
            <time datetime="${new Date(g.endedAt).toISOString()}">${esc(d)}</time>
          </button></li>`;
      })
      .join('');
    return `<div class="lb-card w-well acc-games-card">
        <ul class="acc-games">${rows}</ul>
        ${this.errorHTML()}
        ${this.gamesMore ? `<div class="lb-actions">${plate(t('account.more'), { act: 'more', icon: 'next', attrs: this.busy ? 'disabled' : '' })}</div>` : ''}
        <p class="lb-hint">${esc(t('account.archiveNote'))}</p>
      </div>`;
  }

  private meta(g: ArchivedGame): string {
    const parts = [g.tc, t(g.rated ? 'lobby.rated' : 'lobby.private')];
    if (g.reason) parts.push(t(`account.reasonEnd.${g.reason}`) !== `account.reasonEnd.${g.reason}` ? t(`account.reasonEnd.${g.reason}`) : g.reason);
    parts.push(t('account.movesN', { n: Math.ceil(g.plies / 2) }));
    return parts.join(' · ');
  }

  private blockedHTML(): string {
    if (this.blocked === null) return `<div class="lb-card w-well acc-empty">${this.busy ? `<span class="lb-spinner" aria-hidden="true"></span>` : ''}<p>${esc(this.error || t('account.loading'))}</p></div>`;
    if (!this.blocked.length) return `<div class="lb-card w-well acc-empty"><p>${esc(t('account.noBlocked'))}</p><p class="lb-hint">${esc(t('account.blockNote'))}</p></div>`;
    return `<div class="lb-card w-well">
        <ul class="acc-blocked">${this.blocked.map((b) => `<li><b class="uname">${esc(b.name)}</b>${plate(t('account.unblock'), { act: 'unblock', cls: 'sm', attrs: `data-id="${esc(b.id)}" ${this.busy ? 'disabled' : ''}` })}</li>`).join('')}</ul>
        ${this.errorHTML()}
        <p class="lb-hint">${esc(t('account.blockNote'))}</p>
      </div>`;
  }

  /** The replay board: a real board, not interactive, in the player's own look. */
  private mountBoard(): void {
    const v = this.gamesView;
    const host = this.el.querySelector<HTMLElement>('[data-role="board"]');
    if (!host || v.at !== 'game') return;
    if (!this.board) {
      this.board = new BoardController();
      this.board.setInteractive(false);
      const style = this.deps.pieceStyle();
      this.board.pieces.setCivResolver(() => style);
      this.board.setLook(boardLook(this.deps.boardId));
      this.board.setOrientation(v.game.you);
    }
    host.append(this.board.root);
    this.showPly(v.ply);
  }
}
