/**
 * Scroll edges: a window body or list that scrolls fades out at the edge where more content
 * waits (`data-fade="up"`, `"down"` or both; styles in src/styles.css, "v33"), so a cut-off row
 * reads as "there is more" instead of a clipped picture. Watches the windows and dialogs: any
 * element in them that scrolls vertically and overflows gets the attribute, kept current on scroll, resize and
 * screen changes.
 */
const EDGE = 4;

function update(el: HTMLElement): void {
  const s = getComputedStyle(el);
  const scrolls = /auto|scroll/.test(s.overflowY) && el.scrollHeight > el.clientHeight + EDGE;
  const fade = scrolls ? [el.scrollTop > EDGE ? 'up' : '', el.scrollTop + el.clientHeight < el.scrollHeight - EDGE ? 'down' : ''].filter(Boolean).join(' ') : '';
  if (fade) {
    if (el.dataset.fade !== fade) el.dataset.fade = fade;
  } else if (el.dataset.fade !== undefined) delete el.dataset.fade;
}

/** Windows and dialogs only: the match screen (clocks, moves) is left alone. */
const SCOPE = '.w-window *, .modal, .modal *';

function sweep(root: HTMLElement): void {
  for (const el of root.querySelectorAll<HTMLElement>(SCOPE)) {
    // only boxes that can scroll at all (cheap check before reading styles)
    if (el.scrollHeight > el.clientHeight + EDGE || el.dataset.fade !== undefined) update(el);
  }
}

/** Starts watching the windows under `root` (the app's main element) and the dialogs. */
export function watchScrollEdges(root: HTMLElement): void {
  let queued = 0;
  const later = () => {
    if (queued) return;
    queued = requestAnimationFrame(() => {
      queued = 0;
      sweep(root);
    });
  };
  new MutationObserver(later).observe(document.body, { childList: true, subtree: true });
  window.addEventListener('resize', later);
  document.addEventListener('scroll', (e) => e.target instanceof HTMLElement && e.target.closest('.w-window, .modal') && update(e.target), { capture: true, passive: true });
  // images and fonts change heights after the first paint
  root.addEventListener('load', later, { capture: true });
  void document.fonts?.ready.then(later);
  later();
}
