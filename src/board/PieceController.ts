/**
 * Piece Controller – the visual pieces on the board: the civilization characters
 * (assets/pieces, cut from the reference sheets by scripts/piece-cutout), each
 * fitted inside its own square and never rotated when the board flips. Handles placement and the short animations (slide, capture fade,
 * promotion). Character portraits are used elsewhere (player strips, dialogs).
 * No chess logic here.
 */
import type { BoardPiece, Color, MoveResult, PieceType, Square } from '../core/ChessEngine';
import type { CivilizationId } from '../civ/CivilizationManager';
import { t } from '../i18n/i18n';
import { DEFAULT_PIECE_SET, isCivSet, isStarterSet, pieceAsset, pieceBust, pieceUrl, reportMissing, ROLE, type PieceStyle } from './pieceArt';
import { civStyle } from '../ui/kit';

export const PIECE_SYMBOL: Record<PieceType, string> = { k: 'K', q: 'Q', b: 'B', n: 'N', r: 'R', p: 'P' };

/** "Knight · Roman Cavalry" – role and character of a piece. */
export function pieceTitle(civ: PieceStyle, type: PieceType): string {
  if (!isCivSet(civ)) return t(`piece.${type}`);
  return `${t(`piece.${type}`)} · ${t(`char.${civ}.${ROLE[type]}`)}`;
}

export type SquareToCell = (sq: Square) => { col: number; row: number };

/**
 * Round medallion with the head and shoulders of a piece from the civilization's
 * set (the same figure that stands on the board), lit in the civilization's colour.
 */
export function createPortrait(civ: CivilizationId, type: PieceType, color: Color, extraClass = ''): HTMLDivElement {
  const el = document.createElement('div');
  el.className = `portrait bust side-${color === 'w' ? 'white' : 'black'} ${extraClass}`.trim();
  el.style.cssText = civStyle(civ);
  const img = document.createElement('img');
  img.src = pieceBust(civ, type, color);
  img.alt = pieceTitle(civ, type);
  img.draggable = false;
  el.append(img);
  return el;
}

export class PieceController {
  private layer: HTMLElement;
  private els = new Map<Square, HTMLDivElement>();
  private civFor: (color: Color) => PieceStyle = () => DEFAULT_PIECE_SET;
  /** Called after the pieces changed (labels for the squares). */
  onChange: (() => void) | null = null;

  constructor(layer: HTMLElement, private toCell: SquareToCell) {
    this.layer = layer;
  }

  /** The set each colour is drawn with: 'classic' or a civilization's characters. */
  setCivResolver(fn: (color: Color) => PieceStyle): void {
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
    this.onChange?.();
  }

  /** Applies a move visually (slide, capture fade, castling rook, promotion). */
  applyMove(m: MoveResult): void {
    if (m.capturedSquare) {
      const victim = this.els.get(m.capturedSquare);
      if (victim) {
        this.els.delete(m.capturedSquare);
        victim.classList.add('captured');
        setTimeout(() => victim.remove(), 260);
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
    this.onChange?.();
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
    setTimeout(() => el.classList.remove('moving'), 260);
  }

  private add(sq: Square, p: BoardPiece): HTMLDivElement {
    const el = document.createElement('div');
    el.className = 'piece';
    el.dataset.square = sq;
    el.dataset.piece = `${p.color}${p.type}`;
    const civ = this.civFor(p.color);
    el.dataset.civ = civ;
    if (civ === 'classic') el.classList.add('classic');
    if (isStarterSet(civ)) el.classList.add('starter');
    const img = document.createElement('img');
    img.className = 'piece-art';
    const src = pieceAsset(civ, p.type, p.color);
    img.src = src;
    img.addEventListener(
      'error',
      () => {
        reportMissing(src);
        img.src = pieceUrl(civ, p.type, p.color);
        el.classList.add('fallback');
      },
      { once: true },
    );
    const label = `${t(p.color === 'w' ? 'setup.white' : 'setup.black')} ${pieceTitle(civ, p.type)}`;
    el.dataset.label = label;
    el.dataset.title = pieceTitle(civ, p.type);
    img.alt = label;
    img.draggable = false;
    el.append(img);
    this.place(el, sq);
    this.layer.append(el);
    this.els.set(sq, el);
    return el;
  }

  private place(el: HTMLElement, sq: Square): void {
    const { col, row } = this.toCell(sq);
    el.style.transform = `translate(${col * 100}%, ${row * 100}%)`;
  }

  /** Accessible description of the piece on a square ("White Knight · Roman Cavalry"), if any. */
  labelAt(sq: Square): string | null {
    return this.els.get(sq)?.dataset.label ?? null;
  }

  /** Hover title ("Knight · Roman Cavalry"), if a piece stands on the square. */
  titleAt(sq: Square): string | null {
    return this.els.get(sq)?.dataset.title ?? null;
  }

  pieceElement(sq: Square): HTMLDivElement | undefined {
    return this.els.get(sq);
  }
}
