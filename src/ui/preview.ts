/**
 * Shared previews – built on the real renderers, never on look-alike copies:
 *   MatchPreview  – a real BoardController + PieceController showing a fixed
 *                   middlegame (no game, no AI, no statistics are started)
 *   profileCard   – the player's identity card (frame, avatar, name, title)
 */
import type { Color } from '../core/ChessEngine';
import { ChessEngine } from '../core/ChessEngine';
import { BoardController } from '../board/BoardController';
import { civilizations } from '../civ/CivilizationManager';
import { BOARDS, BACKGROUNDS, TITLES, findById } from '../profile/catalog';
import { boardLook } from '../profile/boardLook';
import type { PieceStyle } from '../board/pieceArt';
import { levelProgress } from '../profile/progression';
import { cleanUsername, type Profile } from '../profile/ProfileStore';
import { t } from '../i18n/i18n';
import { esc, identity } from './kit';
import { rankInsignia } from './ranks';

/** A busy but legal middlegame: every piece type of both sides on light and dark squares. */
const SHOWCASE_MOVES = ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'g8f6', 'd2d3', 'f8c5', 'c2c3', 'd7d6', 'b1d2', 'a7a6', 'h2h3', 'c8e6'];
let showcase: ReturnType<ChessEngine['pieces']> | null = null;
function showcasePieces() {
  if (!showcase) {
    const e = new ChessEngine();
    for (const m of SHOWCASE_MOVES) e.moveUci(m);
    showcase = e.pieces();
  }
  return showcase;
}

export interface MatchLook {
  /** Piece set of each colour: 'classic' or a civilization's characters. */
  white: PieceStyle;
  black: PieceStyle;
  boardId: string;
  /** Background id; omit for no hall behind the board. */
  backgroundId?: string;
}

export class MatchPreview {
  readonly el: HTMLElement;
  private board = new BoardController();
  private look: MatchLook | null = null;

  constructor(size: 'sm' | 'lg' = 'lg') {
    this.el = document.createElement('div');
    this.el.className = `match-preview match-preview-${size}`;
    this.el.setAttribute('role', 'img');
    this.el.append(this.board.root);
    this.board.setInteractive(false);
  }

  update(look: MatchLook): void {
    const prev = this.look;
    this.look = look;
    this.board.pieces.setCivResolver((c: Color) => (c === 'w' ? look.white : look.black));
    if (!prev || prev.white !== look.white || prev.black !== look.black) this.board.pieces.render(showcasePieces());
    this.board.setLook(boardLook(look.boardId));
    const boardName = look.boardId === 'classic' ? t('look.classic.board') : (findById(BOARDS, look.boardId) ?? BOARDS[0]).name;
    const bg = look.backgroundId ? findById(BACKGROUNDS, look.backgroundId) : undefined;
    this.el.classList.toggle('has-hall', !!bg);
    this.el.style.backgroundImage = bg ? `url("${new URL(bg.preview, document.baseURI).href}")` : '';
    const name = (c: PieceStyle) => (c === 'classic' ? t('look.classic.pieces') : t(civilizations.get(c).nameKey));
    this.el.setAttribute('aria-label', t('preview.matchLabel', { w: name(look.white), b: name(look.black), board: boardName, hall: bg?.name ?? t('look.classic.hall') }));
  }
}

/** Compact identity card used by setup, appearance editor and profile. */
export function profileCard(p: Pick<Profile, 'username' | 'civ' | 'avatarId' | 'frameId' | 'titleId' | 'xp'>, opts: { showRank?: boolean; badge?: string } = {}): string {
  const civ = civilizations.get(p.civ);
  const title = findById(TITLES, p.titleId) ?? TITLES[0];
  const lp = levelProgress(p.xp);
  return `<div class="pcard">
      ${identity(p, 'lg')}
      <div class="pcard-text">
        <div class="pcard-name uname">${esc(cleanUsername(p.username) || t('setup.yourName'))}</div>
        <div class="pcard-civ">${esc(t(civ.nameKey))} · ${esc(t(`${civ.nameKey}.tag`))}</div>
        ${opts.showRank ? `<div class="pcard-rank">${rankInsignia(title.id, 26)}<span>${esc(title.name)}</span><span class="muted">· ${esc(t('menu.level', { n: lp.level }))}</span></div>` : ''}
        ${opts.badge ? `<div class="pcard-badge">${esc(opts.badge)}</div>` : ''}
      </div>
    </div>`;
}
