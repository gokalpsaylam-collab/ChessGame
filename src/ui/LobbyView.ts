/**
 * Online lobby – the screens before an online game starts.
 *
 *   Play a Friend   time control + colour → private room (share link / join code) →
 *                   friend joins → both press Ready → the game starts
 *   Online Games    5+3 or 10+0 → searching (cancel any time) → paired → auto-ready →
 *                   the game starts; if the opponent drops out first: "Search again"
 *
 * The lobby only shows server state: everything it displays comes from acks and pushes.
 */
import { isNative, publicWebUrl } from '../platform/native';
import { t } from '../i18n/i18n';
import { h, esc, icon } from './kit';
import { appBar, windowHead, footBar, plate } from './window';
import { socialError, versus } from './social';
import type { Ack, ClientEvent, MatchView, OnlineClient, PlayerInfo } from '../online/OnlineClient';
import { keepScroll } from './keepScroll';

export type LobbyKind = 'friend' | 'queue';

export interface LobbyDeps {
  client: OnlineClient;
  kind: LobbyKind;
  name: string;
  civ: string;
  avatar?: string | null;
  /** A code from a share link (#join=CODE) to join right away. */
  joinCode?: string;
  /** Queue only: start searching (default time control) as soon as the server answers – "Find Match". */
  autoSearch?: boolean;
  /** Friend games: the friend to call as soon as the room is open. */
  invited?: PlayerInfo;
  /** The match is active (or already finished): open the match screen. */
  play(view: MatchView): void;
  /** Watch someone else's game with its watch code. */
  watch(code: string): void;
  menu(): void;
  /** The account window (ranked play needs an account). */
  account(): void;
  toast(message: string): void;
}

const FRIEND_TCS = ['3+2', '5+3', '10+0', '15+10'];
/** How long a ranked pairing shows both players before the game starts (no clock runs yet). */
const PAIRING_MS = 2500;
const QUEUE_TCS = ['5+3', '10+0'];

type Phase =
  | { at: 'choose' }
  | { at: 'room'; view: MatchView }
  | { at: 'searching'; tc: string; since: number }
  | { at: 'notice'; key: string; again?: boolean; account?: boolean };

export class LobbyView {
  private el!: HTMLElement;
  private phase: Phase = { at: 'choose' };
  private tc: string;
  private color: 'random' | 'w' | 'b' = 'random';
  private busy = false;
  private off: (() => void) | null = null;
  private ticker = 0;
  private code = '';
  private watchCode = '';
  private paired: { id: string; readyAt: number } | null = null;
  private readyTimer = 0;

  constructor(private deps: LobbyDeps) {
    this.tc = deps.kind === 'friend' ? '10+0' : '5+3';
    this.code = deps.joinCode ?? '';
  }

