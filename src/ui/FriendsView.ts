/**
 * Friends: who is here, who is playing (and may be watched), requests, adding by code; beside it the sportsmanship
 * board of the ten opponents rated best. A phone shows one of the two at a time. The Unity game's: App/Social.cs.
 */
import { civilizations } from '../civ/CivilizationManager';
import { t } from '../i18n/i18n';
import { online, type FriendInfo, type PlayerInfo } from '../online/OnlineClient';
import { OWN_STATUSES, social, type OwnStatus } from '../online/social';
import { appBar, footBar, plate, toggle, windowHead } from './window';
import { esc, h, heading } from './kit';
import { civOf, face, friendAnswer, playerCard, socialError, rosette, stars } from './social';

export interface FriendsDeps {
  toast(message: string, tone?: 'ok' | 'warn'): void;
  confirm(message: string): Promise<boolean>;
  openModal(content: HTMLElement, onBackdrop?: () => void): void;
  closeModal(): void;
  menu(): void;
  account(): void;
  watch(friend: PlayerInfo): void;
  invite(friend: PlayerInfo): void;
}

export class FriendsView {
  private el!: HTMLElement;
  private tab: 'list' | 'board' = 'list';
  private busy = false;
  private off: (() => void) | null = null;

  constructor(private deps: FriendsDeps) {}

  render(): HTMLElement {
    this.el = h('section', 'friends-screen w-screen w-fit');
    this.el.addEventListener('click', (e) => void this.onClick(e));
    this.off = social.onChange(() => this.paint());
    this.paint();
    void social.refresh();
    void social.loadBoard();
    return this.el;
  }

  dispose(): void {
    this.off?.();
  }

  private paint(): void {
    const scroll = [...this.el.querySelectorAll('.fr-col')].map((c) => c.scrollTop);
    const body = this.el.querySelector('.w-body')?.scrollTop ?? 0;
    const focus = this.el.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset : null;
    const ready = social.state === 'ready';
    const guest = social.state === 'guest';
    const status = ready
      ? `<b>${esc(social.friends.length ? t('friends.here', { n: social.here, total: social.friends.length }) : t('friends.noneYet'))}</b><span>${esc(t(`status.${social.status}.note`))}</span>`
      : `<b>${esc(t('friends.title'))}</b><span>${esc(t('fair.note'))}</span>`;
    this.el.innerHTML = `
      ${appBar(t('friends.title'))}
      <div class="w-window fr-window">
        ${windowHead(t('friends.kicker'), t('friends.title'), toggle('tab', [{ value: 'list', label: t('friends.title') }, { value: 'board', label: t('fair.ranking') }], this.tab, t('friends.title')))}
        <div class="w-body fr-body" data-tab="${this.tab}">
          <div class="fr-col fr-list" aria-busy="${social.state === 'loading'}">${this.listHTML()}</div>
          <div class="fr-col fr-board">${this.boardHTML()}</div>
        </div>
        ${footBar(status, `${plate(t('common.back'), { act: 'back', icon: 'back' })}${guest ? plate(t('account.signUpOrIn'), { act: 'account', gold: true, icon: 'shield' }) : plate(t('friends.add'), { act: 'add', gold: true, icon: 'users', attrs: ready ? '' : 'disabled' })}`)}
      </div>`;
    this.el.querySelectorAll('.fr-col').forEach((c, i) => (c.scrollTop = scroll[i] ?? 0));
    this.el.querySelector('.w-body')!.scrollTop = body;
    if (focus?.act) this.el.querySelector<HTMLElement>(`[data-act="${focus.act}"]${focus.id ? `[data-id="${CSS.escape(focus.id)}"]` : ''}`)?.focus({ preventScroll: true });
  }

  private row(p: PlayerInfo, state: string, line: string, actions: string, cls = ''): string {
    const dot = state === 'request' ? '' : `<i class="fr-dot" data-state="${state}"></i>`;
    return `<li class="fr-row ${cls}"><button class="fr-who" data-act="card" data-id="${esc(p.id)}">${face(p, dot)}<span class="fr-text"><b class="uname">${rosette(p.fair)}${esc(p.name)}</b>
      <span class="fr-state" data-state="${state}">${esc(line)}</span><span class="fr-fair">${stars(p.fair?.score)}${esc(p.fair ? p.fair.score.toFixed(1) : t('fair.none'))}</span></span></button><span class="fr-acts">${actions}</span></li>`;
  }

