/**
 * The pieces the friends and sportsmanship features share: stars, the rosette of the ten opponents rated best, a
 * player's card, the rating row of the result window and a friend's call. The Unity game's: App/Social.cs (SocialUi).
 */
import { assets } from '../assets/AssetManager';
import { civilizations, type CivilizationId } from '../civ/CivilizationManager';
import { t } from '../i18n/i18n';
import { online, type ApiResult, type Fair, type PlayerInfo } from '../online/OnlineClient';
import { social } from '../online/social';
import { AVATARS, TITLES, findById } from '../profile/catalog';
import { esc, h, icon, ringPortrait, wornFrame } from './kit';
import { plate } from './window';

export const civOf = (id: string): CivilizationId => (civilizations.isValid(id) ? id : 'turkish');
export const titleName = (id?: string) => (findById(TITLES, id ?? '') ?? TITLES[0]).name;

/** 1 gold (first), 2 silver (second and third), 3 bronze (to the tenth), 0 none. */
export const rosetteOf = (f?: Fair): 0 | 1 | 2 | 3 => (!f?.place || f.place > 10 ? 0 : f.place === 1 ? 1 : f.place <= 3 ? 2 : 3);

/** The rosette at the beginning of a name (nothing for everyone outside the ten). */
export function rosette(f?: Fair): string {
  const l = rosetteOf(f);
  const label = l ? esc(t('fair.place', { n: f!.place! })) : '';
  return l ? `<i class="rosette" data-tier="${l}" role="img" aria-label="${label}" title="${label}"></i>` : '';
}

export function face(p: PlayerInfo, extra = ''): string {
  const civ = civOf(p.civ);
  const a = findById(AVATARS, p.avatar ?? null);
  const own = a && a.civ === civ ? assets.avatar(a.id) : null;
  return `<span class="soc-face">${ringPortrait(own ?? assets.civImage(civ, 'emblem') ?? '', civ, { metal: wornFrame(p.frame), cls: own ? 'is-avatar' : 'is-emblem' })}${extra}</span>`;
}

/** Five stars with the score filled in (tenths too). */
export function stars(score = 0): string {
  const row = icon('star').repeat(5);
  return `<span class="stars" aria-hidden="true"><span>${row}</span><span class="stars-on" style="width:${Math.max(0, Math.min(100, score * 20)).toFixed(0)}%">${row}</span></span>`;
}
export const fairText = (f?: Fair) => (f ? `${f.score.toFixed(1)} · ${t('fair.votes', { n: f.votes })}` : t('fair.none'));

const ERRORS = ['account_required', 'friend_guest', 'friend_code_invalid', 'friend_code_own', 'friends_full', 'rate_limited', 'too_short', 'too_late', 'rated_enough', 'offline', 'friend_not_playing', 'friend_offline', 'friend_busy', 'friend_dnd', 'watch_closed', 'watch_full', 'already_in_match', 'invite_invalid'];
export const socialError = (code?: string) => t(`social.err.${code && ERRORS.includes(code) ? code : 'other'}`);
export const friendAnswer = (result: string, name = '') =>
  result === 'accepted' ? (name ? t('friends.nowWith', { name }) : t('friends.now')) : result === 'already' ? t('friends.already') : name ? t('friends.sentTo', { name }) : t('friends.sent');

type Toast = (message: string, tone?: 'ok' | 'warn') => void;
const said = (r: ApiResult, toast: Toast) => {
  if (!r.ok) toast(socialError(r.error), 'warn');
  return r.ok;
};

/** What can be done about a player who is not a friend: add them, answer their request, or take the own one back. */
const askButtons = (p: PlayerInfo) =>
  social.isRequest(p.id)
    ? `${plate(t('friends.decline'), { act: 'decline-friend' })}${plate(t('friends.acceptShort'), { act: 'accept-friend', gold: true })}`
    : social.hasAsked(p.id)
      ? `${plate(t('friends.requested'), { act: 'add-friend', icon: 'check', attrs: 'disabled' })}`
      : plate(t('friends.addThem'), { act: 'add-friend', icon: 'users' });

