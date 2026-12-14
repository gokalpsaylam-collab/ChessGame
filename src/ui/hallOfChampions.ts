/**
 * The main menu's two leaderboards as a Hall of Champions, each on a worn banner hanging from the cornice
 * (Ranked crimson, Achievement blue; see-through, torn at the edges, swaying slowly): a podium for the first
 * three (gold, silver and bronze medallions with the player's portrait; name, flag and civilization, score on
 * one shared line; a crown and a slow light over the first) and below it the places 4–10 on an even grid:
 * rank, portrait, name, civilization symbol, score. The asking player's own place is lit in gold with a "You"
 * tag. The markup is built once; paintHall fills it whenever the server answers.
 *
 * Motion (entrance, sway, folds, light, motes, hover) lives in CSS and stops with Animations off or reduced motion.
 */
import type { BoardRow, Standing } from '../online/OnlineClient';
import { assets } from '../assets/AssetManager';
import { civilizations } from '../civ/CivilizationManager';
import { AVATARS, findById } from '../profile/catalog';
import { cleanUsername } from '../profile/ProfileStore';
import { getLanguage, t } from '../i18n/i18n';
import { esc, civFlag, civFlagHtml } from './kit';

export type HallKind = 'ranked' | 'achievement';
/** none: this build has no game server (a static web copy), so there is no board to load. */
export type HallState = 'loading' | 'ready' | 'offline' | 'none';

/** Ten places: three on the podium, seven plates. */
export const HALL_PLACES = 10;
const PODIUM = 3;
const MOTES = 9;

/** The podium in reading order of the eye (2 · 1 · 3), the DOM in rank order for screen readers. */
const champ = (place: number) => `
  <li class="hc-champ" data-place="${place}" aria-label="${esc(t('board.place', { n: place }))}">
    <div class="hc-medal" aria-hidden="true">
      <i class="hc-halo"></i>
      <span class="hc-portrait"><img alt="" draggable="false"></span>
      <i class="hc-ring"></i>
      ${place === 1 ? '<i class="hc-crown"></i>' : ''}
      <b class="hc-place">${place}</b>
    </div>
    <div class="hc-plaque">
      <b class="hc-name uname"></b>
      <span class="hc-civ"></span>
      <span class="hc-score"><b class="hc-num"></b><small class="hc-unit"></small></span>
      <span class="hc-you-tag" hidden>${esc(t('board.you'))}</span>
    </div>
  </li>`;

const plateRow = (place: number) => `
  <li class="hc-row" data-place="${place}" style="--i:${place - PODIUM - 1}">
    <span class="hc-rank" aria-hidden="true">${place}</span>
    <span class="hc-avatar" aria-hidden="true"><img alt="" draggable="false"></span>
    <span class="hc-who"><b class="hc-name uname"></b><span class="hc-you-tag" hidden>${esc(t('board.you'))}</span></span>
    <span class="hc-civ" aria-hidden="true"></span>
    <span class="hc-score"><span class="hc-line"><b class="hc-num"></b><small class="hc-unit"></small></span><small class="hc-games"></small></span>
  </li>`;

/** One banner: the kicker and title, the podium, the places, a status note. `cloth` gives the CSS url() of a
 *  menu art file (the banner's cloth and its cut-out mask). */
export function hallMarkup(kind: HallKind, cloth: (file: string) => string): string {
  // motes: small sparks drifting up through the bay, each with its own lane, size, pace and delay
  const motes = Array.from({ length: MOTES }, (_, i) => {
    const x = (i * 37 + (kind === 'ranked' ? 11 : 23)) % 100;
    return `<i class="hc-mote" style="--x:${x}%;--s:${2 + (i % 3)}px;--d:${9 + ((i * 5) % 7)}s;--w:${-((i * 1.7) % 9).toFixed(1)}s"></i>`;
  }).join('');
  return `<section class="mm-board hc-board mm-board-${kind}" data-board="${kind}" data-state="loading" aria-labelledby="mm-board-${kind}-h"
      style="--hc-cloth:${cloth(`banner-cloth-${kind}.svg`)};--hc-cloth-mask:${cloth(`banner-cloth-mask-${kind}.svg`)}">
      <div class="mm-niche hc-hall">
        <div class="hc-atmos" aria-hidden="true">${motes}</div>
        <header class="hc-head">
          <span class="hc-kicker">${esc(t('board.hall'))}</span>
          <h2 class="mm-board-title" id="mm-board-${kind}-h">${esc(t(`board.${kind}`))}</h2>
        </header>
        <ol class="hc-podium" aria-label="${esc(t('board.podium'))}">${[1, 2, 3].map(champ).join('')}</ol>
        <ol class="hc-list" start="${PODIUM + 1}" aria-label="${esc(t('board.rest'))}">${Array.from({ length: HALL_PLACES - PODIUM }, (_, i) => plateRow(i + PODIUM + 1)).join('')}</ol>
        <p class="hc-me" hidden></p>
        <p class="mm-board-note" id="mm-board-${kind}-note" role="status"></p>
      </div>
    </section>`;
}

/** The portrait a row shows: the player's chosen avatar (from the server, or this profile's own for the
 *  asking player), else their civilization's symbol on its colours; nothing for an unknown civilization. */