  private listHTML(): string {
    const head = (label: string, note = '') => `<h3 class="fr-h"><span>${esc(label)}</span>${note ? `<small>${note}</small>` : ''}</h3>`;
    if (social.state !== 'ready') return `${head(t('friends.title'))}<p class="fr-note">${esc(t(`friends.state.${social.state}`))}</p>`;
    const dis = this.busy ? 'disabled' : '';
    const requests = social.requests.map((r) =>
      this.row(r, 'request', t('friends.wants'), `${plate(t('friends.decline'), { act: 'decline', cls: 'fr-no', attrs: `data-id="${esc(r.id)}" ${dis}` })}${plate(t('friends.acceptShort'), { act: 'accept', gold: true, attrs: `data-id="${esc(r.id)}" ${dis}` })}`, 'is-ask'));
    const sent = social.sent.map((r) => this.row(r, 'request', t('friends.unanswered'), plate(t('friends.takeBack'), { act: 'take-back', attrs: `data-id="${esc(r.id)}" ${dis}` })));
    const order = { playing: 0, online: 1, offline: 2 };
    const friends = [...social.friends]
      .sort((a, b) => order[a.state] - order[b.state] || Number(!!a.busy) - Number(!!b.busy) || (a.lastSeen ?? Infinity) - (b.lastSeen ?? Infinity) || 0)
      .map((f) => this.row(f, f.state === 'online' && f.busy ? 'busy' : f.state, this.line(f), f.state === 'playing' && f.game?.canWatch
        ? plate(t('friends.watch'), { act: 'watch', gold: true, icon: 'eye', attrs: `data-id="${esc(f.id)}"` })
        : f.state === 'online' && !f.busy ? plate(t('friends.invite'), { act: 'invite', icon: 'swords', attrs: `data-id="${esc(f.id)}"` }) : ''));
    const mine = OWN_STATUSES.map((s) => `<button type="button" class="fr-mine-opt" role="radio" data-act="status" data-id="${s}" aria-checked="${s === social.status}" title="${esc(t(`status.${s}.note`))}"><i class="st-light" data-status="${s}"></i>${esc(t(`friends.${s}`))}</button>`).join('');
    return `<div class="fr-mine-row" role="radiogroup" aria-label="${esc(t('status.title'))}">${mine}</div>${requests.length ? `${head(t('friends.requests'))}<ul>${requests.join('')}</ul>` : ''}
      ${head(t('friends.title'), `${esc(t('friends.code'))} <b class="fr-code">${esc(social.code)}</b>`)}
      ${friends.length ? `<ul>${friends.join('')}</ul>` : `<p class="fr-note">${esc(t('friends.none'))}</p>`}
      ${sent.length ? `${head(t('friends.sentRequests'))}<ul>${sent.join('')}</ul>` : ''}`;
  }

  private line(f: FriendInfo): string {
    if (f.state === 'playing') return `${t('friends.playing')}${f.game ? ` · ${t(f.game.kind === 'ranked' ? 'friends.ranked' : 'friends.room')} ${f.game.tc}` : ''}`;
    if (f.state === 'online') return t(f.busy ? 'friends.busy' : 'friends.online');
    const m = f.lastSeen;
    return m === undefined ? t('friends.offline') : m < 1 ? t('friends.justNow') : m < 60 ? t('friends.minutes', { n: m }) : m < 1440 ? t('friends.hours', { n: Math.floor(m / 60) }) : t('friends.days', { n: Math.floor(m / 1440) });
  }

  private boardHTML(): string {
    const b = social.board;
    const mine = b?.me?.fair;
    const rows = (b?.fair ?? []).map((r, i) => {
      const p = { id: '', name: r.name, civ: r.civ, avatar: r.avatar, fair: { score: r.score, votes: r.votes, place: i + 1 } };
      return `<li class="fr-row fb-row ${r.you ? 'is-you' : ''}"><button class="fr-who" data-act="board-card" data-id="${i}"><span class="fb-place">${i + 1}</span>${face(p)}<span class="fr-text"><b class="uname">${rosette(p.fair)}${esc(r.name)}${r.you ? ` <small>${esc(t('lobby.you'))}</small>` : ''}</b>
        <span class="fr-state">${esc(t(civilizations.get(civOf(r.civ)).nameKey))} · ${esc(t('fair.votes', { n: r.votes }))}</span></span><span class="fb-score"><b>${r.score.toFixed(2)}</b>${stars(r.score)}</span></button></li>`;
    });
    return `<h3 class="fr-h"><span>${esc(t('fair.board'))}</span><small>${esc(t('fair.ofFive'))}</small></h3>
      ${rows.length ? `<ol>${rows.join('')}</ol>${mine && mine.rank > rows.length ? `<p class="fr-mine">${esc(t('fair.mine', { n: mine.rank, score: mine.score.toFixed(2) }))}</p>` : ''}<p class="fr-note">${esc(t('fair.order'))}</p>` : `<p class="fr-note">${esc(t(b ? 'fair.empty' : 'fair.offline'))}</p>`}`;
  }

