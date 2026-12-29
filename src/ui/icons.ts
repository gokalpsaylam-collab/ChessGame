/**
 * Icon system – one stroke style (24px grid, 1.75 stroke, round joins),
 * always drawn in currentColor so buttons/panels control the tint.
 */
const PATHS = {
  play: '<path d="M7 4.5v15l12-7.5z" fill="currentColor" stroke="none"/>',
  pause: '<path d="M7 4.5h3.5v15H7zM13.5 4.5H17v15h-3.5z" fill="currentColor" stroke="none"/>',
  image: '<rect x="3.5" y="5" width="17" height="14" rx="1.5"/><circle cx="9" cy="10" r="1.6"/><path d="M4 17l5-4.5 3.5 3 3-2.5 4.5 4"/>',
  settings:
    '<circle cx="12" cy="12" r="3.2"/><path d="M12 2.8v2.4M12 18.8v2.4M21.2 12h-2.4M5.2 12H2.8M18.5 5.5l-1.7 1.7M7.2 16.8l-1.7 1.7M18.5 18.5l-1.7-1.7M7.2 7.2 5.5 5.5"/><circle cx="12" cy="12" r="6.4"/>',
  exit: '<path d="M14 4h4.5A1.5 1.5 0 0 1 20 5.5v13a1.5 1.5 0 0 1-1.5 1.5H14"/><path d="M10 8l-4 4 4 4M6 12h10"/>',
  restart: '<path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3"/><path d="M4 4.5v4h4"/>',
  home: '<path d="M4 11.5 12 4l8 7.5"/><path d="M6.5 10v9.5h11V10"/><path d="M10 19.5v-5h4v5"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  edit: '<path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4z"/><path d="M13.5 6.5l4 4"/>',
  undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
  bulb: '<path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.6 10.8c.7.6 1.1 1.4 1.1 2.2h5c0-.8.4-1.6 1.1-2.2A6 6 0 0 0 12 3z"/>',
  flip: '<path d="M20 9a8 8 0 0 0-14.5-3"/><path d="M5 2.5V6h3.5"/><path d="M4 15a8 8 0 0 0 14.5 3"/><path d="M19 21.5V18h-3.5"/>',
  menu: '<path d="M4 6.5h16M4 12h16M4 17.5h16"/>',
  next: '<path d="M9 5l7 7-7 7"/>',
  down: '<path d="M5 9l7 7 7-7"/>',
  install: '<path d="M12 4v11M7.5 10.5L12 15l4.5-4.5M5 19.5h14"/>',
  crown: '<path d="M4 17.5 3 7l5 4 4-6 4 6 5-4-1 10.5z"/><path d="M5 20.5h14"/>',
  swords: '<path d="M4 4l9.5 9.5M4 4h3.5L17 13.5M4 4v3.5l9.5 9.5"/><path d="M14 17l3 3 3-3-3-3zM20 4l-6.5 6.5M20 4h-3.5M20 4v3.5"/>',
  scale: '<path d="M12 4v16M7 20h10M5 7h14"/><path d="M5 7l-2.5 6h5zM19 7l-2.5 6h5z"/>',
  music: '<path d="M9 18V6l10-2v12"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="16.5" cy="16" r="2.5"/>',
  sound: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>',
  mute: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M16 9.5l5 5M21 9.5l-5 5"/>',
  eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>',
  lock: '<rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8.5 10.5V7.5a3.5 3.5 0 0 1 7 0v3"/>',
  sparkle: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M19 16l.7 1.8 1.8.7-1.8.7L19 21l-.7-1.8-1.8-.7 1.8-.7z"/>',
  shield: '<path d="M12 3l7.5 3v5.5c0 4.6-3.2 8-7.5 9.5-4.3-1.5-7.5-4.9-7.5-9.5V6z"/>',
  history: '<path d="M4 6h16M4 12h16M4 18h10"/>',
  chat: '<path d="M4 6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v8.5a2 2 0 0 1-2 2h-7.5L6 20.5v-4H6a2 2 0 0 1-2-2z"/><path d="M8.5 10.2h.01M12 10.2h.01M15.5 10.2h.01" stroke-width="2.6" stroke-linecap="round"/>',
  cpu: '<rect x="6" y="6" width="12" height="12" rx="2"/><path d="M9.5 9.5h5v5h-5zM9 3v3M15 3v3M9 18v3M15 18v3M3 9h3M3 15h3M18 9h3M18 15h3"/>',
  swap: '<path d="M5 9h14l-2.6-2.6M19 15H5l2.6 2.6M9.5 5.5v13M14.5 5.5v13"/>',
  rank: '<path d="M12 3l7.5 3v5.5c0 4.6-3.2 8-7.5 9.5-4.3-1.5-7.5-4.9-7.5-9.5V6z"/><path d="M8.5 12.5 12 9.5l3.5 3M8.5 16 12 13l3.5 3"/>',
  shop: '<path d="M4.5 9.5 6 4h12l1.5 5.5"/><path d="M4.5 9.5a2.5 2.5 0 0 0 5 0 2.5 2.5 0 0 0 5 0 2.5 2.5 0 0 0 5 0"/><path d="M6 12.5V20h12v-7.5M10 20v-4.5h4V20"/>',
  user: '<circle cx="12" cy="8.5" r="3.8"/><path d="M4.5 20c1.2-3.8 4-5.6 7.5-5.6s6.3 1.8 7.5 5.6"/>',
  pawn: '<circle cx="12" cy="6.5" r="2.8"/><path d="M9.6 10h4.8c-.3 2.4 1.3 5.2 2.4 8H7.2c1.1-2.8 2.7-5.6 2.4-8Z"/><path d="M5.5 20.5h13"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  alert: '<path d="M12 3.5 21.5 20h-19z"/><path d="M12 9.5v5"/><circle cx="12" cy="17.2" r="0.6" fill="currentColor"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  globe: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.6 2.4 3.8 5.2 3.8 8.5s-1.2 6.1-3.8 8.5c-2.6-2.4-3.8-5.2-3.8-8.5S9.4 5.9 12 3.5z"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1.2 1.2"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1.2-1.2"/>',
  target: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.8"/><circle cx="12" cy="12" r="1.2" fill="currentColor"/>',
  users: '<circle cx="8.5" cy="8.5" r="3.2"/><circle cx="16.5" cy="8.5" r="3.2"/><path d="M2.5 19c.8-3.2 3.1-4.8 6-4.8s5.2 1.6 6 4.8"/><path d="M13.4 14.6c.9-.3 2-.4 3.1-.4 2.9 0 5.2 1.6 6 4.8"/>',
  star: '<path d="M12 2.8l2.8 5.9 6.4.8-4.7 4.4 1.2 6.4L12 17.2l-5.7 3.1 1.2-6.4L2.8 9.5l6.4-.8z"/>',
  dice: '<rect x="4" y="4" width="16" height="16" rx="3"/><circle cx="8.5" cy="8.5" r="1.2" fill="currentColor"/><circle cx="15.5" cy="8.5" r="1.2" fill="currentColor"/><circle cx="12" cy="12" r="1.2" fill="currentColor"/><circle cx="8.5" cy="15.5" r="1.2" fill="currentColor"/><circle cx="15.5" cy="15.5" r="1.2" fill="currentColor"/>',
  book: '<path d="M12 6.5C10 5 7.2 4.5 3.5 4.8v13c3.7-.3 6.5.2 8.5 1.7 2-1.5 4.8-2 8.5-1.7v-13C16.8 4.5 14 5 12 6.5z"/><path d="M12 6.5v13"/>',
  board: '<rect x="4" y="4" width="16" height="16" rx="1"/><path d="M4 8h4V4M8 12h4V8h4V4M12 16h4v-4h4M16 20v-4M4 16h4v-4H4M8 20v-4h4v4" fill="none"/><path d="M4 4h4v4H4zM12 4h4v4h-4zM8 8h4v4H8zM16 8h4v4h-4zM4 12h4v4H4zM12 12h4v4h-4zM8 16h4v4H8zM16 16h4v4h-4z" fill="currentColor" stroke="none" opacity=".75"/>',
} as const;

