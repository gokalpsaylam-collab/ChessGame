/**
 * Shared choosers used by first-time setup and the profile:
 *   civCardsHTML   – four equal civilization cards (banner, name, one-line tagline)
 *   civDetailHTML  – the chosen civilization's real game pieces + facts (collapsible)
 *   avatarGridHTML – avatars of one civilization (plus the emblem option)
 * The piece row uses pieceAsset(), the exact mapping the board uses in a match.
 */
import type { PieceType } from '../core/ChessEngine';
import { civilizations, type CivilizationId } from '../civ/CivilizationManager';
import { assets } from '../assets/AssetManager';
import { avatarsFor, findById, AVATARS } from '../profile/catalog';
import { pieceAsset } from '../board/pieceArt';
import { t } from '../i18n/i18n';
import { esc, civStyle, icon } from './kit';

const PIECES: PieceType[] = ['k', 'q', 'b', 'n', 'r', 'p'];

export function civCardsHTML(selected: CivilizationId, fixed = false, current?: CivilizationId): string {
  return `<div class="civ-cards-v2" role="radiogroup" aria-label="${esc(t('setup.civTitle'))}">${civilizations
    .all()
    .map((c) => {
      const sel = c.id === selected;
      const art = assets.civImage(c.id, 'cloth') ?? assets.civImage(c.id, 'banner');
      return `<button class="civ-choice ${sel ? 'selected' : ''}" role="radio" aria-checked="${sel}" data-civ-pick="${c.id}" ${(fixed && !sel) || c.id === current ? 'disabled' : ''} style="${civStyle(c.id)}">
          ${art ? `<img class="civ-choice-art" src="${art}" alt="" draggable="false">` : ''}
          <span class="civ-choice-name">${esc(t(c.nameKey))}</span>
          <span class="civ-choice-tag">${esc(c.id === current ? t('shop.current') : t(`${c.nameKey}.tag`))}</span>
          <span class="choice-check" aria-hidden="true">${icon(fixed && !sel ? 'lock' : 'check')}</span>
        </button>`;
    })
    .join('')}</div>`;
}

/** Real game pieces of a civilization on light and dark squares, at game-like scale. */
export function pieceRowHTML(civ: CivilizationId): string {
  const cell = (side: 'w' | 'b', p: PieceType, i: number) =>
    `<span class="pr-sq ${(i + (side === 'w' ? 0 : 1)) % 2 ? 'dk' : 'lt'}"><img src="${pieceAsset(civ, p, side)}" alt="${esc(t(side === 'w' ? 'setup.white' : 'setup.black'))} ${esc(t(`piece.${p}`))}"></span>`;
  return `<div class="piece-row" aria-label="${esc(t('setup.piecesOf', { civ: t(civilizations.get(civ).nameKey) }))}">
      <div class="pr-line">${PIECES.map((p, i) => cell('w', p, i)).join('')}</div>
      <div class="pr-line">${PIECES.map((p, i) => cell('b', p, i)).join('')}</div>
    </div>`;
}

export function civFactsHTML(civ: CivilizationId): string {
  const k = civilizations.get(civ).nameKey;
  return `<details class="civ-more">
      <summary>${esc(t('setup.moreAbout', { civ: t(k) }))}</summary>
      <dl class="civ-facts">
        <div><dt>${esc(t('profile.symbol'))}</dt><dd>${esc(t(`${k}.symbol`))}</dd></div>
        <div><dt>${esc(t('profile.architecture'))}</dt><dd>${esc(t(`${k}.arch`))}</dd></div>
        <div><dt>${esc(t('profile.colors'))}</dt><dd>${esc(t(`${k}.colors`))}</dd></div>
      </dl>
    </details>`;
}

/** Avatar choices of a civilization: installed avatars first, then the emblem fallback. */
export function avatarGridHTML(civ: CivilizationId, selected: string | null): string {
  const list = avatarsFor(civ).filter((a) => assets.avatar(a.id));
  const emblem = assets.civImage(civ, 'emblem');
  const opt = (id: string | null, img: string | null, name: string) => {
    const sel = selected === id;
    return `<button class="avatar-choice ${sel ? 'selected' : ''}" role="radio" aria-checked="${sel}" data-avatar="${id ?? ''}">
        <span class="avatar-img">${img ? `<img src="${img}" alt="">` : ''}</span>
        <span class="avatar-label">${esc(name)}</span>
        <span class="choice-check" aria-hidden="true">${icon('check')}</span>
      </button>`;
  };
  return `<div class="avatar-grid-v2" role="radiogroup" aria-label="${esc(t('setup.avatar'))}">
      ${list.map((a) => opt(a.id, assets.avatar(a.id), a.name)).join('')}
      ${opt(null, emblem, t('setup.emblemAvatar'))}
    </div>`;
}

/** First installed avatar of a civilization (the default when switching civilizations). */
export function defaultAvatar(civ: CivilizationId): string | null {
  return avatarsFor(civ).find((a) => assets.avatar(a.id))?.id ?? null;
}

/**
 * Avatar to use after a civilization change: keep it when it belongs to the new
 * civilization, otherwise switch to that civilization's default.
 */
export function avatarForCiv(civ: CivilizationId, current: string | null): { avatarId: string | null; changed: boolean } {
  const a = findById(AVATARS, current);
  if (!current || (a && a.civ === civ)) return { avatarId: current, changed: false };
  return { avatarId: defaultAvatar(civ), changed: true };
}