  private async onClick(e: Event): Promise<void> {
    const target = e.target as HTMLElement;
    const tab = target.closest<HTMLElement>('.w-toggle [data-tab]')?.dataset.tab;
    if (tab) {
      this.tab = tab as 'list' | 'board';
      return this.paint();
    }
    const b = target.closest<HTMLElement>('[data-act]');
    const id = b?.dataset.id ?? '';
    const friend = social.friends.find((f) => f.id === id);
    const card = (p?: PlayerInfo) => p && this.deps.openModal(playerCard(p, { toast: this.deps.toast, confirm: this.deps.confirm, close: () => this.deps.closeModal() }), () => this.deps.closeModal());
    switch (b?.dataset.act) {
      case 'back':
      case 'close':
        return this.deps.menu();
      case 'account':
        return this.deps.account();
      case 'add':
        return this.addDialog();
      case 'status': {
        const error = await social.setStatus(id as OwnStatus);
        if (error) this.deps.toast(socialError(error), 'warn');
        return;
      }
      case 'card':
        return void card(friend ?? [...social.requests, ...social.sent].find((r) => r.id === id));
      case 'board-card': {
        const r = social.board?.fair[Number(id)];
        return void card(r && { id: '', name: r.name, civ: r.civ, avatar: r.avatar, fair: { score: r.score, votes: r.votes, place: Number(id) + 1 } });
      }
      case 'watch':
        return friend && this.deps.watch(friend);
      case 'invite':
        return friend && this.deps.invite(friend);
      case 'take-back':
      case 'accept':
      case 'decline': {
        if (this.busy) return;
        this.busy = true;
        this.paint();
        const act = b.dataset.act;
        const name = [...social.requests, ...social.sent].find((x) => x.id === id)?.name ?? '';
        const r = act === 'take-back' ? await online.removeFriend(id) : await online.answerFriend(id, act === 'accept');
        this.busy = false;
        if (!r.ok && r.error !== 'not_found') this.deps.toast(socialError(r.error), 'warn');
        if (r.ok && act === 'take-back') social.asked.delete(id);
        if (r.ok) this.deps.toast(act === 'accept' ? friendAnswer('accepted', name) : t(act === 'decline' ? 'friends.declined' : 'friends.takenBack', { name }));
        return social.refresh();
      }
    }
  }

  private addDialog(): void {
    const el = h('div', 'fr-add', `${heading(t('friends.add'))}<p>${esc(t('friends.addHint'))}</p>
      <input class="lb-input" data-role="friend-code" maxlength="16" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="ABCD-2345" aria-label="${esc(t('friends.theirCode'))}">
      <p>${esc(t('friends.code'))} <b class="fr-code">${esc(social.code)}</b></p>
      <div class="modal-buttons">${plate(t('friends.copyCode'), { act: 'copy' })}${plate(t('friends.send'), { act: 'send', gold: true })}</div>`);
    const input = el.querySelector('input')!;
    const send = el.querySelector<HTMLButtonElement>('[data-act="send"]')!;
    const go = async () => {
      if (!input.value.trim() || send.disabled) return void input.focus();
      send.disabled = true;
      const r = await online.addFriend({ code: input.value.trim() });
      send.disabled = false;
      this.deps.toast(r.ok ? friendAnswer(r.body.result) : socialError(r.error), r.ok ? 'ok' : 'warn');
      if (!r.ok) return;
      this.deps.closeModal();
      void social.refresh();
    };
    input.addEventListener('keydown', (e) => e.key === 'Enter' && void go());
    send.addEventListener('click', () => void go());
    el.querySelector('[data-act="copy"]')!.addEventListener('click', () => {
      navigator.clipboard.writeText(social.code).then(() => this.deps.toast(t('friends.codeCopied')), () => undefined);
    });
    this.deps.openModal(el, () => this.deps.closeModal());
    input.focus();
  }
}