function portrait(r: BoardRow, me: { civ: string; avatarId: string | null }): { src: string; kind: 'avatar' | 'symbol' } | null {
  if (!civilizations.isValid(r.civ)) return null;
  const id = r.avatar ?? (r.you && me.civ === r.civ ? me.avatarId : null);
  const a = findById(AVATARS, id);
  const url = a && a.civ === r.civ ? assets.avatar(a.id) : null;
  if (url) return { src: url, kind: 'avatar' };
  const sym = assets.civImage(r.civ, 'symbol') ?? assets.civImage(r.civ, 'emblem');
  return sym ? { src: sym, kind: 'symbol' } : null;
}

function setPortrait(box: HTMLElement, p: ReturnType<typeof portrait>): void {
  const img = box.querySelector('img')!;
  box.dataset.kind = p?.kind ?? 'none';
  if (p) {
    if (img.getAttribute('src') !== p.src) img.src = p.src;
  } else img.removeAttribute('src');
}

const num = (n: number) => n.toLocaleString(getLanguage(), { useGrouping: false });

/**
 * Fills one bay from the rows (highest score first, ten at most). The entrance plays the first time real
 * rows arrive; later refreshes only change the text, so the hall does not flicker every 20 s.
 */
export function paintHall(
  box: HTMLElement,
  kind: HallKind,
  all: BoardRow[],
  state: HallState,
  me: { civ: string; avatarId: string | null },
  standing?: Standing | null,
): void {
  const rows = [...all].sort((a, b) => b.score - a.score).slice(0, HALL_PLACES);
  box.dataset.state = state === 'ready' || rows.length ? (rows.length ? 'ready' : 'empty') : state;
  box.setAttribute('aria-busy', String(state === 'loading'));
  if (rows.length && !box.classList.contains('is-revealed')) box.classList.add('is-revealed');
  box.classList.toggle('has-you', rows.some((r) => r.you));
  const unit = t(kind === 'ranked' ? 'board.elo' : 'board.points');
  box.querySelectorAll<HTMLElement>('.hc-champ, .hc-row').forEach((el) => {
    const place = Number(el.dataset.place);
    const r = rows[place - 1];
    el.classList.toggle('is-empty', !r);
    el.classList.toggle('is-you', !!r?.you);
    if (r?.you) el.setAttribute('aria-current', 'true');
    else el.removeAttribute('aria-current');
    const civ = r && civilizations.isValid(r.civ) ? r.civ : '';
    if (civ) el.dataset.civ = civ;
    else delete el.dataset.civ;
    const name = r ? cleanUsername(r.name) : '';
    const nameEl = el.querySelector<HTMLElement>('.hc-name')!;
    nameEl.textContent = name;
    nameEl.title = name;
    el.querySelector<HTMLElement>('.hc-num')!.textContent = r ? num(r.score) : '';
    el.querySelector<HTMLElement>('.hc-unit')!.textContent = r ? unit : '';
    setPortrait(el.querySelector<HTMLElement>('.hc-portrait, .hc-avatar')!, r ? portrait(r, me) : null);
    // the civilization: flag and name on the podium, the symbol alone in the places (its name on hover)
    const c = r ? civFlag(r.civ) : null;
    const civEl = el.querySelector<HTMLElement>('.hc-civ')!;
    civEl.innerHTML = r ? civFlagHtml(r.civ) : '';
    civEl.title = c?.name ?? '';
    el.querySelector<HTMLElement>('.hc-you-tag')!.hidden = !r?.you;
    // the rated games under the score, on the Ranked board's places
    const games = el.querySelector<HTMLElement>('.hc-games');
    if (games) games.textContent = r && kind === 'ranked' && Number.isFinite(r.games) ? (r.games === 1 ? t('board.game') : t('board.games', { n: num(r.games!) })) : '';
    // the spoken row: place, name, civilization, score (the visual parts are hidden from screen readers)
    el.setAttribute('aria-label', r ? `${place}. ${name}${c ? `, ${c.name}` : ''}, ${num(r.score)} ${unit}${r.you ? `, ${t('board.you')}` : ''}` : t('board.place', { n: place }));
  });
  paintStanding(box, kind, rows, standing);
  const note = box.querySelector<HTMLElement>('.mm-board-note')!;
  note.textContent = rows.length ? '' : t(state === 'loading' ? 'board.loading' : state === 'offline' ? 'board.offline' : state === 'none' ? 'board.none' : 'board.empty');
}

/**
 * The strip under the places: the player's own rank when it is below the ten shown ("Your place: 33 of 40 ·
 * 1097 Elo"), or how to get onto the board when they have a session but no place yet. Nothing without a
 * session (`standing` undefined) or when their row is already among the ten.
 */
function paintStanding(box: HTMLElement, kind: HallKind, rows: BoardRow[], standing: Standing | null | undefined): void {
  const el = box.querySelector<HTMLElement>('.hc-me');
  if (!el) return;
  const shownAlready = rows.some((r) => r.you);
  let text = '';
  if (standing && !shownAlready && standing.rank > HALL_PLACES) {
    const unit = t(kind === 'ranked' ? 'board.elo' : 'board.points');
    text = t('board.yourPlace', { rank: num(standing.rank), of: num(standing.of), score: `${num(standing.score)} ${unit}` });
  } else if (standing === null && !shownAlready) text = t(kind === 'ranked' ? 'board.joinRanked' : 'board.joinAchievement');
  el.textContent = text;
  el.hidden = !text;
  el.classList.toggle('is-hint', standing === null);
}