/** Runs one of `askButtons`; true once it went through. */
async function ask(b: HTMLButtonElement, p: PlayerInfo, toast: Toast): Promise<boolean> {
  const act = b.dataset.act;
  const row = [...(b.parentElement?.querySelectorAll<HTMLButtonElement>('.plate') ?? [])];
  row.forEach((x) => (x.disabled = true));
  const answer = act === 'accept-friend' || act === 'decline-friend';
  const r = answer ? await online.answerFriend(p.id, act === 'accept-friend') : await online.addFriend({ playerId: p.id });
  if (!r.ok && !(answer && r.error === 'not_found')) {
    row.forEach((x) => (x.disabled = false));
    toast(socialError(r.error), 'warn');
    return false;
  }
  if (r.ok && act === 'decline-friend') toast(t('friends.declined', { name: p.name }));
  if (r.ok && act === 'accept-friend') toast(friendAnswer('accepted', p.name));
  if (act === 'add-friend' && r.ok) {
    const result = String((r.body as { result?: string }).result);
    if (result === 'sent') social.asked.add(p.id);
    toast(friendAnswer(result, p.name));
  }
  await social.refresh();
  return true;
}

const WORDS = ['fair.w1', 'fair.w2', 'fair.w3', 'fair.w4', 'fair.w5'];

/** The result window's row: how was it to play with them (five stars), Add friend. A guest is told it takes an account. */
export function rateBox(opp: PlayerInfo, matchId: string, plies: number, toast: Toast): HTMLElement | null {
  if (!social.signedIn) return h('div', 'rate-box w-well', `<p>${esc(t('social.err.account_required'))}</p>`);
  const friend = social.isFriend(opp.id);
  if (plies < 2 && friend) return null;
  const el = h('div', 'rate-box w-well', `
    ${plies >= 2 ? `<p class="rate-q" id="rate-q">${esc(t('fair.ask', { name: opp.name }))}</p>
    <div class="rate-stars" role="radiogroup" aria-labelledby="rate-q">${WORDS.map((w, i) => `<button type="button" role="radio" data-stars="${i + 1}" aria-label="${i + 1} – ${esc(t(w))}">${icon('star')}</button>`).join('')}</div>
    <p class="rate-word" role="status"></p>` : ''}
    ${friend ? '' : '<div class="rate-friend"></div>'}`);
  // the row about friendship follows what happens while the window is open: their request, an acceptance
  const box = el.querySelector<HTMLElement>('.rate-friend');
  const paintFriend = () => {
    if (!box) return;
    const html = social.isFriend(opp.id)
      ? `<p class="rate-now">${icon('check')}${esc(t('friends.now'))}</p>`
      : `${social.isRequest(opp.id) ? `<p>${esc(t('friends.wantsToast', { name: opp.name }))}</p>` : ''}<div class="rate-acts">${askButtons(opp)}</div>`;
    if (box.dataset.html !== html) box.innerHTML = box.dataset.html = html;
  };
  let shown = false;
  const off = social.onChange(() => {
    if (el.isConnected) shown = true;
    else if (shown) return off();
    paintFriend();
  });
  paintFriend();
  const paint = (thanks = false) => {
    const n = social.given.get(matchId) ?? 0;
    el.querySelectorAll<HTMLElement>('[data-stars]').forEach((b) => {
      const k = Number(b.dataset.stars);
      b.classList.toggle('on', k <= n);
      b.setAttribute('aria-checked', String(k === n));
    });
    const w = el.querySelector<HTMLElement>('.rate-word');
    if (!w) return;
    w.textContent = n ? `${t(WORDS[n - 1])}${thanks ? ` · ${t('fair.thanks')}` : ''}` : t('fair.tap');
    w.classList.toggle('is-given', n > 0);
  };
  el.addEventListener('click', (e) => {
    const target = e.target as HTMLElement;
    const act = target.closest<HTMLButtonElement>('.rate-friend [data-act]');
    if (act) return void ask(act, opp, toast);
    const n = Number(target.closest<HTMLElement>('[data-stars]')?.dataset.stars);
    if (!n) return;
    const before = social.given.get(matchId);
    social.given.set(matchId, n);
    paint();
    void online.rateOpponent(matchId, n).then((r) => {
      if (!said(r, toast) && social.given.get(matchId) === n) {
        if (before) social.given.set(matchId, before);
        else social.given.delete(matchId);
      }
      paint(r.ok);
    });
  });
  paint();
  return el;
}

