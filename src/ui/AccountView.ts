/**
 * Account window – three tabs:
 *
 *   Account   a guest signs up (phone code, then e-mail code) or signs in (a code to either address);
 *             an account sees its masked addresses, changes one (a code to the new address and one to
 *             the other address), signs out here or everywhere, downloads its data or deletes itself
 *             (codes to both addresses)
 *   Games     the finished online games kept on the server, newest first; one opens on a board to step
 *             through, analyse, download as PGN, and to block or report the opponent
 *   Blocked   the players this one blocked (they never meet in the queue, rooms or as spectators)
 *
 * Everything shown comes from the server; nothing about the account is kept on the device but the session.
 */
import { t, getLanguage } from '../i18n/i18n';
import { h, esc, icon } from './kit';
import { appBar, windowHead, footBar, plate, toggle } from './window';
import { BoardController } from '../board/BoardController';
import { boardLook } from '../profile/boardLook';
import type { PieceStyle } from '../board/pieceArt';
import { ChessEngine, type Square } from '../core/ChessEngine';
import { AnalysisPanel } from './AnalysisView';
import type { AccountInfo, ApiResult, ArchivedGame, CodeChannel, CodePurpose, OnlineClient } from '../online/OnlineClient';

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
}

type Step =
  | { at: 'home' }
  /** Signing up: the phone is proven, the e-mail address comes next. */
  | { at: 'email' }
  | { at: 'change'; channel: CodeChannel }
  | { at: 'delete' }
  | { at: 'code'; purpose: CodePurpose; channel: CodeChannel; to: string; sentTo: string; confirmTo?: string; resendAt: number };

type GamesView = { at: 'list' } | { at: 'game'; game: ArchivedGame; ply: number } | { at: 'report'; game: ArchivedGame; ply: number };

const REPORT_REASONS = ['cheating', 'abuse', 'name', 'other'] as const;

export class AccountView {
  private el!: HTMLElement;
  private tab: AccountTab;
  private step: Step = { at: 'home' };
  private channel: CodeChannel = 'sms';
  private phone = '+90 ';
  private email = '';
  private code = '';
  private confirmCode = '';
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
  private ticker = 0;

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
      if (role === 'addr' || role === 'code' || role === 'confirm') {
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
    this.ticker = window.setInterval(() => this.tick(), 1000);
    this.paint();
    void this.deps.client.ensureSession(this.deps.name, this.deps.civ, this.deps.avatar).then(() => this.openTab(this.tab));
    return this.el;
  }

  dispose(): void {
    this.off?.();
    clearInterval(this.ticker);
  }

  // ───────────────────────── input ─────────────────────────

  private onInput(input: HTMLInputElement): void {
    const role = input.dataset?.role;
    if (role === 'addr') {
      if (this.addrChannel() === 'sms') this.phone = input.value;
      else this.email = input.value;
    }
    if (role === 'code') this.code = input.value.replace(/\D/g, '').slice(0, 6);
    if (role === 'confirm') this.confirmCode = input.value.replace(/\D/g, '').slice(0, 6);
    if (role === 'reason') this.reportReason = input.value as (typeof REPORT_REASONS)[number];
    if (role === 'report-block') this.reportBlock = input.checked;
    if (role === 'code' || role === 'confirm') {
      if (input.value !== (role === 'code' ? this.code : this.confirmCode)) input.value = role === 'code' ? this.code : this.confirmCode;
    }
    this.refreshButtons();
  }

  /** The channel of the address field on screen. */
  private addrChannel(): CodeChannel {
    const s = this.step;
    if (s.at === 'email') return 'email';
    if (s.at === 'change') return s.channel;
    return this.channel;
  }

