import { BOARDS, findById } from './catalog';
import { BOARD_ART } from './boardArt';

/** Everything the board needs to draw a catalog board ('classic' = the plain wooden CSS board). */
export function boardLook(boardId: string) {
  if (boardId === 'classic') return { className: 'board-classic' } as { className: string; image?: string; emblem?: string; slice?: [number, number, number, number]; ink?: string };
  const b = findById(BOARDS, boardId) ?? BOARDS[0];
  const art = BOARD_ART[b.id];
  return { className: b.className, image: b.image, emblem: art?.emblem ? b.emblem : undefined, slice: art?.slice, ink: art?.ink };
}
