/**
 * Piece Controller – the visual pieces: portrait in a side-coloured frame plus
 * a small role badge, standing on a pedestal (2.5D). Handles placement and
 * the animations (slide between squares, dissolve on capture). No chess logic.
 */
import type { BoardPiece, Color, MoveResult, PieceType, Square } from '../core/ChessEngine';
import type { CivilizationId } from '../civ/CivilizationManager';
import { assets } from '../assets/AssetManager';
import { t } from '../i18n/i18n';

export const PIECE_SYMBOL: Record<PieceType, string> = { k: 'K', q: 'Q', b: 'B', n: 'N', r: 'R', p: 'P' };

export type SquareToCell = (sq: Square) => { col: number; row: number };

export function createPortrait(civ: CivilizationId, type: PieceType, color: Color, extraClass = ''): HTMLDivElement {
  const el = document.createElement('div');
  el.className = `portrait side-${color === 'w' ? 'white' : 'black'} ${extraClass}`.trim();
  const img = document.createElement('img');
  img.src = assets.portrait(civ, type);
  img.alt = t(`piece.${type}`);
  img.draggable = false;
  const badge = document.createElement('span');
  badge.className = 'badge';
  badge.textContent = PIECE_SYMBOL[type];
  el.append(img, badge);
  return el;
}

export class PieceController {
  private layer: HTMLElement;
  private els = new Map<Square, HTMLDivElement>();
  private civFor: (color: Color) => CivilizationId = () => 'turkish';

  constructor(layer: HTMLElement, private toCell: SquareToCell) {
    this.layer = layer;
  }

  setCivResolver(fn: (color: Color) => CivilizationId): void {
    this.civFor = fn;
  }

  setOrientation(toCell: SquareToCell): void {
    this.toCell = toCell;
    for (const [sq, el] of this.els) this.place(el, sq);
  }

  /** Rebuilds every piece from scratch (new game / orientation change). */
  render(pieces: Map<Square, BoardPiece>): void {
    this.layer.replaceChildren();
    this.els.clear();
    for (const [sq, p] of pieces) this.add(sq, p);
  }

  /** Applies a move visually (slide, capture fade, castling rook, promotion). */
  applyMove(m: MoveResult): void {
    if (m.capturedSquare) {
      const victim = this.els.get(m.capturedSquare);
      if (victim) {
        this.els.delete(m.capturedSquare);
        victim.classList.add('captured');
        setTimeout(() => victim.remove(), 520);
      }
    }
    this.slide(m.from, m.to);
    if (m.rookMove) this.slide(m.rookMove.from, m.rookMove.to);
    if (m.promotion) {
      const el = this.els.get(m.to);
      if (el) {
        const fresh = this.add(m.to, { type: m.promotion, color: m.color });
        fresh.classList.add('promoted');
        el.remove();
      }
    }
  }

  private slide(from: Square, to: Square): void {
    const el = this.els.get(from);
    if (!el) return;
    this.els.delete(from);
    this.els.set(to, el);
    el.dataset.square = to;
    // Raise the moving piece above others during the slide.
    el.classList.add('moving');
    this.place(el, to);
    setTimeout(() => el.classList.remove('moving'), 420);
  }

  private add(sq: Square, p: BoardPiece): HTMLDivElement {
    const el = document.createElement('div');
    el.className = 'piece';
    el.dataset.square = sq;
    el.dataset.piece = `${p.color}${p.type}`;
    // 2.5D token: a flat pedestal on the board plane + an upright medallion.
    const base = document.createElement('div');
    base.className = `base side-${p.color === 'w' ? 'white' : 'black'}`;
    const token = document.createElement('div');
    token.className = 'token';
    token.append(createPortrait(this.civFor(p.color), p.type, p.color));
    el.append(base, token);
    this.place(el, sq);
    this.layer.append(el);
    this.els.set(sq, el);
    return el;
  }

  private place(el: HTMLElement, sq: Square): void {
    const { col, row } = this.toCell(sq);
    el.style.transform = `translate(${col * 100}%, ${row * 100}%)`;
  }

  pieceElement(sq: Square): HTMLDivElement | undefined {
    return this.els.get(sq);
  }
}