  private refreshButtons(): void {
    const s = this.step;
    const primary = this.el.querySelector<HTMLButtonElement>('[data-primary]');
    if (!primary) return;
    const ready =
      s.at === 'code' ? this.code.length === 6 && (!s.confirmTo || this.confirmCode.length === 6) : s.at === 'delete' ? true : (this.addrChannel() === 'sms' ? this.phone : this.email).trim().length > 4;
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
    const ch = target.closest<HTMLElement>('[data-channel]')?.dataset.channel as CodeChannel | undefined;
    if (ch) {
      this.channel = ch;
      this.error = '';
      return this.paint(`[data-channel="${ch}"]`);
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
      case 'send':
        return this.send();
      case 'resend':
        return this.resend();
      case 'verify':
        return this.verify();
      case 'restart':
        this.step = { at: 'home' };
        this.error = '';
        return this.paint();
      case 'change-phone':
      case 'change-email':
        this.step = { at: 'change', channel: act === 'change-phone' ? 'sms' : 'email' };
        this.error = '';
        return this.paint('[data-role="addr"]');
      case 'delete':
        this.step = { at: 'delete' };
        this.error = '';
        return this.paint();
      case 'delete-guest':
        if (!(await this.deps.confirm(t('account.deleteGuestConfirm')))) return;
        return this.result(await this.deps.client.deleteGuest(), () => this.deps.toast(t('account.deleted')));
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
      if (!r.ok) this.error = this.errorText(r.error, r);
      return r;
    } finally {
      this.busy = false;
      this.paint();
    }
  }

  private errorText(code: string, r: { retryMs?: number; attemptsLeft?: number }): string {
    if (code === 'too_soon' && r.retryMs) return t('account.err.too_soon_s', { s: Math.ceil(r.retryMs / 1000) });
    if (code === 'invalid_code' && r.attemptsLeft != null) return t('account.err.invalid_code_left', { n: r.attemptsLeft });
    const key = `account.err.${code}`;
    const text = t(key);
    return text === key ? t('account.err.generic') : text;
  }

  private result(r: ApiResult, ok: () => void): void {
    if (r.ok) {
      this.step = { at: 'home' };
      this.error = '';
      ok();
    } else this.error = this.errorText(r.error, r);
    this.paint();
  }

  /** Sends the code(s) for what the step on screen asks for. */
  private async send(): Promise<void> {
    const s = this.step;
    const lang = getLanguage();
    let req: { purpose: CodePurpose; channel?: CodeChannel; to?: string };
    if (s.at === 'home') req = { purpose: 'login', channel: this.channel, to: this.channel === 'sms' ? this.phone.trim() : this.email.trim() };
    else if (s.at === 'email') req = { purpose: 'signup', channel: 'email', to: this.email.trim() };
    else if (s.at === 'change') req = { purpose: 'change', channel: s.channel, to: s.channel === 'sms' ? this.phone.trim() : this.email.trim() };
    else if (s.at === 'delete') req = { purpose: 'delete' };
    else return;
    const r = await this.run(this.deps.client.requestCode({ ...req, lang }));
    if (!r.ok) return;
    this.code = '';
    this.confirmCode = '';
    this.step = {
      at: 'code',
      purpose: req.purpose,
      channel: req.channel ?? 'sms',
      to: req.to ?? '',
      sentTo: r.body.to,
      confirmTo: r.body.confirmTo,
      resendAt: Date.now() + r.body.resendMs,
    };
    this.paint('[data-role="code"]');
  }

  private async resend(): Promise<void> {
    const s = this.step;
    if (s.at !== 'code') return;
    const r = await this.run(this.deps.client.requestCode({ purpose: s.purpose, channel: s.channel, to: s.to || undefined, lang: getLanguage() }));
    if (r.ok) {
      this.step = { ...s, resendAt: Date.now() + r.body.resendMs };
      this.deps.toast(t('account.codeResent'));
      this.paint('[data-role="code"]');
    }
  }

