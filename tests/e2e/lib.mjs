// Shared steps of the browser tests: first-run onboarding (name only, classic look) and a
// profile whose highest MMR opens every civilization cosmetic, with a chosen look.
export const PROFILE_KEY = 'chess-civilizations.profile.v1';

/** Name-only onboarding: the ready screen, then the main menu. */
export async function onboard(page, name) {
  await page.waitForSelector('.setup-flow #profile-username');
  await page.fill('#profile-username', name);
  await page.click('[data-act="create"]');
  await page.waitForSelector('.sf-ready');
}

/**
 * Gives the stored profile a server rating whose peak opens all cosmetic tiers and selects
 * `look` (board/hall/pieces ids), then reloads. Same as a player who reached that MMR online.
 */
export async function unlockLook(page, look, url) {
  await page.evaluate(({ key, look }) => {
    const p = JSON.parse(localStorage.getItem(key));
    p.progress.rating = { mmr: 1200, peak: 1200, games: 12 };
    p.look = { ...p.look, ...look };
    localStorage.setItem(key, JSON.stringify(p));
  }, { key: PROFILE_KEY, look });
  await page.goto(url);
  await page.waitForSelector('.screen-menu .mm-modes');
  // the menu announces the newly opened cosmetics once
  const notice = page.locator('.unlock-notice');
  await notice.waitFor({ timeout: 3000 }).catch(() => {});
  const shown = (await notice.count()) > 0;
  if (shown) {
    await page.click('.modal [data-act="close"]');
    await page.waitForSelector('.modal-backdrop', { state: 'detached' }).catch(() => {});
  }
  return shown;
}

/** A civilization look: that civilization's board, first hall and character pieces. */
const BOARD = { turkish: 'turkish-velvet', japanese: 'japanese-navy', roman: 'roman-silver', egyptian: 'egyptian-teal' };
const HALL = { turkish: 'steppe-dawn', japanese: 'sakura-garden', roman: 'forum-night', egyptian: 'nile-moon' };
export const civLook = (civ) => ({ board: BOARD[civ], hall: HALL[civ], pieces: civ });
