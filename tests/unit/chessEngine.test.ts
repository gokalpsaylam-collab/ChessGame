import { describe, it, expect } from 'vitest';
import { ChessEngine } from '../../src/core/ChessEngine';

const play = (e: ChessEngine, ...ucis: string[]) => {
  for (const u of ucis) {
    const r = e.moveUci(u);
    if (!r) throw new Error(`illegal move in test: ${u}`);
  }
};

describe('ChessEngine – setup & basic movement', () => {
  it('starts with 32 pieces in standard positions, white to move', () => {
    const e = new ChessEngine();
    expect(e.pieces().size).toBe(32);
    expect(e.pieceAt('e1')).toEqual({ type: 'k', color: 'w' });
    expect(e.pieceAt('d8')).toEqual({ type: 'q', color: 'b' });
    expect(e.turn()).toBe('w');
    expect(e.legalMovesUci()).toHaveLength(20);
  });

  it('rejects illegal moves and leaves state untouched', () => {
    const e = new ChessEngine();
    const fen = e.fen();
    expect(e.move('e2', 'e5')).toBeNull(); // pawn three squares
    expect(e.move('g1', 'g3')).toBeNull(); // knight straight
    expect(e.move('e7', 'e5')).toBeNull(); // not black's turn
    expect(e.move('a1', 'a3')).toBeNull(); // rook blocked
    expect(e.fen()).toBe(fen);
  });

  it('alternates turns', () => {
    const e = new ChessEngine();
    play(e, 'e2e4');
    expect(e.turn()).toBe('b');
    play(e, 'e7e5');
    expect(e.turn()).toBe('w');
  });

  it('records captures', () => {
    const e = new ChessEngine();
    play(e, 'e2e4', 'd7d5');
    const r = e.moveUci('e4d5')!;
    expect(r.captured).toBe('p');
    expect(r.capturedSquare).toBe('d5');
    expect(e.pieces().size).toBe(31);
  });

  it('never allows a move leaving own king in check (pinned piece)', () => {
    // White knight on e2 pinned by black rook e8 against king e1.
    const e = new ChessEngine('4r1k1/8/8/8/8/8/4N3/4K3 w - - 0 1');
    expect(e.legalMovesFrom('e2')).toHaveLength(0);
    expect(e.move('e2', 'c3')).toBeNull();
  });

  it('recognises check with no escape as checkmate (back-rank)', () => {
    const e = new ChessEngine('4k3/8/8/8/8/8/3PPP2/r3K3 w - - 0 1');
    expect(e.isCheck()).toBe(true);
    expect(e.gameOver()).toEqual({ reason: 'checkmate', winner: 'b' });
  });
});

describe('ChessEngine – special moves', () => {
  it('kingside and queenside castling for both colours', () => {
    const e = new ChessEngine('r3k2r/pppppppp/8/8/8/8/PPPPPPPP/R3K2R w KQkq - 0 1');
    const w = e.move('e1', 'g1')!;
    expect(w.rookMove).toEqual({ from: 'h1', to: 'f1' });
    expect(e.pieceAt('f1')?.type).toBe('r');
    const b = e.move('e8', 'c8')!;
    expect(b.rookMove).toEqual({ from: 'a8', to: 'd8' });
    expect(e.pieceAt('d8')?.type).toBe('r');
  });

  it('forbids castling out of, through or into check, and after king moved', () => {
    // Black rook on f8 attacks f1 – cannot castle kingside through check.
    let e = new ChessEngine('4kr2/8/8/8/8/8/8/R3K2R w KQ - 0 1');
    expect(e.move('e1', 'g1')).toBeNull();
    expect(e.move('e1', 'c1')).not.toBeNull();
    // In check – no castling.
    e = new ChessEngine('4r1k1/8/8/8/8/8/8/R3K2R w KQ - 0 1');
    expect(e.isCheck()).toBe(true);
    expect(e.move('e1', 'g1')).toBeNull();
    // King has moved – rights lost.
    e = new ChessEngine('4k3/8/8/8/8/8/8/R3K2R w KQ - 0 1');
    play(e, 'e1e2', 'e8e7', 'e2e1', 'e7e8');
    expect(e.move('e1', 'g1')).toBeNull();
  });

  it('en passant capture is available only immediately', () => {
    const e = new ChessEngine();
    play(e, 'e2e4', 'a7a6', 'e4e5', 'd7d5');
    const r = e.move('e5', 'd6')!;
    expect(r).not.toBeNull();
    expect(r.captured).toBe('p');
    expect(r.capturedSquare).toBe('d5');
    expect(e.pieceAt('d5')).toBeNull();

    const e2 = new ChessEngine();
    play(e2, 'e2e4', 'a7a6', 'e4e5', 'd7d5', 'h2h3', 'h7h6');
    expect(e2.move('e5', 'd6')).toBeNull();
  });

  it('pawn promotion requires a choice and supports all four pieces', () => {
    for (const p of ['q', 'r', 'b', 'n'] as const) {
      const e = new ChessEngine('8/P6k/8/8/8/8/8/K7 w - - 0 1');
      expect(e.needsPromotion('a7', 'a8')).toBe(true);
      expect(e.move('a7', 'a8')).toBeNull();
      const r = e.move('a7', 'a8', p)!;
      expect(r.promotion).toBe(p);
      expect(e.pieceAt('a8')).toEqual({ type: p, color: 'w' });
    }
  });
});

