/**
 * The introduction in the page itself (index.html, `.first`: what the game is and what it costs). A new visitor on the web
 * sees it at once; the game is usually ready a moment later, so the text stays over it long enough to be read, then
 * fades slowly into the entry screen. A click beside its links, Esc or Enter goes on at once.
 *
 * Not held: for a player with a profile and in the apps (never shown there), on an invite or watch link (a friend is
 * waiting), and under automated tests (`navigator.webdriver`).
 */
export const FIRST_TEXT_MS = 3000;
/** The text goes first, then the ground behind it opens (src/styles.css): the words of the two screens never mix. */
export const FIRST_FADE_MS = 2200;

/**
 * Call before anything is drawn: lifts the text out of `#app`, over the game, where it stood. The returned function says
 * that the game is ready; the text never leaves before that.
 */
export function holdFirstText(): () => void {
  const text = document.querySelector<HTMLElement>('#app > .first');
  if (!text?.getClientRects().length || navigator.webdriver || /^#(join|watch)=/.test(location.hash)) return () => {};
  const cover = document.createElement('div');
  cover.className = 'first-cover';
  const scrolled = document.scrollingElement?.scrollTop ?? 0;
  cover.append(text);
  document.body.append(cover);
  cover.scrollTop = scrolled;

  let ready = false;
  let read = false;
  const leave = () => {
    read = true;
    if (!ready) return;
    clearTimeout(timer);
    document.removeEventListener('keydown', onKey, true);
    cover.classList.add('is-leaving'); // lets clicks through: the entry screen can be used while the text fades
    setTimeout(() => cover.remove(), FIRST_FADE_MS);
  };
  const onKey = (e: KeyboardEvent) => {
    if ((e.key !== 'Escape' && e.key !== 'Enter') || (e.target as HTMLElement).closest?.('a')) return;
    e.preventDefault();
    e.stopPropagation();
    leave();
  };
  // counted from when the text appeared: on a slow connection it has been there for a while already
  const shown = performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? performance.now();
  const timer = setTimeout(leave, Math.max(0, shown + FIRST_TEXT_MS - performance.now()));
  document.addEventListener('keydown', onKey, true);
  cover.addEventListener('click', (e) => (e.target as HTMLElement).closest('a') || leave());
  return () => {
    ready = true;
    if (read) leave();
  };
}
