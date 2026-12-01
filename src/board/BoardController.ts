/**
 * Board Controller – the 8x8 board, drawn as a tilted 2.5D slab: squares, A–H / 1–8 coordinates,
 * orientation (player's pieces always at the bottom), highlights and click
 * input. Move legality comes from a delegate; the board itself has no rules.
 */
import type { Color, MoveResult, Square } from '../core/ChessEngine';
import { PieceController } from './PieceController';
import { assets } from '../assets/AssetManager';

export interface BoardDelegate {
  canSelect(sq: Square): boolean;
  targets(sq: Square): { to: Square; isCapture: boolean }[];
  /** Called when the user picks a legal target. */
  onMoveRequest(from: Square, to: Square): void;
  onSelect?(sq: Square): void;
}

export interface BoardTheme {
  id: string;
  light: string;
  dark: string;
}

export const DEFAULT_BOARD_THEME: BoardTheme = { id: 'default', light: '#aeb5bd', dark: '#1b1e23' };

const FILES = 'abcdefgh';

export class BoardController {
  readonly root: HTMLElement;
  readonly pieces: PieceController;
  private squaresEl: HTMLElement;
  private squareEls = new Map<Square, HTMLElement>();
  private orientation: Color = 'w';
  private selected: Square | null = null;
  private showLegal = true;
  private delegate: BoardDelegate | null = null;

  constructor() {
    this.root = document.createElement('div');
    this.root.className = 'board-frame';
    // board-stage gives perspective; board-frame is the tilted (2.5D) slab.
    this.root.innerHTML = `
      <div class="board-stage">
        <div class="board-plane">
          <div class="frame-edge" aria-hidden="true"></div>
          <div class="coords coords-files"></div>
          <div class="coords coords-ranks"></div>
          <div class="board">
            <div class="squares"></div>
            <div class="pieces-layer"></div>
          </div>
        </div>
      </div>`;
    this.squaresEl = this.root.querySelector('.squares')!;
    const layer = this.root.querySelector<HTMLElement>('.pieces-layer')!;
    this.pieces = new PieceController(layer, (sq) => this.cell(sq));
    this.buildSquares();
    // Upright pieces overlap the square behind them, so clicks on a piece
    // resolve to the piece's own square.
    this.root.querySelector('.board')!.addEventListener('click', (e) => this.handleClick(e));
  }

  setDelegate(d: BoardDelegate): void {
    this.delegate = d;
  }

  async applyTheme(theme: BoardTheme = DEFAULT_BOARD_THEME): Promise<void> {
    const board = this.root.querySelector<HTMLElement>('.board')!;
    board.style.setProperty('--sq-light', theme.light);
    board.style.setProperty('--sq-dark', theme.dark);
    const img = await assets.boardImage(theme.id);
    board.classList.toggle('has-image', !!img);
    board.style.backgroundImage = img ? `url("${img}")` : '';
  }

  setShowLegalMoves(v: boolean): void {
    this.showLegal = v;
    if (this.selected) this.select(this.selected);
  }

  setOrientation(color: Color): void {
    this.orientation = color;
    this.buildSquares();
    this.pieces.setOrientation((sq) => this.cell(sq));
  }

  cell(sq: Square): { col: number; row: number } {
    const f = FILES.indexOf(sq[0]);
    const r = Number(sq[1]) - 1;
    return this.orientation === 'w' ? { col: f, row: 7 - r } : { col: 7 - f, row: r };
  }