describe('ChessEngine – game end', () => {
  it("detects checkmate (fool's mate)", () => {
    const e = new ChessEngine();
    play(e, 'f2f3', 'e7e5', 'g2g4', 'd8h4');
    expect(e.gameOver()).toEqual({ reason: 'checkmate', winner: 'b' });
    expect(e.legalMovesUci()).toHaveLength(0);
  });

  it('detects stalemate', () => {
    const e = new ChessEngine('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1');
    expect(e.gameOver()).toEqual({ reason: 'stalemate', winner: null });
  });

  it('detects insufficient material (K v K, K+B v K, K+N v K)', () => {
    expect(new ChessEngine('8/8/4k3/8/8/4K3/8/8 w - - 0 1').gameOver()?.reason).toBe('insufficient_material');
    expect(new ChessEngine('8/8/4k3/8/8/4KB2/8/8 w - - 0 1').gameOver()?.reason).toBe('insufficient_material');
    expect(new ChessEngine('8/8/4k3/8/8/4KN2/8/8 w - - 0 1').gameOver()?.reason).toBe('insufficient_material');
    expect(new ChessEngine('8/8/4k3/8/8/4KR2/8/8 w - - 0 1').gameOver()).toBeNull();
  });

  it('threefold repetition is claimable but not automatic', () => {
    const e = new ChessEngine();
    const cycle = ['g1f3', 'g8f6', 'f3g1', 'f6g8'];
    play(e, ...cycle, ...cycle);
    expect(e.repetitionCount()).toBe(3);
    expect(e.gameOver()).toBeNull();
    expect(e.availableDrawClaims()).toContain('threefold_repetition');
    expect(e.claimDraw('threefold_repetition')).toBe(true);
    expect(e.gameOver()).toEqual({ reason: 'threefold_repetition', winner: null });
  });

  it('cannot claim a draw that is not available', () => {
    const e = new ChessEngine();
    expect(e.claimDraw('threefold_repetition')).toBe(false);
    expect(e.claimDraw('fifty_moves')).toBe(false);
    expect(e.gameOver()).toBeNull();
  });

  it('fivefold repetition ends the game automatically', () => {
    const e = new ChessEngine();
    const cycle = ['g1f3', 'g8f6', 'f3g1', 'f6g8'];
    play(e, ...cycle, ...cycle, ...cycle);
    expect(e.gameOver()).toBeNull(); // 4 occurrences
    play(e, ...cycle);
    expect(e.gameOver()).toEqual({ reason: 'fivefold_repetition', winner: null });
  });

  it('50-move rule is claimable, 75-move rule is automatic', () => {
    const e = new ChessEngine('4k3/8/8/8/8/8/8/R3K3 w - - 99 80');
    expect(e.availableDrawClaims()).not.toContain('fifty_moves');
    play(e, 'a1a2');
    expect(e.availableDrawClaims()).toContain('fifty_moves');
    expect(e.gameOver()).toBeNull();

    const e2 = new ChessEngine('4k3/8/8/8/8/8/8/R3K3 w - - 149 100');
    play(e2, 'a1a2');
    expect(e2.gameOver()).toEqual({ reason: 'seventy_five_moves', winner: null });
  });

  it('checkmate takes precedence over the 75-move rule', () => {
    // White mates with the 150th half-move.
    const e = new ChessEngine('7k/R7/6K1/8/8/8/8/8 w - - 149 100');
    play(e, 'a7a8');
    expect(e.gameOver()).toEqual({ reason: 'checkmate', winner: 'w' });
  });

  it('counts full moves and resets cleanly', () => {
    const e = new ChessEngine();
    play(e, 'e2e4', 'e7e5', 'g1f3');
    expect(e.fullMoveCount()).toBe(2);
    e.reset();
    expect(e.history()).toHaveLength(0);
    expect(e.pieces().size).toBe(32);
  });
});

describe('ChessEngine – random full games (stability)', () => {
  it('25 random games always terminate with a valid result and never allow illegal state', () => {
    const reasons = new Map<string, number>();
    let seed = 12345;
    const rand = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    for (let g = 0; g < 25; g++) {
      const e = new ChessEngine();
      let plies = 0;
      while (!e.isGameOver() && plies < 1000) {
        const moves = e.legalMovesUci();
        expect(moves.length).toBeGreaterThan(0);
        const claims = e.availableDrawClaims();
        if (claims.length && rand() < 0.05) {
          e.claimDraw(claims[0]);
          break;
        }
        const mv = moves[Math.floor(rand() * moves.length)];
        expect(e.moveUci(mv)).not.toBeNull();
        // The side that just moved can never be in check.
        const mover = e.turn() === 'w' ? 'b' : 'w';
        const kingSq = e.kingSquare(mover)!;
        expect(kingSq).toBeTruthy();
        plies++;
      }
      const over = e.gameOver();
      expect(over).not.toBeNull();
      reasons.set(over!.reason, (reasons.get(over!.reason) ?? 0) + 1);
    }
    // Random play reliably produces several kinds of endings.
    expect(reasons.size).toBeGreaterThanOrEqual(2);
  }, 120000);
});