/** A player's card: portrait, rank, MMR, stars; answer their request, add, remove or block (a board's row carries no id: only Close). */
export function playerCard(p: PlayerInfo, deps: { toast: Toast; close(): void; confirm(message: string): Promise<boolean> }): HTMLElement {
  const known = !!p.id && social.signedIn && p.id !== online.me?.id;
  const friend = known && social.isFriend(p.id);
  const asks = known && !friend && social.isRequest(p.id);
  const el = h('div', 'pl-card', `
    ${asks ? `<p class="pl-card-asks">${esc(t('friends.wants'))}</p>` : ''}
    ${face(p)}
    <h2 class="uname">${rosette(p.fair)}${esc(p.name)}</h2>
    <p class="pl-card-meta">${esc([t(civilizations.get(civOf(p.civ)).nameKey), p.title ? titleName(p.title) : '', p.mmr ? `${p.mmr} MMR` : ''].filter(Boolean).join(' · '))}</p>
    <div class="pl-card-fair w-well"><span class="w-kicker">${esc(t('fair.title'))}</span>${stars(p.fair?.score)}<b>${esc(fairText(p.fair))}</b>${rosetteOf(p.fair) ? `<span class="fair-place" data-tier="${rosetteOf(p.fair)}">${esc(t('fair.place', { n: p.fair!.place! }))}</span>` : ''}</div>
    <div class="modal-buttons">${friend ? plate(t('friends.remove'), { act: 'remove-friend' }) : known ? askButtons(p) : ''}${asks ? '' : plate(t('common.close'), { act: 'close-card', gold: true })}</div>
    ${known ? `<div class="pl-card-more">${asks ? `<button class="w-link-danger" data-act="close-card">${esc(t('common.close'))}</button>` : ''}<button class="w-link-danger" data-act="block">${icon('shield')}${esc(t('account.block'))}</button></div>` : ''}`);
  el.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-act]');
    if (b?.dataset.act === 'close-card') deps.close();
    if (b && ['add-friend', 'accept-friend', 'decline-friend'].includes(b.dataset.act!)) void ask(b, p, deps.toast).then((ok) => ok && el.isConnected && deps.close());
    if (b?.dataset.act === 'block')
      void deps.confirm(t('account.blockConfirm', { name: p.name })).then(async (yes) => {
        if (!yes) return;
        if (said(await online.block(p.id), deps.toast)) deps.toast(t('account.blockedNow', { name: p.name }));
        social.asked.delete(p.id);
        void social.refresh();
      });
    if (b?.dataset.act === 'remove-friend')
      void deps.confirm(t('friends.removeAsk', { name: p.name })).then(async (yes) => {
        if (!yes) return;
        said(await online.removeFriend(p.id), deps.toast);
        social.asked.delete(p.id);
        void social.refresh();
      });
  });
  return el;
}

/** The two players of a pairing, crossed swords between them. */
export function versus(me: PlayerInfo, opp: PlayerInfo): string {
  const side = (p: PlayerInfo, you: boolean) => `<div class="vs-side" data-civ="${civOf(p.civ)}">${face(p)}<div>
      <b class="uname">${rosette(p.fair)}${esc(p.name)}</b>${you ? ` <small>${esc(t('lobby.you'))}</small>` : ''}
      <span class="vs-rank">${esc(titleName(p.title))} · <strong>${esc(p.mmr ? `${p.mmr} MMR` : t('fair.firstRanked'))}</strong></span>
      <span class="vs-fair">${stars(p.fair?.score)}${esc(fairText(p.fair))}</span>
      ${rosetteOf(p.fair) ? `<span class="fair-place" data-tier="${rosetteOf(p.fair)}">${esc(t('fair.place', { n: p.fair!.place! }))}</span>` : ''}</div></div>`;
  return `<div class="vs-pair">${side(me, true)}<span class="vs-swords" aria-hidden="true">${icon('swords')}</span>${side(opp, false)}</div>`;
}
