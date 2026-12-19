/**
 * Account window – three tabs:
 *
 *   Account   a guest signs up (an e-mail address and a phone number, and a password) or signs in (with either); an
 *             account sees its masked addresses, adds or changes one, changes its password, signs out
 *             here or everywhere, downloads its data or deletes itself (with its password)
 *   Games     the finished online games kept on the server, newest first; one opens on a board to step
 *             through, analyse, download as PGN, and to block or report the opponent
 *   Blocked   the players this one blocked (they never meet in the queue, rooms or as spectators)
 *
 * The account's progress travels with it (src/online/cloudSync.ts); a sign-up takes this device's
 * progress along (`cloudSave`).
 */
import { t, getLanguage } from '../i18n/i18n';
import { h, esc, icon } from './kit';
import { appBar, windowHead, footBar, plate, toggle } from './window';
import { BoardController } from '../board/BoardController';
import { boardLook } from '../profile/boardLook';
import type { PieceStyle } from '../board/pieceArt';
import { ChessEngine, type Square } from '../core/ChessEngine';
import { AnalysisPanel } from './AnalysisView';
import type { AccountInfo, ApiResult, ArchivedGame, OnlineClient } from '../online/OnlineClient';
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
  /** This device's progress, as a sign-up carries it to the new account. */
  cloudSave(): unknown;
  /** A finished online game to open straight on its report step (the result window's "Report or block"). */
  reportMatch?: string;
}

type Step =
  | { at: 'home' }
  | { at: 'contact'; kind: 'email' | 'phone' }
  | { at: 'password' }
  | { at: 'delete' };

type GamesView = { at: 'list' } | { at: 'game'; game: ArchivedGame; ply: number } | { at: 'report'; game: ArchivedGame; ply: number };

const REPORT_REASONS = ['cheating', 'abuse', 'name', 'other'] as const;