  private buildSquares(): void {
    this.squaresEl.replaceChildren();
    this.squareEls.clear();
    const cells: { sq: Square; col: number; row: number }[] = [];
    for (const f of FILES) for (let r = 1; r <= 8; r++) {
      const sq = `${f}${r}` as Square;
      cells.push({ sq, ...this.cell(sq) });
    }
    cells.sort((a, b) => a.row - b.row || a.col - b.col);
    for (const { sq } of cells) {
      const el = document.createElement('div');
      const f = FILES.indexOf(sq[0]);
      const r = Number(sq[1]) - 1;
      el.className = `square ${(f + r) % 2 === 0 ? 'dark' : 'light'}`;
      el.dataset.square = sq;
      this.squaresEl.append(el);
      this.squareEls.set(sq, el);
    }
    const files = this.root.querySelector('.coords-files')!;
    const ranks = this.root.querySelector('.coords-ranks')!;
    const fileOrder = this.orientation === 'w' ? [...FILES] : [...FILES].reverse();
    const rankOrder = this.orientation === 'w' ? [8, 7, 6, 5, 4, 3, 2, 1] : [1, 2, 3, 4, 5, 6, 7, 8];
    files.innerHTML = fileOrder.map((f) => `<span>${f.toUpperCase()}</span>`).join('');
    ranks.innerHTML = rankOrder.map((r) => `<span>${r}</span>`).join('');
  }

  /**
   * Upright medallions overlap the square behind them, so one click point can
   * be both "a piece's face" and "the square behind it". Resolve it the way a
   * player means it: with a piece selected, a legal target wins (capturing by
   * clicking the enemy's face first); otherwise the clicked face is selected.
   */
  private handleClick(e: Event): void {
    if (!this.delegate) return;
    const ev = e as MouseEvent;
    const stack = document.elementsFromPoint(ev.clientX, ev.clientY) as HTMLElement[];
    const pieceSq = stack.find((el) => el.closest?.('.piece'))?.closest<HTMLElement>('.piece')?.dataset.square as Square | undefined;
    const boardSq = stack.find((el) => el.classList?.contains('square'))?.dataset.square as Square | undefined;
    const fallback = (e.target as HTMLElement).closest<HTMLElement>('.piece, .square')?.dataset.square as Square | undefined;
    const candidates = [pieceSq, boardSq, fallback].filter((s): s is Square => !!s);
    if (!candidates.length) return;

    if (this.selected) {
      const targets = this.delegate.targets(this.selected);
      const hit = candidates.find((sq) => targets.some((m) => m.to === sq));
      if (hit) {
        const from = this.selected;
        this.clearSelection();
        this.delegate.onMoveRequest(from, hit);
        return;
      }
      if (candidates[0] === this.selected) {
        this.clearSelection();
        return;
      }
    }
    const pick = candidates.find((sq) => this.delegate!.canSelect(sq));
    if (pick) {
      this.select(pick);
      this.delegate.onSelect?.(pick);
    } else {
      this.clearSelection();
    }
  }

  select(sq: Square): void {
    this.clearMarks(['selected', 'target', 'capture-target']);
    this.selected = sq;
    this.squareEls.get(sq)?.classList.add('selected');
    this.pieces.pieceElement(sq)?.classList.add('selected');
    if (!this.showLegal || !this.delegate) return;
    for (const m of this.delegate.targets(sq)) {
      this.squareEls.get(m.to)?.classList.add(m.isCapture ? 'capture-target' : 'target');
    }
  }

  clearSelection(): void {
    if (this.selected) this.pieces.pieceElement(this.selected)?.classList.remove('selected');
    this.root.querySelectorAll('.piece.selected').forEach((el) => el.classList.remove('selected'));
    this.selected = null;
    this.clearMarks(['selected', 'target', 'capture-target']);
  }

  /** Last move + check highlights. */
  markState(lastMove: MoveResult | null, checkSquare: Square | null): void {
    this.clearMarks(['last-from', 'last-to', 'in-check']);
    if (lastMove) {
      this.squareEls.get(lastMove.from)?.classList.add('last-from');
      this.squareEls.get(lastMove.to)?.classList.add('last-to');
    }
    if (checkSquare) this.squareEls.get(checkSquare)?.classList.add('in-check');
  }

  setInteractive(v: boolean): void {
    this.root.classList.toggle('locked', !v);
    if (!v) this.clearSelection();
  }

  private clearMarks(classes: string[]): void {
    for (const el of this.squareEls.values()) el.classList.remove(...classes);
  }
}
