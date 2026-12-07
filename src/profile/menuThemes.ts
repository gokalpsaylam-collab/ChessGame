/**
 * Main-menu themes – the background of the main menu (and, dimmed, behind the other screens).
 * Pure data plus the rules that read it: adding a theme or a civilization reward is one entry here
 * (plus its file); nothing else needs to change.
 *
 *  - Starter themes (`group: 'starter'`): the five general wallpapers in public/assets/wallpapers/.
 *    The first is open from the start; the others open with the player level.
 *  - Civilization themes (`group: 'civ'`): a civilization's own scene, a progress reward. It opens with
 *    the level made from game points earned while playing *that* civilization only.
 *
 * Every unlock threshold is a multiple of THEME_LEVEL_STEP (5).
 */
import type { CivilizationId } from '../civ/CivilizationManager';
import { civLevel, civPointsOf, levelFromPoints, pointsForLevel, totalPoints, type Progress } from '../progress/progress';

const BASE = (import.meta.env?.BASE_URL ?? './') + 'assets/';

export const THEME_LEVEL_STEP = 5;

/** What opens a theme. */
export type ThemeUnlock =
  /** Always open. */
  | { kind: 'free' }
  /** Player level (from all game points). */
  | { kind: 'level'; level: number }
  /** Level with one civilization (from the game points earned while playing it). */
  | { kind: 'civLevel'; civ: CivilizationId; level: number };

export interface MenuTheme {
  id: string;
  group: 'starter' | 'civ';
  /** i18n key of the name (`theme.<id>`), with `.desc` for the description. */
  nameKey: string;
  /** The picture (starter themes); civilization themes use the civilization's menu scene and its flags. */
  file?: string;
  /** Pre-blurred, darkened copy shown behind the other screens. */
  soft?: string;
  civ?: CivilizationId;
  unlock: ThemeUnlock;
  /** Ids this theme had before (saved preferences move to it). */
  legacy?: string[];
  /** Animated details registered to this exact painting (see ui/hall.ts). */
  fx?: 'celestial';
}

const wall = (n: number) => `${BASE}wallpapers/main-menu-background-${n}.png`;
const wallSoft = (n: number) => `${BASE}wallpapers/main-menu-background-${n}-soft.webp`;

/** Starter themes, in gallery order. The first is the default of every new profile. */
export const STARTER_THEMES: MenuTheme[] = [
  { id: 'endless-observatory', group: 'starter', nameKey: 'theme.endless-observatory', file: wall(1), soft: wallSoft(1), unlock: { kind: 'free' }, legacy: ['celestial-hall', 'throne-hall'], fx: 'celestial' },
  { id: 'heart-of-the-board', group: 'starter', nameKey: 'theme.heart-of-the-board', file: wall(2), soft: wallSoft(2), unlock: { kind: 'level', level: 5 }, legacy: ['clockwork-board'] },
  { id: 'before-the-storm', group: 'starter', nameKey: 'theme.before-the-storm', file: wall(3), soft: wallSoft(3), unlock: { kind: 'level', level: 10 }, legacy: ['storm-of-kings'] },
  { id: 'echo-of-the-move', group: 'starter', nameKey: 'theme.echo-of-the-move', file: wall(4), soft: wallSoft(4), unlock: { kind: 'level', level: 15 }, legacy: ['knights-gambit'] },
  { id: 'last-stand', group: 'starter', nameKey: 'theme.last-stand', file: wall(5), soft: wallSoft(5), unlock: { kind: 'level', level: 20 }, legacy: ['window-of-dawn'] },
];

/** Civilization themes: one reward per civilization, at level 5 with that civilization. */
const civTheme = (civ: CivilizationId, level: number): MenuTheme => ({ id: `civ-${civ}`, group: 'civ', nameKey: `theme.civ-${civ}`, civ, unlock: { kind: 'civLevel', civ, level } });
export const CIV_THEMES: MenuTheme[] = [civTheme('turkish', 5), civTheme('japanese', 5), civTheme('egyptian', 5), civTheme('roman', 5)];

export const MENU_THEMES: MenuTheme[] = [...STARTER_THEMES, ...CIV_THEMES];
export const DEFAULT_THEME = STARTER_THEMES[0].id;

/** The theme's picture: its own file, or the civilization's menu scene (civilization themes). */
export function themeImage(theme: MenuTheme): string {
  return theme.file ?? `${BASE}civilizations/${theme.civ}/menu-scene.webp`;
}

export const findTheme = (id: string | null | undefined): MenuTheme | undefined => MENU_THEMES.find((t) => t.id === id);

/** A saved id (current or from before the theme list changed) → the theme it means now. */
export function resolveThemeId(id: string | null | undefined): string | undefined {
  if (!id) return undefined;
  return (findTheme(id) ?? MENU_THEMES.find((t) => t.legacy?.includes(id)))?.id;
}

/** Where the player stands on a theme's condition. */
export interface ThemeState {
  open: boolean;
  /** The level the condition counts (player level or the civilization's level); null for free themes. */
  level: number | null;
  target: number | null;
  /** Game points so far and the points the target level needs (for a progress bar). */
  points: number;
  pointsNeeded: number;
}

export function themeState(theme: MenuTheme, p: Pick<Progress, 'points' | 'civPoints'>): ThemeState {
  const u = theme.unlock;
  if (u.kind === 'free') return { open: true, level: null, target: null, points: 0, pointsNeeded: 0 };
  const points = u.kind === 'level' ? totalPoints(p) : civPointsOf(p, u.civ);
  const level = u.kind === 'level' ? levelFromPoints(points) : civLevel(p, u.civ);
  return { open: level >= u.level, level, target: u.level, points, pointsNeeded: pointsForLevel(u.level) };
}

export const isThemeOpen = (theme: MenuTheme, p: Pick<Progress, 'points' | 'civPoints'>) => themeState(theme, p).open;

/**
 * The theme a profile shows: its saved choice (moved to the new id if it was renamed) when that theme
 * still exists and its condition is met; otherwise the first starter theme.
 */
export function effectiveThemeId(saved: string | null | undefined, p: Pick<Progress, 'points' | 'civPoints'>): string {
  const theme = findTheme(resolveThemeId(saved));
  return theme && isThemeOpen(theme, p) ? theme.id : DEFAULT_THEME;
}