export type IconName = keyof typeof PATHS;

export function icon(name: IconName, cls = ''): string {
  return `<svg class="icon ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PATHS[name]}</svg>`;
}

/**
 * Dock tool icons – heavier than the line icons above (2.2 stroke, filled arrow heads) so they read as struck metal
 * on the dark dock. Drawn with a vertical metal gradient whose stops follow the host theme (--metal-hi / --metal /
 * --metal-lo), so one set serves all four civilizations (gold, or silver for Rome).
 */
const TOOL_PATHS = {
  undo: '<path d="M8.6 9.4h5.6a5.4 5.4 0 0 1 0 10.8h-2.4" fill="none" stroke-width="2.6"/><path d="M2.6 9.4 9.6 3.4v12z" stroke-width="1.1"/>',
  bulb:
    '<path d="M12 1.6a7 7 0 0 0-4.2 12.6c.8.6 1.2 1.4 1.2 2.3v.8h6v-.8c0-.9.4-1.7 1.2-2.3A7 7 0 0 0 12 1.6z" fill="none" stroke-width="2"/>' +
    '<path d="M12 17.2v-4.6" fill="none" stroke-width="1.5"/><circle cx="12" cy="10.4" r="1.6" fill="none" stroke-width="1.4"/>' +
    '<path d="M8.9 19.8h6.2" fill="none" stroke-width="2"/><path d="M10.3 22.3h3.4" fill="none" stroke-width="2"/>',
  flag: '<path d="M5.4 22V2.6" fill="none" stroke-width="2.4"/><path d="M6.4 3.4h12.4l-3.2 4.6 3.2 4.6H6.4z" stroke-width="1.2"/>',
  half:
    '<path d="M4.2 9.6 8 3.2v10.2" fill="none" stroke-width="2.2"/><path d="M17.8 3.2 6.2 20.8" fill="none" stroke-width="2"/>' +
    '<path d="M13.4 14.6a3 3 0 1 1 5.4 1.9l-5.6 4.4h6.2" fill="none" stroke-width="2.2"/>',
  // redo: the undo arrow, mirrored
  redo: '<g transform="matrix(-1 0 0 1 24 0)"><path d="M8.6 9.4h5.6a5.4 5.4 0 0 1 0 10.8h-2.4" fill="none" stroke-width="2.6"/><path d="M2.6 9.4 9.6 3.4v12z" stroke-width="1.1"/></g>',
  // history review: one move back / forward, and back to the live position (to the end)
  prev: '<path d="M16.4 4.2 6.6 12l9.8 7.8z" stroke-width="1.2"/>',
  next: '<path d="M7.6 4.2 17.4 12l-9.8 7.8z" stroke-width="1.2"/>',
  live: '<path d="M3.6 4.6 12.2 12l-8.6 7.4z" stroke-width="1.1"/><path d="M11.6 4.6 20.2 12l-8.6 7.4z" stroke-width="1.1"/><path d="M21.2 4v16" fill="none" stroke-width="2.2"/>',
  // leave (stop watching): a door frame with an arrow going out
  leave: '<path d="M10.4 3.2H4.6v17.6h5.8" fill="none" stroke-width="2.4"/><path d="M9.2 12h8.4" fill="none" stroke-width="2.4"/><path d="M15.4 7.2 21 12l-5.6 4.8z" stroke-width="1.1"/>',
  // the finished game's result window
  crown: '<path d="M4.6 17.4 3 6.8l5.2 4L12 4l3.8 6.8 5.2-4-1.6 10.6z" stroke-width="1.3"/><path d="M5 21h14" fill="none" stroke-width="2.2"/>',
  flip:
    '<path d="M4.4 11.6A7.6 7.6 0 0 1 16.4 5.4" fill="none" stroke-width="2.2"/><path d="M20.6 3.2v6.4h-6.4z" stroke-width="1"/>' +
    '<path d="M19.6 12.4A7.6 7.6 0 0 1 7.6 18.6" fill="none" stroke-width="2.2"/><path d="M3.4 20.8v-6.4h6.4z" stroke-width="1"/>',
} as const;

export type ToolIconName = keyof typeof TOOL_PATHS;

export function toolIcon(name: ToolIconName): string {
  const id = `tool-metal-${name}`;
  return `<svg class="tool-ic" viewBox="0 0 24 24" stroke="url(#${id})" fill="url(#${id})" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">` +
    `<defs><linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="0" y1="2" x2="0" y2="22"><stop offset="0" style="stop-color:var(--tool-ic-1)"/><stop offset="0.55" style="stop-color:var(--tool-ic-2)"/><stop offset="1" style="stop-color:var(--tool-ic-3)"/></linearGradient></defs>` +
    `${TOOL_PATHS[name]}</svg>`;
}
