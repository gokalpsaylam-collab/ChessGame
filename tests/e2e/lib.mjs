// Shared steps of the browser tests: first-run onboarding (name only, classic look) and a
// profile whose highest MMR opens every civilization cosmetic, with a chosen look.
export const PROFILE_KEY = 'chess-civilizations.profile.v1';

/** First launch: past the sign-in screen as a guest (a build without a game server opens on the profile form). */
export async function enterAsGuest(page) {
  await page.waitForSelector('.welcome [data-act="guest"], .setup-flow #profile-username');
  if (await page.locator('.welcome').count()) await page.click('.welcome [data-act="guest"]');
  await page.waitForSelector('.setup-flow #profile-username');
}

/** Name-only onboarding: the ready screen, then the main menu. */
export async function onboard(page, name) {
  await enterAsGuest(page);
  await page.fill('#profile-username', name);
  await page.click('[data-act="create"]');
  await page.waitForSelector('.sf-ready');
}

/**
 * Gives the stored profile a server rating whose peak opens all cosmetic tiers and selects
 * `look` (board/hall/pieces ids), then reloads. Same as a player who reached that MMR online.
 */
export async function unlockLook(page, look, url) {
  // civilization items belong to their civilization: the player plays that civilization
  const civ = civOfLook(look);
  await page.evaluate(({ key, look, civ }) => {
    const p = JSON.parse(localStorage.getItem(key));
    p.progress.rating = { mmr: 1200, peak: 1200, games: 12 };
    p.look = { ...p.look, ...look };
    if (civ) p.civ = civ;
    localStorage.setItem(key, JSON.stringify(p));
  }, { key: PROFILE_KEY, look, civ });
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
const CIVS = ['turkish', 'japanese', 'egyptian', 'roman'];
/** The civilization a look's civilization items belong to (null for a look of free items). */
export const civOfLook = (look) => (CIVS.includes(look.pieces) ? look.pieces : CIVS.find((c) => BOARD[c] === look.board || HALL[c] === look.hall) ?? null);

/** Gives the stored profile another civilization (the game itself lets a player choose it only once, with the profile). */
export async function playAs(page, civ, url) {
  await page.evaluate(({ key, civ }) => {
    const p = JSON.parse(localStorage.getItem(key));
    localStorage.setItem(key, JSON.stringify({ ...p, civ, avatarId: null }));
  }, { key: PROFILE_KEY, civ });
  await page.goto(url);
  await page.waitForSelector('.screen-menu .mm-modes');
}
