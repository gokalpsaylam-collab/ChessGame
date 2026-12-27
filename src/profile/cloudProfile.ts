/**
 * The web profile ↔ the shared cloud save (src/online/cloudSave.ts, the same document the Unity game
 * reads and writes). Rating is not part of it: the server keeps that and sends it on every connect.
 */
import type { CivilizationId } from '../civ/CivilizationManager';
import { CIVS, normalizeCloudSave, type CloudSave } from '../online/cloudSave';
import type { PuzzleProgress } from '../progress/puzzleProgress';
import { defaultProfile, normalize, type MatchRecord, type Profile } from './ProfileStore';

/** "turkish-2" → 2 (0: the civilization's emblem). */
function avatarNumber(id: string | null): number {
  const m = /-(\d)$/.exec(id ?? '');
  return m ? Number(m[1]) : 0;
}

/** The part of a save that says who the player looks like (its change time decides which device wins). */
export function profileBlock(p: Profile): CloudSave['profile'] {
  const ranks = {} as CloudSave['profile']['ranks'];
  for (const c of CIVS) ranks[c] = { titleId: p.ranks[c]?.titleId ?? p.titleId, frameId: p.ranks[c]?.frameId ?? p.frameId, ...(p.ranks[c]?.chosen ? { chosen: true as const } : {}) };
  return {
    username: p.username,
    civ: p.civ,
    avatar: avatarNumber(p.avatarId),
    look: { ...p.look },
    menuThemeId: p.menuThemeId,
    ranks,
    onboarded: p.onboarded,
    createdAt: p.createdAt,
  };
}

/** What a change of the profile block is measured by: a rank that rose with the level is no change of the player's, so
 *  a device that has been away does not become the newest one by it. */
export function stampBlock(p: Profile): string {
  const b = profileBlock(p);
  const ranks = Object.fromEntries(Object.entries(b.ranks).map(([c, r]) => [c, r.chosen ? r : { frameId: r.frameId }]));
  return JSON.stringify({ ...b, ranks });
}

export function toCloud(p: Profile, puzzles: PuzzleProgress, updatedAt: number): CloudSave {
  const pr = p.progress;
  return normalizeCloudSave({
    v: 1,
    updatedAt,
    profile: profileBlock(p),
    stats: { ...p.stats },
    history: p.history.map((h) => ({ at: h.at, mode: h.mode, civ: h.civ, opponentCiv: h.opponentCiv, color: h.color, outcome: h.outcome, reason: String(h.reason), moves: h.moves, points: h.points })),
    progress: {
      points: { ...pr.points },
      awards: pr.awards.map((a) => ({ achievementId: a.achievementId, tier: a.tier, points: a.points, at: a.at })),
      counters: { ...pr.counters },
      sets: { ...pr.sets },
      lessons: { ...pr.lessons },
      processed: [...pr.processed],
      unlocksSeen: [...pr.unlocksSeen],
    },
    puzzles: { solved: { ...puzzles.solved } },
  })!;
}

/** A profile made from a save; `current` gives what the save does not carry (the rating mirror: kept for
 *  the same account, dropped with `newAccount` until the server sends the account's own). */
export function fromCloud(save: CloudSave, current: Profile = defaultProfile(), newAccount = false): { profile: Profile; puzzles: PuzzleProgress } {
  const s = save.profile;
  const civ = s.civ as CivilizationId;
  const ranks = {} as Profile['ranks'];
  for (const c of CIVS) ranks[c as CivilizationId] = { xp: 0, titleId: s.ranks[c].titleId, frameId: s.ranks[c].frameId, ...(s.ranks[c].chosen ? { chosen: true as const } : {}) };
  const progress = {
    ...current.progress,
    points: { ...save.progress.points },
    achievementPoints: save.progress.awards.reduce((n, a) => n + a.points, 0),
    awards: save.progress.awards.map((a) => ({ ...a })),
    counters: { ...save.progress.counters },
    sets: { ...save.progress.sets },
    lessons: { ...save.progress.lessons },
    processed: [...save.progress.processed],
    unlocksSeen: [...save.progress.unlocksSeen],
    // another account: the server sends its own rating on the next connect
    rating: newAccount ? null : current.progress.rating,
  } as Profile['progress'];
  const profile = normalize({
    ...defaultProfile(),
    username: s.username,
    civ,
    avatarId: s.avatar ? `${civ}-${s.avatar}` : null,
    look: { ...s.look },
    menuThemeId: s.menuThemeId,
    titleId: s.ranks[civ].titleId,
    frameId: s.ranks[civ].frameId,
    ranks,
    rankCiv: civ,
    progress,
    stats: { ...save.stats },
    history: save.history.map((h) => ({ ...h, civ: h.civ as CivilizationId, opponentCiv: h.opponentCiv as CivilizationId }) as MatchRecord),
    createdAt: s.createdAt || current.createdAt,
    onboarded: s.onboarded, // a reset profile keeps its name but is made anew
    ...(progress.rating ? {} : { ratingPending: true as const }),
  });
  return { profile, puzzles: { solved: { ...save.puzzles.solved } } };
}