  private async verify(): Promise<void> {
    const s = this.step;
    if (s.at !== 'code') return;
    const r = await this.run(
      this.deps.client.verify({ purpose: s.purpose, channel: s.channel, to: s.to || undefined, code: this.code, ...(s.confirmTo ? { confirmCode: this.confirmCode } : {}), lang: getLanguage() }),
    );
    if (!r.ok) {
      this.code = '';
      return this.paint('[data-role="code"]');
    }
    const res = r.body.result;
    this.code = '';
    this.confirmCode = '';
    if (res === 'next') {
      this.step = { at: 'email' };
      return this.paint('[data-role="addr"]');
    }
    this.step = { at: 'home' };
    this.deps.toast(t(`account.done.${res}`));
    // a new player on this device: its games and blocks are someone else's now
    this.gamesLoaded = false;
    this.games = [];
    this.blocked = null;
    this.paint();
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

  private tick(): void {
    const s = this.step;
    const out = this.el.querySelector<HTMLElement>('[data-role="resend"]');
    if (!out || s.at !== 'code') return;
    const left = Math.ceil((s.resendAt - Date.now()) / 1000);
    out.toggleAttribute('disabled', left > 0 || this.busy);
    out.querySelector('span')!.textContent = left > 0 ? t('account.resendIn', { s: left }) : t('account.resend');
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
        ? `<b>${esc(t('net.unavailable'))}</b><span>${esc(t('account.offlineNote'))}</span>`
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
    this.tick();
  }

  private errorHTML(): string {
    return this.error ? `<p class="acc-error" role="alert">${icon('shield')}<span>${esc(this.error)}</span></p>` : '';
  }

  private accountHTML(acc: AccountInfo | null): string {
    const s = this.step;
    const dis = this.busy || this.deps.client.status === 'unavailable' ? 'disabled' : '';
    const addrField = (channel: CodeChannel, label: string) =>
      channel === 'sms'
        ? `<label class="lb-field"><span>${esc(label)}</span><input data-role="addr" class="lb-input" type="tel" inputmode="tel" autocomplete="tel" value="${esc(this.phone)}" maxlength="24" placeholder="+90 5XX XXX XX XX"></label>
           <p class="lb-hint">${esc(t('account.phoneHint'))}</p>`
        : `<label class="lb-field"><span>${esc(label)}</span><input data-role="addr" class="lb-input" type="email" inputmode="email" autocomplete="email" autocapitalize="off" spellcheck="false" value="${esc(this.email)}" maxlength="254" placeholder="ad@ornek.com"></label>`;

    if (s.at === 'code') {
      const two = !!s.confirmTo;
      return `<div class="lb-card acc-card w-well">
          <h3 class="lb-h">${esc(t(`account.codeTitle.${s.purpose}`))}</h3>
          <p class="acc-lead">${esc(t(two ? 'account.codeSentTwo' : 'account.codeSent', { to: s.sentTo, other: s.confirmTo ?? '' }))}</p>
          <label class="lb-field"><span>${esc(two ? t('account.codeFor', { to: s.sentTo }) : t('account.code'))}</span>
            <input data-role="code" class="lb-input acc-code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]*" maxlength="6" value="${esc(this.code)}" placeholder="••••••"></label>
          ${two ? `<label class="lb-field"><span>${esc(t('account.codeFor', { to: s.confirmTo! }))}</span><input data-role="confirm" class="lb-input acc-code" inputmode="numeric" autocomplete="off" pattern="[0-9]*" maxlength="6" value="${esc(this.confirmCode)}" placeholder="••••••"></label>` : ''}
          ${this.errorHTML()}
          <p class="lb-hint">${esc(t('account.codeHint'))}</p>
          <div class="lb-actions">
            ${plate(t(s.purpose === 'delete' ? 'account.deleteNow' : 'account.verify'), { act: 'verify', gold: s.purpose !== 'delete', cls: s.purpose === 'delete' ? 'danger' : '', icon: 'check', attrs: `data-primary ${dis}` })}
            ${plate(t('account.resend'), { act: 'resend', icon: 'restart', attrs: 'data-role="resend" disabled' })}
            ${plate(t('account.startOver'), { act: 'restart', icon: 'back' })}
          </div>
        </div>`;
    }
    if (s.at === 'email') {
      return `<div class="lb-card acc-card w-well">
          <p class="acc-steps"><span class="done">${icon('check')}${esc(t('account.stepPhone'))}</span><span class="now">${esc(t('account.stepEmail'))}</span></p>
          <h3 class="lb-h">${esc(t('account.emailTitle'))}</h3>
          <p class="acc-lead">${esc(t('account.emailLead'))}</p>
          ${addrField('email', t('account.email'))}
          ${this.errorHTML()}
          <div class="lb-actions">${plate(t('account.sendCode'), { act: 'send', gold: true, icon: 'next', attrs: `data-primary ${dis}` })}${plate(t('account.startOver'), { act: 'restart', icon: 'back' })}</div>
        </div>`;
    }
    if (s.at === 'change') {
      return `<div class="lb-card acc-card w-well">
          <h3 class="lb-h">${esc(t(s.channel === 'sms' ? 'account.changePhone' : 'account.changeEmail'))}</h3>
          <p class="acc-lead">${esc(t(s.channel === 'sms' ? 'account.changePhoneLead' : 'account.changeEmailLead'))}</p>
          ${addrField(s.channel, t(s.channel === 'sms' ? 'account.newPhone' : 'account.newEmail'))}
          ${this.errorHTML()}
          <div class="lb-actions">${plate(t('account.sendCodes'), { act: 'send', gold: true, icon: 'next', attrs: `data-primary ${dis}` })}${plate(t('common.cancel'), { act: 'restart', icon: 'close' })}</div>
        </div>`;
    }
    if (s.at === 'delete') {
      return `<div class="lb-card acc-card acc-danger w-well">
          <h3 class="lb-h">${esc(t('account.deleteTitle'))}</h3>
          <ul class="acc-list">${['account.deleteWhat1', 'account.deleteWhat2', 'account.deleteWhat3', 'account.deleteWhat4'].map((k) => `<li>${esc(t(k))}</li>`).join('')}</ul>
          <p class="acc-lead">${esc(t('account.deleteLead'))}</p>
          ${this.errorHTML()}
          <div class="lb-actions">${plate(t('account.sendCodes'), { act: 'send', cls: 'danger', icon: 'shield', attrs: `data-primary ${dis}` })}${plate(t('common.cancel'), { act: 'restart', icon: 'close' })}</div>
        </div>`;
    }
    if (acc) {
      const since = new Date(acc.since).toLocaleDateString(getLanguage() === 'tr' ? 'tr-TR' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
      return `<div class="acc-grid">
          <div class="lb-card acc-card w-well">
            <h3 class="lb-h">${icon('shield')}<span>${esc(t('account.yours'))}</span></h3>
            <dl class="acc-facts">
              <div><dt>${esc(t('account.phone'))}</dt><dd>${esc(acc.phone)}</dd><dd>${plate(t('account.change'), { act: 'change-phone', cls: 'sm', attrs: dis })}</dd></div>
              <div><dt>${esc(t('account.email'))}</dt><dd>${esc(acc.email)}</dd><dd>${plate(t('account.change'), { act: 'change-email', cls: 'sm', attrs: dis })}</dd></div>
              <div><dt>${esc(t('account.since'))}</dt><dd>${esc(since)}</dd></div>
            </dl>
            <p class="lb-hint">${esc(t('account.ownNote'))}</p>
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
    // a guest: sign up or sign in
    const chToggle = `<div class="segmented lb-seg" role="tablist" aria-label="${esc(t('account.with'))}">
        ${(['sms', 'email'] as const).map((c) => `<button class="seg-opt ${this.channel === c ? 'selected' : ''}" role="tab" data-channel="${c}" aria-selected="${this.channel === c}"><span class="seg-title">${esc(t(c === 'sms' ? 'account.phone' : 'account.email'))}</span></button>`).join('')}
      </div>`;
    return `<div class="acc-grid">
        <div class="lb-card acc-card w-well">
          <h3 class="lb-h">${esc(t('account.signInTitle'))}</h3>
          <p class="acc-lead">${esc(t('account.signInLead'))}</p>
          ${chToggle}
          ${addrField(this.channel, t(this.channel === 'sms' ? 'account.phone' : 'account.email'))}
          ${this.errorHTML()}
          <div class="lb-actions">${plate(t('account.sendCode'), { act: 'send', gold: true, icon: 'next', attrs: `data-primary ${dis}` })}</div>
          <p class="lb-hint">${esc(t(this.channel === 'sms' ? 'account.smsNote' : 'account.emailNote'))}</p>
        </div>
        <div class="lb-card acc-card w-well">
          <h3 class="lb-h">${esc(t('account.whyTitle'))}</h3>
          <ul class="acc-list">${['account.why1', 'account.why2', 'account.why3', 'account.why4'].map((k) => `<li>${icon('check')}<span>${esc(t(k))}</span></li>`).join('')}</ul>
          <div class="lb-actions acc-col">${plate(t('account.export'), { act: 'export', icon: 'history', attrs: dis })}</div>
          <button class="w-link-danger" data-act="delete-guest" ${dis}>${icon('close')}<span>${esc(t('account.deleteGuest'))}</span></button>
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
