import type { Report } from '../progress/progress';
import { STARTER_SET_LEVELS } from '../core/balance';
import type { PieceStyle } from '../board/pieceArt';
import { pieceSetName } from '../profile/looks';
import { getLanguage, t } from '../i18n/i18n';
import { profiles } from '../profile/ProfileStore';
import { tracksOpenedBy, type Track } from '../audio/music';
import { esc } from './kit';

/** A music track's name: the first four have a Turkish one, the others keep the titles they came with. */
export const trackName = (x: Track): string => (['amber', 'deep-lake', 'sleepy-valley', 'stone-arch'].includes(x.key) ? t(`music.${x.key}`) : x.name);

/**
 * What a lesson or match earned, every line naming its point type: game points (and the mode),
 * achievement points (and the achievement), achievements that moved closer, level, MMR.
 */
export function rewardHtml(r: Report | null, mode: 'tutorial' | 'puzzle' | 'single' | 'vs', note?: string): string {
  if (!r) return note ? `<p class="reward-note">${esc(note)}</p>` : '';
  const lang = getLanguage() === 'tr' ? 'tr' : 'en';
  const lines: string[] = [];
  if (r.duplicate) lines.push(`<li class="rw-none">${esc(t('reward.already'))}</li>`);
  for (const p of r.points) {
    if (p.source === 'short') lines.push(`<li class="rw-none">${esc(t('reward.short'))}</li>`);
    else lines.push(`<li class="rw-game"><span>${esc(t(`reward.src.${p.source}`, { mode: t(`pmode.${p.mode}`) }))}</span><b>${esc(t('reward.game', { n: p.amount }))}</b></li>`);
  }
  if (!r.duplicate && !r.points.length && mode === 'tutorial') lines.push(`<li class="rw-none">${esc(t('reward.lessonRepeat'))}</li>`);
  if (!r.duplicate && mode === 'puzzle' && !r.awards.length) lines.push(`<li class="rw-none">${esc(t('reward.puzzleNoPoints'))}</li>`);
  // milestones right under the game points (the list scrolls; these must not hide below achievements)
  if (r.levelAfter > r.levelBefore) lines.push(`<li class="rw-level"><b>${esc(t('result.levelUp', { n: r.levelAfter }))}</b></li>`);
  // starter piece sets that open at the level just reached
  for (const [set, lvl] of Object.entries(STARTER_SET_LEVELS)) {
    if (r.levelBefore < lvl && r.levelAfter >= lvl) lines.push(`<li class="rw-level rw-unlock"><b>${esc(t('reward.setUnlocked', { set: pieceSetName(set as PieceStyle) }))}</b></li>`);
  }
  for (const x of tracksOpenedBy(profiles.get().civ, r.levelBefore, r.levelAfter)) lines.push(`<li class="rw-level rw-unlock"><b>${esc(t('reward.music', { name: trackName(x) }))}</b></li>`);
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