export class AccountView {
  private el!: HTMLElement;
  private tab: AccountTab;
  private step: Step = { at: 'home' };
  /** A guest's form: sign up or sign in. */
  private mode: 'signup' | 'login' | 'reset' = 'signup';
  /** Forgotten password: ask for a code by e-mail, then type it with the new password. */
  private resetStage: 'ask' | 'code' = 'ask';
  /** Whether the server mails reset codes (null until asked). */
  private resetOk: boolean | null = null;
  private code = '';
  private id = '';
  /** Sign-up: the phone number (the e-mail address is `id`). */
  private phone = '';
  private password = '';
  private newPassword = '';
  private value = '';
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
      if (e.key !== 'Enter') return;
      const role = (e.target as HTMLElement).dataset?.role;
      if (role === 'id' || role === 'phone' || role === 'pw' || role === 'pw2' || role === 'value' || role === 'code') {
        e.preventDefault();
        this.el.querySelector<HTMLButtonElement>('[data-primary]:not([disabled])')?.click();
      }
    });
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
  }

  // ───────────────────────── input ─────────────────────────

  private onInput(input: HTMLInputElement): void {
    const role = input.dataset?.role;
    if (role === 'id') this.id = input.value;
    if (role === 'phone') this.phone = input.value;
    if (role === 'pw') this.password = input.value;
    if (role === 'pw2') this.newPassword = input.value;
    if (role === 'code') this.code = input.value;
    if (role === 'value') this.value = input.value;
    if (role === 'reason') this.reportReason = input.value as (typeof REPORT_REASONS)[number];
    if (role === 'report-block') this.reportBlock = input.checked;
    this.refreshButtons();
  }

  private refreshButtons(): void {
    const s = this.step;
    const primary = this.el.querySelector<HTMLButtonElement>('[data-primary]');
    if (!primary) return;
    const pwOk = [...this.password].length >= (s.at === 'home' && this.mode === 'signup' ? 8 : 1);
    const email = this.id.includes('@') && this.id.trim().length >= 5;
    const ready =
      s.at === 'home' && this.mode === 'reset'
        ? this.resetStage === 'ask'
          ? email
          : email && this.code.replace(/\s/g, '').length === 6 && [...this.newPassword].length >= 8
        : s.at === 'home'
        ? this.mode === 'signup'
          ? this.id.includes('@') && this.id.trim().length >= 5 && this.phone.replace(/\D/g, '').length >= 7 && pwOk
          : this.id.trim().length >= 5 && pwOk
        : s.at === 'contact' ? this.value.trim().length >= 5 && pwOk : s.at === 'password' ? pwOk && [...this.newPassword].length >= 8 : pwOk;
    primary.toggleAttribute('disabled', !ready || this.busy || this.deps.client.status === 'unavailable');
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
    const mode = target.closest<HTMLElement>('[data-mode]')?.dataset.mode as 'signup' | 'login' | undefined;
    if (mode) {
      this.mode = mode;
      this.error = '';
      if (mode === 'login') void this.checkReset();
      return this.paint(`[data-mode="${mode}"]`);
    }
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
      case 'signup':
        return this.signUp();
      case 'login':
        return this.signIn();
      case 'forgot':
        this.mode = 'reset';
        this.resetStage = 'ask';
        this.error = '';
        if (!this.id.includes('@')) this.id = '';
        return this.paint('[data-role="id"]');
      case 'reset-send':
      case 'reset-again':
        return this.sendResetCode();
      case 'reset-confirm':
        return this.confirmReset();
      case 'reset-back':
        this.mode = 'login';
        this.resetStage = 'ask';
        this.code = '';
        this.newPassword = '';
        this.error = '';
        return this.paint('[data-role="id"]');
      case 'save-contact':
        return this.saveContact();
      case 'save-password':
        return this.savePassword();
      case 'delete-now':
        return this.deleteNow();
      case 'restart':
        this.home();
        return this.paint();
      case 'contact-phone':
      case 'contact-email':
        this.home();
        this.step = { at: 'contact', kind: act === 'contact-phone' ? 'phone' : 'email' };
        return this.paint('[data-role="value"]');
      case 'password':
        this.home();
        this.step = { at: 'password' };
        return this.paint('[data-role="pw"]');
      case 'delete':
        this.home();
        this.step = { at: 'delete' };
        return this.paint('[data-role="pw"]');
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
    if (tab === 'games' && !this.gamesLoaded) await this.loadGames(false);
    if (tab === 'blocked') await this.loadBlocked();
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

  /** Back to the account's own page; typed passwords are forgotten. */
  private home(): void {
    this.step = { at: 'home' };
    this.password = '';
    this.newPassword = '';
    this.value = '';
    this.error = '';
  }

  private result(r: ApiResult, ok: () => void): void {
    if (r.ok) {
      this.home();
      ok();
    } else this.error = this.errorText(r.error);
    this.paint();
  }

  private async signUp(): Promise<void> {
    const r = await this.run(this.deps.client.signUp(this.id.trim(), this.phone.trim(), this.password, this.deps.cloudSave()));
    if (!r.ok) return this.paint('[data-role="pw"]');
    this.home();
    this.id = '';
    this.phone = '';
    this.deps.toast(t('account.done.account_created'));
    this.paint();
  }

  private async signIn(): Promise<void> {
    const r = await this.run(this.deps.client.signIn(this.id.trim(), this.password));
    if (!r.ok) {
      this.password = '';
      return this.paint('[data-role="pw"]');
    }
    this.home();
    this.id = '';
    this.deps.toast(t('account.done.signed_in'));
    // a new player on this device: its games and blocks are someone else's now
    this.gamesLoaded = false;
    this.games = [];
    this.blocked = null;
    this.paint();
  }

  /** Asks the server once whether it mails reset codes (the sign-in form offers the link then). */
  private async checkReset(): Promise<void> {
    if (this.resetOk !== null) return;
    this.resetOk = await this.deps.client.resetAvailable().catch(() => false);
    this.paint();
  }

  private async sendResetCode(): Promise<void> {
    const r = await this.run(this.deps.client.requestReset(this.id.trim(), getLanguage() === 'tr' ? 'tr' : 'en'));
    if (!r.ok) return this.paint('[data-role="id"]');
    this.resetStage = 'code';
    this.code = '';
    this.paint('[data-role="code"]');
  }

  private async confirmReset(): Promise<void> {
    const email = this.id.trim();
    const pw = this.newPassword;
    const r = await this.run(this.deps.client.confirmReset(email, this.code.replace(/\s/g, ''), pw));
    if (!r.ok) return this.paint('[data-role="code"]');
    // the new password signs this device in at once
    this.password = pw;
    this.code = '';
    this.newPassword = '';
    this.resetStage = 'ask';
    this.mode = 'login';
    const s = await this.run(this.deps.client.signIn(email, pw));
    this.password = '';
    if (!s.ok) return this.paint('[data-role="pw"]');
    this.home();
    this.id = '';
    this.deps.toast(t('account.done.password_reset'));
    this.gamesLoaded = false;
    this.games = [];
    this.blocked = null;
    this.paint();
  }

  private async saveContact(): Promise<void> {
    const s = this.step;
    if (s.at !== 'contact') return;
    const r = await this.run(this.deps.client.setContact(s.kind, this.value.trim(), this.password));
    this.result(r, () => this.deps.toast(t('account.done.changed')));
  }

  private async savePassword(): Promise<void> {
    const r = await this.run(this.deps.client.setPassword(this.password, this.newPassword));
    this.result(r, () => this.deps.toast(t('account.done.password')));
  }

  private async deleteNow(): Promise<void> {
    const r = await this.run(this.deps.client.deleteAccount(this.password));
    this.result(r, () => this.deps.toast(t('account.done.deleted')));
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
    this.refreshButtons();
  }

  private errorHTML(): string {
    return this.error ? `<p class="acc-error" role="alert">${icon('shield')}<span>${esc(this.error)}</span></p>` : '';
  }

  private accountHTML(acc: AccountInfo | null): string {
    const s = this.step;
    const dis = this.busy || this.deps.client.status === 'unavailable' ? 'disabled' : '';
    const pwField = (label: string, role: 'pw' | 'pw2', value: string, auto: string, hint = '') =>
      `<label class="lb-field"><span>${esc(label)}</span><input data-role="${role}" class="lb-input" type="password" autocomplete="${auto}" value="${esc(value)}" maxlength="128"></label>${hint ? `<p class="lb-hint">${esc(hint)}</p>` : ''}`;
    const actions = (primary: string, cancel = true) => `<div class="lb-actions">${primary}${cancel ? plate(t('common.cancel'), { act: 'restart', icon: 'close' }) : ''}</div>`;

    if (s.at === 'contact') {
      const phone = s.kind === 'phone';
      const has = acc && (phone ? acc.phone : acc.email);
      return `<div class="lb-card acc-card w-well">
          <h3 class="lb-h">${esc(t(has ? (phone ? 'account.changePhone' : 'account.changeEmail') : phone ? 'account.addPhone' : 'account.addEmail'))}</h3>
          <p class="acc-lead">${esc(t(phone ? 'account.changePhoneLead' : 'account.changeEmailLead'))}</p>
          <label class="lb-field"><span>${esc(t(phone ? 'account.newPhone' : 'account.newEmail'))}</span>${
            phone
              ? `<input data-role="value" class="lb-input" type="tel" inputmode="tel" autocomplete="tel" value="${esc(this.value)}" maxlength="24" placeholder="0532 123 45 67">`
              : `<input data-role="value" class="lb-input" type="email" inputmode="email" autocomplete="email" autocapitalize="off" spellcheck="false" value="${esc(this.value)}" maxlength="254" placeholder="ad@ornek.com">`
          }</label>
          ${pwField(t('account.password'), 'pw', this.password, 'current-password')}
          ${this.errorHTML()}
          ${actions(plate(t('account.saveChange'), { act: 'save-contact', gold: true, icon: 'check', attrs: `data-primary ${dis}` }))}
        </div>`;
    }
    if (s.at === 'password') {
      return `<div class="lb-card acc-card w-well">
          <h3 class="lb-h">${esc(t('account.changePassword'))}</h3>
          <p class="acc-lead">${esc(t('account.passwordLead'))}</p>
          ${pwField(t('account.currentPassword'), 'pw', this.password, 'current-password')}
          ${pwField(t('account.newPassword'), 'pw2', this.newPassword, 'new-password', t('account.passwordHint'))}
          ${this.errorHTML()}
          ${actions(plate(t('account.saveChange'), { act: 'save-password', gold: true, icon: 'check', attrs: `data-primary ${dis}` }))}
        </div>`;
    }
    if (s.at === 'delete') {
      return `<div class="lb-card acc-card acc-danger w-well">
          <h3 class="lb-h">${esc(t('account.deleteTitle'))}</h3>
          <ul class="acc-list">${['account.deleteWhat1', 'account.deleteWhat2', 'account.deleteWhat3', 'account.deleteWhat4'].map((k) => `<li>${esc(t(k))}</li>`).join('')}</ul>
          <p class="acc-lead">${esc(t('account.deleteLead'))}</p>
          ${pwField(t('account.password'), 'pw', this.password, 'current-password')}
          ${this.errorHTML()}
          ${actions(plate(t('account.delete'), { act: 'delete-now', cls: 'danger', icon: 'shield', attrs: `data-primary ${dis}` }))}
        </div>`;
    }
    if (acc) {
      const since = new Date(acc.since).toLocaleDateString(getLanguage() === 'tr' ? 'tr-TR' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
      const fact = (label: string, value: string | null, act: string) =>
        `<div><dt>${esc(label)}</dt><dd class="${value ? '' : 'acc-none'}">${esc(value ?? t('account.none'))}</dd><dd>${plate(t(value ? 'account.change' : 'account.add'), { act, cls: 'sm', attrs: dis })}</dd></div>`;
      return `<div class="acc-grid">
          <div class="lb-card acc-card w-well">
            <h3 class="lb-h">${icon('shield')}<span>${esc(t('account.yours'))}</span></h3>
            <dl class="acc-facts">
              ${fact(t('account.email'), acc.email, 'contact-email')}
              ${fact(t('account.phone'), acc.phone, 'contact-phone')}
              <div><dt>${esc(t('account.since'))}</dt><dd>${esc(since)}</dd></div>
            </dl>
            <p class="lb-hint">${esc(t('account.syncNote'))} ${esc(t('account.ownNote'))}</p>
          </div>
          <div class="lb-card acc-card w-well">
            <h3 class="lb-h">${esc(t('account.devices'))}</h3>
            ${this.errorHTML()}
            <div class="lb-actions acc-col">
              ${plate(t('account.changePassword'), { act: 'password', icon: 'shield', attrs: dis })}
              ${plate(t('account.logout'), { act: 'logout', icon: 'exit', attrs: dis })}
              ${plate(t('account.logoutAll'), { act: 'logout-all', icon: 'exit', attrs: dis })}
              ${plate(t('account.export'), { act: 'export', icon: 'history', attrs: dis })}
            </div>
            <button class="w-link-danger" data-act="delete" ${dis}>${icon('close')}<span>${esc(t('account.delete'))}</span></button>
          </div>
        </div>`;
    }
    // a guest: sign up or sign in
    if (this.mode === 'reset') return this.resetHTML(dis);
    const up = this.mode === 'signup';
    const modeToggle = `<div class="segmented lb-seg" role="tablist" aria-label="${esc(t('account.signInTitle'))}">
        ${(['signup', 'login'] as const).map((m) => `<button class="seg-opt ${this.mode === m ? 'selected' : ''}" role="tab" data-mode="${m}" aria-selected="${this.mode === m}"><span class="seg-title">${esc(t(`account.mode.${m}`))}</span></button>`).join('')}
      </div>`;
    return `<div class="acc-grid">
        <div class="lb-card acc-card w-well">
          <h3 class="lb-h">${esc(t('account.signInTitle'))}</h3>
          ${modeToggle}
          <p class="acc-lead">${esc(t(up ? 'account.signUpLead' : 'account.loginLead'))}</p>
          ${
            up
              ? `<label class="lb-field"><span>${esc(t('account.email'))}</span><input data-role="id" class="lb-input" type="email" inputmode="email" autocomplete="email" autocapitalize="off" spellcheck="false" value="${esc(this.id)}" maxlength="254" placeholder="ad@ornek.com"></label>
          <label class="lb-field"><span>${esc(t('account.phone'))}</span><input data-role="phone" class="lb-input" type="tel" inputmode="tel" autocomplete="tel" value="${esc(this.phone)}" maxlength="32" placeholder="0532 123 45 67"></label>`
              : `<label class="lb-field"><span>${esc(t('account.id'))}</span><input data-role="id" class="lb-input" type="text" inputmode="email" autocomplete="username" autocapitalize="off" spellcheck="false" value="${esc(this.id)}" maxlength="254" placeholder="ad@ornek.com · 0532 123 45 67"></label>`
          }
          ${up ? `<p class="lb-hint">${esc(t('account.idHint'))}</p>` : ''}
          ${pwField(t('account.password'), 'pw', this.password, up ? 'new-password' : 'current-password', up ? t('account.passwordHint') : '')}
          ${this.errorHTML()}
          <div class="lb-actions${up ? ' acc-consent-row' : ''}">${up ? signUpConsent() : ''}${plate(t(up ? 'account.signUp' : 'account.signIn'), { act: up ? 'signup' : 'login', gold: true, icon: 'next', attrs: `data-primary ${dis}` })}</div>
          ${up ? '' : this.resetOk ? `<button class="w-link acc-forgot" data-act="forgot">${icon('lock')}<span>${esc(t('account.forgotLink'))}</span></button><p class="lb-hint">${esc(t('account.signInNote'))}</p>` : `<p class="lb-hint">${esc(t('account.signInNote'))} ${esc(t('account.forgot'))}</p>`}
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

  /** Forgotten password: the e-mail address, then the mailed code and the new password. */
  private resetHTML(dis: string): string {
    const sent = this.resetStage === 'code';
    const back = `<button class="w-link" data-act="reset-back">${icon('back')}<span>${esc(t('account.resetBack'))}</span></button>`;
    return `<div class="acc-grid acc-grid-one">
        <div class="lb-card acc-card w-well acc-reset">
          <h3 class="lb-h">${esc(t('account.resetTitle'))}</h3>
          <ol class="acc-steps" aria-hidden="true"><li class="${sent ? 'done' : 'on'}">1</li><li class="${sent ? 'on' : ''}">2</li></ol>
          ${
            sent
              ? `<p class="acc-lead">${esc(t('account.resetSentLead')).replace('{email}', `<b>${esc(this.id.trim())}</b>`)}</p>
          <label class="lb-field"><span>${esc(t('account.resetCode'))}</span><input data-role="code" class="lb-input acc-code" type="text" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9 ]*" value="${esc(this.code)}" maxlength="7" placeholder="123456"></label>
          <label class="lb-field"><span>${esc(t('account.newPassword'))}</span><input data-role="pw2" class="lb-input" type="password" autocomplete="new-password" value="${esc(this.newPassword)}" maxlength="128"></label>
          <p class="lb-hint">${esc(t('account.passwordHint'))}</p>
          ${this.errorHTML()}
          <div class="lb-actions">${plate(t('account.resetConfirm'), { act: 'reset-confirm', gold: true, icon: 'next', attrs: `data-primary ${dis}` })}</div>
          <div class="acc-reset-links"><button class="w-link" data-act="reset-again" ${dis}>${icon('restart')}<span>${esc(t('account.resetAgain'))}</span></button>${back}</div>`
              : `<p class="acc-lead">${esc(t('account.resetLead'))}</p>
          <label class="lb-field"><span>${esc(t('account.email'))}</span><input data-role="id" class="lb-input" type="email" inputmode="email" autocomplete="email" autocapitalize="off" spellcheck="false" value="${esc(this.id)}" maxlength="254" placeholder="ad@ornek.com"></label>
          ${this.errorHTML()}
          <div class="lb-actions">${plate(t('account.resetSend'), { act: 'reset-send', gold: true, icon: 'next', attrs: `data-primary ${dis}` })}</div>
          <div class="acc-reset-links">${back}</div>
          <p class="lb-hint">${esc(t('account.resetPhoneNote'))}</p>`
          }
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
