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
  /** The user tried a move that is not legal (from → to). */
  onIllegal?(from: Square, to: Square): void;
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
    // Flat, top-down board: a thin walnut frame holding the coordinates.
    this.root.innerHTML = `
      <div class="coords coords-files" aria-hidden="true"></div>
      <div class="coords coords-ranks" aria-hidden="true"></div>
      <div class="board">
        <div class="squares"></div>
        <div class="pieces-layer"></div>
      </div>`;
    this.squaresEl = this.root.querySelector('.squares')!;
    const layer = this.root.querySelector<HTMLElement>('.pieces-layer')!;
    this.pieces = new PieceController(layer, (sq) => this.cell(sq));
    this.pieces.onChange = () => this.labelSquares();
    this.buildSquares();
    const board = this.root.querySelector<HTMLElement>('.board')!;
    // Pieces ignore the pointer, so every click lands on its square.
    board.addEventListener('click', (e) => this.handleClick(e));
    // drag & drop (mouse, pen and touch)
    board.addEventListener('pointerdown', (e) => this.dragStart(e));
    board.addEventListener('pointermove', (e) => this.dragMove(e));
    board.addEventListener('pointerup', (e) => this.dragEnd(e));
    board.addEventListener('pointercancel', () => this.dragCancel());
    // no native drag of a piece image or of selected text: it cancels the pointer and the drag is lost
    board.addEventListener('dragstart', (e) => e.preventDefault());
    board.addEventListener('selectstart', (e) => e.preventDefault());
    // keyboard: a square cursor moved with the arrow keys, Enter / Space to pick and move
    board.tabIndex = 0;
    board.setAttribute('role', 'application');
    board.setAttribute('aria-roledescription', 'chessboard');
    board.addEventListener('keydown', (e) => this.onKey(e));
    board.addEventListener('focus', () => this.showCursor(board.matches(':focus-visible')));
    board.addEventListener('blur', () => this.showCursor(false));
    this.live = document.createElement('div');
    this.live.className = 'sr-only';
    this.live.setAttribute('aria-live', 'polite');
    this.root.append(this.live);
  }

  // ───────── keyboard ─────────
  private cursor: Square = 'e2';
  private live: HTMLElement;
  /** Label for the board itself (set by the screen). */
  setLabel(label: string): void {
    this.root.querySelector('.board')!.setAttribute('aria-label', label);
  }

  private showCursor(on: boolean): void {
    for (const el of this.squareEls.values()) el.classList.remove('kbd-cursor');
    if (on) {
      this.squareEls.get(this.cursor)?.classList.add('kbd-cursor');
      this.announce();
    }
  }

  private announce(): void {
    const el = this.squareEls.get(this.cursor);
    const target = this.selected && el && (el.classList.contains('target') || el.classList.contains('capture-target'));
    this.live.textContent = `${el?.getAttribute('aria-label') ?? this.cursor}${target ? ' · ✓' : ''}`;
  }

  private onKey(e: KeyboardEvent): void {
    const dirs: Record<string, [number, number]> = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };
    if (dirs[e.key]) {
      e.preventDefault();
      if (!this.root.querySelector('.kbd-cursor')) return this.showCursor(true);
      const { col, row } = this.cell(this.cursor);
      const c = Math.min(7, Math.max(0, col + dirs[e.key][0]));
      const r = Math.min(7, Math.max(0, row + dirs[e.key][1]));
      // back from screen cell to square name
      const f = this.orientation === 'w' ? c : 7 - c;
      const rank = this.orientation === 'w' ? 8 - r : r + 1;
      this.cursor = `${FILES[f]}${rank}` as Square;
      this.showCursor(true);
      return;
    }
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      this.squareEls.get(this.cursor)?.click();
      this.showCursor(true);
      return;
    }
    if (e.key === 'Escape' && this.selected) {
      e.stopPropagation();
      this.clearSelection();
    }
  }

  // ───────── drag & drop ─────────
  private drag: { from: Square; id: number; x: number; y: number; ghost: HTMLElement | null; moved: boolean } | null = null;
  private suppressClick = false;

  private squareAt(x: number, y: number): Square | null {
    const el = document.elementFromPoint(x, y)?.closest<HTMLElement>('.square');
    return (el?.dataset.square as Square) ?? null;
  }

  private dragStart(e: PointerEvent): void {
    if (!this.delegate || this.root.classList.contains('locked') || e.button !== 0) return;
    const sq = this.squareAt(e.clientX, e.clientY);
    if (!sq || !this.delegate.canSelect(sq)) return;
    this.drag = { from: sq, id: e.pointerId, x: e.clientX, y: e.clientY, ghost: null, moved: false };
  }

  private dragMove(e: PointerEvent): void {
    const d = this.drag;
    if (!d || e.pointerId !== d.id) return;
    if (!d.moved) {
      if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 6) return;
      d.moved = true;
      (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
      if (this.selected !== d.from) this.select(d.from);
      const piece = this.pieces.pieceElement(d.from);
      const art = piece?.querySelector('img');
      if (piece && art) {
        const r = piece.getBoundingClientRect();
        const ghost = document.createElement('div');
        ghost.className = 'drag-ghost';
        ghost.style.width = `${r.width}px`;
        ghost.style.height = `${r.height}px`;
        ghost.append(art.cloneNode());
        document.body.append(ghost);
        d.ghost = ghost;
        piece.classList.add('dragging');
      }
    }
    if (d.ghost) d.ghost.style.transform = `translate(${e.clientX - d.ghost.offsetWidth / 2}px, ${e.clientY - d.ghost.offsetHeight * 0.75}px) scale(1.12)`;
  }

  private dragEnd(e: PointerEvent): void {
    const d = this.drag;
    if (!d || e.pointerId !== d.id) return;
    this.drag = null;
    if (!d.moved) return; // a plain click: the click handler takes it
    this.suppressClick = true;
    setTimeout(() => (this.suppressClick = false), 0);
    d.ghost?.remove();
    this.pieces.pieceElement(d.from)?.classList.remove('dragging');
    const to = this.squareAt(e.clientX, e.clientY);
    if (to && this.delegate && to !== d.from && this.delegate.targets(d.from).some((m) => m.to === to)) {
      this.clearSelection();
      this.delegate.onMoveRequest(d.from, to);
    } else if (to !== d.from) {
      // dropped on a square it cannot reach, or off the board: put down, nothing stays selected
      // (a selection left behind made the next click on the piece deselect it, and a two-click move failed)
      this.clearSelection();
      if (to) this.delegate?.onIllegal?.(d.from, to);
    }
  }

  private dragCancel(): void {
    if (!this.drag) return;
    this.drag.ghost?.remove();
    this.pieces.pieceElement(this.drag.from)?.classList.remove('dragging');
    this.drag = null;
  }

  /** Shows a suggested move for a few seconds. */
  showHint(from: Square, to: Square): void {
    this.clearMarks(['hint-from', 'hint-to']);
    this.squareEls.get(from)?.classList.add('hint-from');
    this.squareEls.get(to)?.classList.add('hint-to');
    clearTimeout(this.hintTimer);
    this.hintTimer = setTimeout(() => this.clearMarks(['hint-from', 'hint-to']), 3500);
  }
  private hintTimer: ReturnType<typeof setTimeout> | undefined;

  clearHint(): void {
    clearTimeout(this.hintTimer);
    this.clearMarks(['hint-from', 'hint-to']);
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

  /**
   * Board look from the catalog: a painted board (frame + squares from one image, drawn
   * with border-image so the frame fits any frame thickness, emblem on its own layer)
   * or the plain CSS board.
   */
  setLook(look: { className: string; image?: string; emblem?: string; slice?: [number, number, number, number]; ink?: string }): void {
    const root = this.root;
    root.className = root.className
      .split(' ')
      .filter((c) => !c.startsWith('board-') || c === 'board-frame')
      .join(' ');
    root.classList.add(look.className);
    root.classList.toggle('has-art', !!look.image);
    const abs = (u?: string) => (u ? `url("${new URL(u, document.baseURI).href}")` : 'none');
    root.style.setProperty('--board-art', abs(look.image));
    root.style.setProperty('--board-emblem', abs(look.emblem));
    root.style.setProperty('--board-slice', look.slice ? look.slice.join(' ') : '0');
    if (look.ink) root.style.setProperty('--coord-ink', look.ink);
    else root.style.removeProperty('--coord-ink');
  }

  setShowLegalMoves(v: boolean): void {
    this.showLegal = v;
    if (this.selected) this.select(this.selected);
  }

  getOrientation(): Color {
    return this.orientation;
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
    files.innerHTML = fileOrder.map((f) => `<span>${f}</span>`).join('');
    ranks.innerHTML = rankOrder.map((r) => `<span>${r}</span>`).join('');
    this.labelSquares();
  }

  /** Square names for assistive tech, plus a hover title naming the piece's role and character. */
  private labelSquares(): void {
    for (const [sq, el] of this.squareEls) {
      const piece = this.pieces?.labelAt(sq) ?? null;
      el.setAttribute('aria-label', piece ? `${sq}, ${piece}` : sq);
      if (piece) el.title = this.pieces.titleAt(sq) ?? piece;
      else el.removeAttribute('title');
    }
  }

  /** Clicks always resolve to a square (pieces never take the pointer). */
  private handleClick(e: Event): void {
    if (!this.delegate || this.suppressClick) return;
    const square = (e.target as HTMLElement).closest<HTMLElement>('.square')?.dataset.square as Square | undefined;
    const candidates = square ? [square] : [];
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
      // a piece was picked up and put on a square it cannot reach
      const from = this.selected;
      this.clearSelection();
      if (from && candidates[0]) this.delegate.onIllegal?.(from, candidates[0]);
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

  /** Squares holding pieces the player may move now (for the hover affordance). */
  setMovable(squares: Square[]): void {
    const set = new Set(squares);
    for (const [sq, el] of this.squareEls) el.classList.toggle('movable', set.has(sq));
  }

  /** Last move + check highlights. */
  markState(lastMove: MoveResult | null, checkSquare: Square | null): void {
    this.clearMarks(['last-from', 'last-to', 'in-check']);
    if (lastMove) {
      this.squareEls.get(lastMove.from)?.classList.add('last-from');
      this.squareEls.get(lastMove.to)?.classList.add('last-to');
    }
    this.root.querySelectorAll('.piece.in-check').forEach((p) => p.classList.remove('in-check'));
    if (checkSquare) {
      this.squareEls.get(checkSquare)?.classList.add('in-check');
      // the checked king flinches once
      const king = this.pieces.pieceElement(checkSquare);
      if (king) requestAnimationFrame(() => king.classList.add('in-check'));
    }
  }

  setInteractive(v: boolean): void {
    this.root.classList.toggle('locked', !v);
    if (!v) this.clearSelection();
  }

  private clearMarks(classes: string[]): void {
    for (const el of this.squareEls.values()) el.classList.remove(...classes);
  }
}
