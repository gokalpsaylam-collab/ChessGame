/**
 * A choice on a menu screen draws the screen (or a part of it) again: the player stays where they were in every list.
 * The browser only does this by itself for elements that stay in the page, and Safari has no scroll anchoring at all.
 * Unity: Win.KeepPlace in App/Window.cs.
 */

/** A scrolled element is found again by its first class and its place among the elements with that class. */
type Place = { cls: string; at: number; top: number; left: number };

/** Remembers how far everything inside `root` is scrolled; the returned function scrolls a (new) root the same way. */
export function readScroll(root: ParentNode): (root: ParentNode) => void {
  const places: Place[] = [];
  root.querySelectorAll<HTMLElement>('*').forEach((el) => {
    if (!el.scrollTop && !el.scrollLeft) return;
    const cls = el.classList[0];
    if (cls) places.push({ cls, at: [...root.querySelectorAll(`.${CSS.escape(cls)}`)].indexOf(el), top: el.scrollTop, left: el.scrollLeft });
  });
  return (next) => {
    for (const p of places) {
      const el = next.querySelectorAll<HTMLElement>(`.${CSS.escape(p.cls)}`)[p.at];
      if (!el) continue;
      el.scrollTop = p.top;
      el.scrollLeft = p.left;
    }
  };
}

/** Finds the same control again after a repaint: its tag and its data attributes. */
export function selectorOf(el: HTMLElement): string {
  const attr = (k: string) => k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
  return el.tagName.toLowerCase() + Object.entries(el.dataset).map(([k, v]) => `[data-${attr(k)}="${CSS.escape(v ?? '')}"]`).join('');
}

/**
 * Runs `paint`, then puts `root`, everything in it and everything around it (the page too) back where it was.
 * `held`: the control just used (a selector). It stays under the finger even when something above it got taller or shorter.
 */
export function keepScroll(root: HTMLElement, paint: () => void, held = ''): void {
  const inside = readScroll(root);
  const around: { el: Element; top: number; left: number }[] = [];
  for (let el: Element | null = root; el; el = el.parentElement) if (el.scrollTop || el.scrollLeft) around.push({ el, top: el.scrollTop, left: el.scrollLeft });
  const was = held ? root.querySelector(held)?.getBoundingClientRect().top : undefined;
  if (was !== undefined) root.style.paddingBottom = '';
  paint();
  inside(root);
  for (const { el, top, left } of around) {
    el.scrollTop = top;
    el.scrollLeft = left;
  }
  const now = was === undefined ? null : root.querySelector(held);
  if (!now) return;
  const off = () => now.getBoundingClientRect().top - was!;
  // the lists around it, from the inside out, take up what it moved
  for (let el = now.parentElement; el; el = el.parentElement) {
    if (Math.abs(off()) < 1) return;
    if (el !== document.scrollingElement && !(el.scrollHeight > el.clientHeight && /auto|scroll/.test(getComputedStyle(el).overflowY))) continue;
    el.scrollTop += off();
    // the new content is too short to be scrolled that far: room under it until the next paint
    if (off() >= 1 && el.scrollTop > 0 && el !== root && el.contains(root)) {
      root.style.transitionProperty = 'none'; // the room must be there at once
      root.style.paddingBottom = `${parseFloat(getComputedStyle(root).paddingBottom) + Math.ceil(off())}px`;
      el.scrollTop += off();
    }
  }
}