  render(): HTMLElement {
    this.el = h('section', `lobby-screen w-screen w-fit lobby-${this.deps.kind}`);
    this.el.addEventListener('click', (e) => this.onClick(e));
    this.el.addEventListener('input', (e) => {
      const input = e.target as HTMLInputElement;
      if (input.dataset.role === 'code') this.code = input.value;
      if (input.dataset.role === 'watch-code') {
        this.watchCode = input.value;
        this.el.querySelector<HTMLButtonElement>('[data-act="watch"]')?.toggleAttribute('disabled', !this.watchCode.trim() || this.deps.client.status !== 'online');
      }
      if (input.dataset.role === 'code') this.el.querySelector<HTMLButtonElement>('[data-act="join"]')?.toggleAttribute('disabled', !this.code.trim() || this.busy || this.deps.client.status !== 'online');
    });
    this.el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && (e.target as HTMLElement).dataset.role === 'code') void this.join();
      if (e.key === 'Enter' && (e.target as HTMLElement).dataset.role === 'watch-code' && this.watchCode.trim()) this.deps.watch(this.watchCode.trim());
    });
    this.off = this.deps.client.on((e) => this.onEvent(e));
    this.paint();
    // already connected (no new welcome will come): ask for the current room / search
    if (this.deps.client.status === 'online') void this.sync();
    else void this.deps.client.connect(this.deps.name, this.deps.civ, this.deps.avatar ?? null);
    this.ticker = window.setInterval(() => this.tick(), 1000);
    return this.el;
  }

  dispose(): void {
    this.off?.();
    clearInterval(this.ticker);
    clearTimeout(this.readyTimer);
  }

  /** Leaving the lobby: a search is cancelled, an open room is closed. */
  async leave(): Promise<void> {
    const p = this.phase;
    if (p.at === 'searching') await this.deps.client.send({ type: 'queue.leave' }).catch(() => undefined);
    if (p.at === 'room' && (p.view.status === 'open' || p.view.status === 'pending'))
      await this.deps.client.send({ type: 'match.leave', matchId: p.view.id }).catch(() => undefined);
  }

  // ───────────────────────── server events ─────────────────────────

  private onEvent(e: ClientEvent): void {
    if (e.type === 'status') return this.paint();
    if (e.type === 'welcome') {
      if (e.match) return this.onView(e.match);
      if (e.queued) this.phase = { at: 'searching', tc: e.queued, since: Date.now() };
      else if (this.phase.at === 'searching') this.phase = { at: 'choose' }; // the server dropped the search meanwhile
      if (this.deps.joinCode && this.code && this.phase.at === 'choose') {
        this.deps.joinCode = undefined;
        void this.join();
      }
      if (this.deps.autoSearch && this.deps.kind === 'queue' && this.phase.at === 'choose') {
        this.deps.autoSearch = false;
        void this.search();
      }
      return this.paint();
    }
    // a spectator's picture belongs to the match screen, not to the lobby
    if (e.type === 'state' && e.match.role !== 'spectator') this.onView(e.match);
  }

  private async sync(): Promise<void> {
    try {
      const ack = await this.deps.client.send({ type: 'session.sync' });
      this.onEvent({ type: 'welcome', you: this.deps.client.me!, match: ack.match ?? null, queued: ack.queued ?? null });
    } catch {
      /* the next welcome brings it */
    }
  }

  private onView(v: MatchView): void {
    const cur = this.phase.at === 'room' ? this.phase.view : null;
    if (cur && cur.id === v.id && v.version < cur.version) return;
    if (v.status === 'active') return this.deps.play(v);
    if (v.status === 'cancelled') {
      if (!cur || cur.id !== v.id) return; // only the room on screen
      const key = v.reason === 'opponent_left' ? 'lobby.opponentLeft' : v.reason === 'expired' ? 'lobby.err.invite_expired' : v.role === 'creator' ? 'lobby.roomClosed' : 'lobby.err.room_cancelled';
      this.phase = { at: 'notice', key, again: v.kind === 'queue' };
      return this.paint();
    }
    if (v.status === 'finished') return;
    this.phase = { at: 'room', view: v };
    // paired by the queue: get ready right away (both sides do), the game starts when both are
    // – after a moment to see who it is
    if (v.kind === 'queue' && !v.ready.you) {
      if (this.paired?.id !== v.id) {
        this.paired = { id: v.id, readyAt: Date.now() + PAIRING_MS };
        clearTimeout(this.readyTimer);
        this.readyTimer = window.setTimeout(() => this.autoReady(v.id), PAIRING_MS);
      } else if (Date.now() >= this.paired.readyAt) this.autoReady(v.id);
    }
    this.paint();
  }

  private autoReady(id: string): void {
    const v = this.phase.at === 'room' ? this.phase.view : null;
    if (v?.id === id && !v.ready.you) void this.deps.client.send({ type: 'match.ready', matchId: v.id, version: v.version }).catch(() => undefined);
  }

  // ───────────────────────── actions ─────────────────────────

  private async run(cmd: Record<string, unknown> & { type: string }): Promise<Ack | null> {
    if (this.busy) return null;
    this.busy = true;
    this.paint();
    try {
      const ack = await this.deps.client.send(cmd);
      if (!ack.ok) this.fail(ack);
      return ack;
    } catch {
      this.deps.toast(t('lobby.err.timeout'));
      return null;
    } finally {
      this.busy = false;
      this.paint();
    }
  }

  private fail(ack: Ack): void {
    const known = ['room_full', 'invite_invalid', 'invite_expired', 'room_cancelled', 'already_in_match', 'already_queued', 'rate_limited', 'invalid_field', 'own_room'];
    const err = ack.error ?? 'internal';
    if (err === 'own_room' && ack.match) return this.onView(ack.match);
    if (err === 'account_required') {
      this.phase = { at: 'notice', key: 'lobby.err.account_required', account: true };
      return;
    }
    if (['room_full', 'invite_invalid', 'invite_expired', 'room_cancelled', 'invalid_field'].includes(err)) {
      this.phase = { at: 'notice', key: `lobby.err.${err === 'invalid_field' ? 'invite_invalid' : err}` };
      return;
    }
    this.deps.toast(t(known.includes(err) ? `lobby.err.${err}` : 'lobby.err.internal'));
  }

  private async search(): Promise<void> {
    const ack = await this.run({ type: 'queue.join', tc: this.tc });
    if (ack?.ok) this.phase = { at: 'searching', tc: this.tc, since: Date.now() };
    this.paint();
  }

  private async join(): Promise<void> {
    const code = this.code.trim();
    if (!code) return;
    const ack = await this.run({ type: 'room.join', code });
    if (ack?.ok && ack.match) this.onView(ack.match);
  }

  /** The invited friend is told; whatever comes of it, the room and its code stay open. */
  private async callFriend(matchId: string): Promise<void> {
    const friend = this.deps.invited;
    if (!friend) return;
    const ack = await this.deps.client.send({ type: 'friend.invite', matchId, playerId: friend.id }).catch(() => null);
    if (ack?.ok) return this.deps.toast(t('friends.invited', { name: friend.name }));
    this.deps.invited = undefined;
    this.deps.toast(socialError(ack?.error ?? 'offline'));
    this.paint();
  }

  private async onClick(e: Event): Promise<void> {
    const target = e.target as HTMLElement;
    const opt = target.closest<HTMLElement>('[data-tc],[data-color]');
    if (opt?.dataset.tc) {
      this.tc = opt.dataset.tc;
      return this.paint();
    }
    if (opt?.dataset.color) {
      this.color = opt.dataset.color as 'random' | 'w' | 'b';
      return this.paint();
    }
    const act = target.closest<HTMLElement>('[data-act]')?.dataset.act;
    const p = this.phase;
    switch (act) {
      case 'close':
      case 'back':
        await this.leave();
        return this.deps.menu();
      case 'create': {
        const ack = await this.run({ type: 'room.create', tc: this.tc, color: this.color });
        if (!ack?.ok || !ack.match) return;
        this.onView(ack.match);
        return this.callFriend(ack.match.id);
      }
      case 'join':
        return this.join();
      case 'account':
        return this.deps.account();
      case 'watch':
        if (this.watchCode.trim()) this.deps.watch(this.watchCode.trim());
        return;
      case 'search':
      case 'again':
        return this.search();
      case 'cancel-search':
        await this.run({ type: 'queue.leave' });
        this.phase = { at: 'choose' };
        return this.paint();
      case 'ready':
        if (p.at === 'room') await this.run({ type: 'match.ready', matchId: p.view.id, version: p.view.version });
        return;
      case 'leave-room':
        if (p.at === 'room') await this.run({ type: 'match.leave', matchId: p.view.id });
        this.phase = { at: 'choose' };
        return this.paint();
      case 'choose':
        this.phase = { at: 'choose' };
        return this.paint();
      case 'copy-link':
      case 'copy-code': {
        if (p.at !== 'room' || !p.view.inviteCode) return;
        const text = act === 'copy-link' ? this.shareLink(p.view.inviteCode) : p.view.inviteCode;
        try {
          await navigator.clipboard.writeText(text);
          this.deps.toast(t(act === 'copy-link' ? 'lobby.linkCopied' : 'lobby.codeCopied'));
        } catch {
          this.el.querySelector<HTMLInputElement>('[data-role="link"]')?.select();
        }
        return;
      }
    }
  }

  /** The invite as a link to the web game ('' in the app when its build names no web address). */
  private shareLink(code: string): string {
    return webLink(`join=${code}`);
  }

  private tick(): void {
    const p = this.phase;
    const out = this.el.querySelector<HTMLElement>('[data-role="elapsed"]');
    if (out && p.at === 'searching') out.textContent = fmt(Date.now() - p.since);
    const exp = this.el.querySelector<HTMLElement>('[data-role="expires"]');
    if (exp && p.at === 'room' && p.view.inviteExpiresAt) exp.textContent = fmt(Math.max(0, p.view.inviteExpiresAt - p.view.serverNow - (performance.now() - this.paintedAt)));
  }

  // ───────────────────────── layout ─────────────────────────

  private paintedAt = performance.now();

  private paint(): void {
    if (!this.el) return;
    // searching or the room opens at its top; a choice on the same page stays where it is
    if (this.el.dataset.at === this.phase.at) keepScroll(this.el, () => this.draw());
    else this.draw();
    this.el.dataset.at = this.phase.at;
  }

  private draw(): void {
    this.paintedAt = performance.now();
    const kind = this.deps.kind;
    const net = this.deps.client.status;
    const title = t(kind === 'friend' ? 'lobby.friend.title' : 'lobby.queue.title');
    const body = this.bodyHTML();
    const status =
      net === 'unavailable'
        ? this.deps.client.banned
          ? `<b>${esc(t('net.banned'))}</b><span>${esc(t('net.bannedNote'))}</span>`
          : `<b>${esc(t('net.unavailable'))}</b><span>${esc(t('net.unavailableNote'))}</span>`
        : net === 'online'
          ? `<b>${esc(t('net.online'))}</b><span>${esc(t(kind === 'friend' ? 'lobby.friend.note' : 'lobby.queue.note'))}</span>`
          : `<b>${esc(t('net.connecting'))}</b><span>${esc(t('net.connectingNote'))}</span>`;
    const focus = document.activeElement instanceof HTMLElement && this.el.contains(document.activeElement) ? document.activeElement.dataset : null;
    const focusSel = focus?.act ? `[data-act="${focus.act}"]` : focus?.tc ? `[data-tc="${focus.tc}"]` : focus?.color ? `[data-color="${focus.color}"]` : focus?.role === 'code' || focus?.role === 'watch-code' ? `[data-role="${focus.role}"]` : '';
    this.el.dataset.net = net;
    this.el.innerHTML = `
      ${appBar(t('lobby.section'))}
      <div class="w-window lb-window">
        ${windowHead(t(kind === 'friend' ? 'lobby.friend.kicker' : 'lobby.queue.kicker'), title)}
        <div class="w-body lb-body" aria-busy="${this.busy}">${body}</div>
        ${footBar(status, plate(t('common.back'), { act: 'back', icon: 'back' }))}
      </div>`;
    if (focusSel) this.el.querySelector<HTMLElement>(focusSel)?.focus({ preventScroll: true });
    this.tick();
  }

  private bodyHTML(): string {
    const p = this.phase;
    const online = this.deps.client.status === 'online';
    const dis = (cond: boolean) => (cond || this.busy || !online ? 'disabled' : '');
    if (p.at === 'notice') {
      return `<div class="lb-card lb-notice w-well" role="alert">${icon('shield')}<p>${esc(t(p.key))}</p>
        <div class="lb-actions">${p.account ? plate(t('account.signUpOrIn'), { act: 'account', gold: true, icon: 'shield' }) : p.again ? plate(t('lobby.searchAgain'), { act: 'again', gold: true, icon: 'swords', attrs: dis(false) }) : plate(t('lobby.tryAgain'), { act: 'choose', gold: true, icon: 'restart' })}</div></div>`;
    }
    if (p.at === 'searching') {
      return `<div class="lb-card lb-search w-well" role="status" aria-live="polite">
          <span class="lb-spinner" aria-hidden="true"></span>
          <h3>${esc(t('lobby.searching'))}</h3>
          <p class="lb-meta"><span class="lb-tc">${esc(p.tc)}</span> · ${esc(t('lobby.rated'))} · <span data-role="elapsed">0:00</span></p>
          <div class="lb-actions">${plate(t('lobby.cancelSearch'), { act: 'cancel-search', icon: 'close', attrs: this.busy ? 'disabled' : '' })}</div>
        </div>`;
    }
    if (p.at === 'room') return this.roomHTML(p.view, dis);

    const seg = (name: 'tc' | 'color', value: string, label: string, sub = '') => {
      const sel = (name === 'tc' ? this.tc : this.color) === value;
      return `<button class="seg-opt ${sel ? 'selected' : ''}" data-${name}="${value}" aria-pressed="${sel}"><span class="seg-title">${esc(label)}</span>${sub ? `<span class="seg-desc">${esc(sub)}</span>` : ''}</button>`;
    };
    const tcs = (this.deps.kind === 'friend' ? FRIEND_TCS : QUEUE_TCS).map((tc) => seg('tc', tc, tc, t(`tc.${tc}`))).join('');
    if (this.deps.kind === 'queue') {
      return `<div class="lb-card w-well">
          <h3 class="option-label">${icon('swords')}<span>${esc(t('lobby.timeControl'))}</span></h3>
          <div class="segmented lb-seg">${tcs}</div>
          <p class="lb-hint">${esc(t('lobby.queue.hint'))}</p>
          <div class="lb-actions">${plate(t('lobby.findOpponent'), { act: 'search', gold: true, icon: 'swords', attrs: dis(false) })}</div>
        </div>`;
    }
    return `<div class="lb-grid">
        <div class="lb-card w-well">
          <h3 class="lb-h">${esc(this.createLabel())}</h3>
          <h4 class="option-label">${icon('swords')}<span>${esc(t('lobby.timeControl'))}</span></h4>
          <div class="segmented lb-seg">${tcs}</div>
          <h4 class="option-label">${icon('shield')}<span>${esc(t('setup.color'))}</span></h4>
          <div class="segmented lb-seg">${seg('color', 'random', t('lobby.colorRandom'))}${seg('color', 'w', t('setup.white'))}${seg('color', 'b', t('setup.black'))}</div>
          <div class="lb-actions">${plate(t(this.deps.invited ? 'friends.invite' : 'lobby.createRoom'), { act: 'create', gold: true, icon: 'crown', attrs: dis(false) })}</div>
        </div>
        <div class="lb-card w-well">
          <h3 class="lb-h">${esc(t('lobby.joinRoom'))}</h3>
          <label class="lb-field"><span>${esc(t('lobby.code'))}</span>
            <input data-role="code" class="lb-input" value="${esc(this.code)}" maxlength="16" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="ABCD-2345"></label>
          <p class="lb-hint">${esc(t('lobby.joinHint'))}</p>
          <div class="lb-actions">${plate(t('lobby.join'), { act: 'join', icon: 'next', attrs: dis(!this.code.trim()) })}</div>
          <div class="lb-watch">
            <h3 class="lb-h">${esc(t('watch.title'))}</h3>
            <label class="lb-field"><span>${esc(t('watch.code'))}</span>
              <input data-role="watch-code" class="lb-input" value="${esc(this.watchCode)}" maxlength="16" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="ABCDE-23456"></label>
            <p class="lb-hint">${esc(t('watch.hint'))}</p>
            <div class="lb-actions">${plate(t('watch.go'), { act: 'watch', icon: 'eye', attrs: !this.watchCode.trim() || !online ? 'disabled' : '' })}</div>
          </div>
        </div>
      </div>`;
  }

  private createLabel(): string {
    return this.deps.invited ? t('friends.inviteThem', { name: this.deps.invited.name }) : t('lobby.createRoom');
  }

  private roomHTML(v: MatchView, dis: (c: boolean) => string): string {
    const opp = v.role === 'creator' ? v.opponent : v.creator;
    const host = v.role === 'creator';
    const me = (host ? v.creator : v.opponent) ?? this.deps.client.me;
    const player = (name: string, ready: boolean, you: boolean, online = true) =>
      `<li class="lb-player ${ready ? 'ready' : ''}"><span class="lb-dot ${online ? 'on' : ''}" aria-hidden="true"></span><b class="uname">${esc(name)}</b>${you ? `<small>${esc(t('lobby.you'))}</small>` : ''}
        <span class="lb-ready">${ready ? `${icon('check')}${esc(t('lobby.ready'))}` : esc(t('lobby.notReady'))}</span></li>`;
    const code = v.inviteCode ? `${v.inviteCode.slice(0, 4)}-${v.inviteCode.slice(4)}` : '';
    const share =
      host && v.status === 'open' && v.inviteCode
        ? `<div class="lb-share">
            <span class="lb-kicker">${esc(t('lobby.code'))}</span>
            <output class="lb-code" aria-label="${esc(t('lobby.code'))}">${esc(code)}</output>
            ${this.shareLink(v.inviteCode) ? `<label class="lb-field"><span>${esc(t('lobby.link'))}</span><input data-role="link" class="lb-input" readonly value="${esc(this.shareLink(v.inviteCode))}"></label>` : ''}
            <div class="lb-actions">${this.shareLink(v.inviteCode) ? plate(t('lobby.copyLink'), { act: 'copy-link', gold: true, icon: 'check' }) : ''}${plate(t('lobby.copyCode'), { act: 'copy-code', gold: !this.shareLink(v.inviteCode) })}</div>
            <p class="lb-hint">${esc(t('lobby.expiresIn'))} <span data-role="expires"></span></p>
          </div>`
        : '';
    const waiting = v.status === 'open' ? (this.deps.invited ? t('friends.waiting', { name: this.deps.invited.name }) : t('lobby.waitingFriend')) : v.kind === 'queue' ? t('lobby.found') : !v.ready.you ? t('lobby.pressReady') : t('lobby.waitingReady');
    return `<div class="lb-card lb-room w-well">
        <p class="lb-meta"><span class="lb-tc">${esc(v.tc.id)}</span> · ${esc(t(v.kind === 'queue' ? 'lobby.rated' : 'lobby.private'))}</p>
        ${share}
        ${v.kind === 'queue' && opp && me ? versus(me, opp) : `<ul class="lb-players">${player(this.deps.client.me?.name ?? this.deps.name, v.ready.you, true)}${opp ? player(opp.name, v.ready.opponent, false, opp.online !== false) : `<li class="lb-player lb-empty"><span class="lb-spinner sm" aria-hidden="true"></span>${esc(t('lobby.emptySeat'))}</li>`}</ul>`}
        <p class="lb-wait" role="status" aria-live="polite">${esc(waiting)}</p>
        <div class="lb-actions">
          ${v.kind === 'invite' && v.status === 'pending' && !v.ready.you ? plate(t('lobby.readyBtn'), { act: 'ready', gold: true, icon: 'check', attrs: dis(false) }) : ''}
          ${plate(t(host ? 'lobby.cancelRoom' : 'lobby.leaveRoom'), { act: 'leave-room', icon: 'close', attrs: this.busy ? 'disabled' : '' })}
        </div>
      </div>`;
  }
}

/** A link to the web game with this hash ('' in the app when its build names no web address). */
export function webLink(hash: string): string {
  if (isNative() && !publicWebUrl()) return '';
  const u = new URL(isNative() ? publicWebUrl() : location.href);
  u.hash = hash;
  return u.href;
}

function fmt(ms: number): string {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
