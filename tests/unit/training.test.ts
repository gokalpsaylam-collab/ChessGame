/**
 * Training mode: start positions from FEN / PGN, and engine replies that arrive after the
 * position changed (new game, undo, leaving the mode) are ignored.
 */
import { describe, expect, it } from 'vitest';
import { GameManager } from '../../src/game/GameManager';
import { parsePosition } from '../../src/core/positionInput';
import type { AIController } from '../../src/ai/AIController';

/** An AI whose answers the test releases by hand, in any order. */
function manualAi() {
  const pending: { fen: string; resolve: (v: { uci: string; scoreCp: number | null } | null) => void }[] = [];
  const hints: { resolve: (v: string | null) => void }[] = [];
  const ai = {
    init: async () => true,
    newGame: async () => undefined,
    cancel: () => undefined,
    isUsingFallback: () => false,
    getMove: (fen: string) => new Promise((resolve) => pending.push({ fen, resolve })),
    hint: () => new Promise<string | null>((resolve) => hints.push({ resolve })),
  } as unknown as AIController;
  return { ai, pending, hints };
}
const cfg = { playerCiv: 'turkish', aiCiv: 'roman', playerColor: 'w', difficulty: 'normal' } as const;
const tick = () => new Promise((r) => setTimeout(r, 0));

describe('training start positions', () => {
  it('reads a FEN', () => {
    const p = parsePosition('8/8/8/8/8/5k2/4p3/4K3 b - - 0 1');
    expect(p).toEqual({ ok: true, fen: '8/8/8/8/8/5k2/4p3/4K3 b - - 0 1', moves: [] });
  });
  it('reads a PGN and keeps its moves (so the history and undo work)', () => {
    const p = parsePosition('[Event "x"]\n\n1. e4 e5 2. Nf3 Nc6 *');
    expect(p.ok && p.moves).toEqual(['e2e4', 'e7e5', 'g1f3', 'b8c6']);
  });
  it('rejects broken input and finished games', () => {
    expect(parsePosition('rnbqkbnr/pppppppp/8/8 w KQkq - 0 1')).toEqual({ ok: false, error: 'invalid_fen' });
    expect(parsePosition('1. e4 Ke7?? 2. Qh5 Qxh9').ok).toBe(false);
    expect(parsePosition('1. f3 e5 2. g4 Qh4#')).toEqual({ ok: false, error: 'game_over' });
  });
  it('starts the game from the loaded position; the side to move may be the computer', async () => {
    const { ai, pending } = manualAi();
    const gm = new GameManager(ai);
    const p = parsePosition('1. e4 e5 2. Nf3 *');
    if (!p.ok) throw new Error('parse');
    await gm.start({ ...cfg, startFen: p.fen, startMoves: p.moves });
    expect(gm.engine.history().map((m) => m.san)).toEqual(['e4', 'e5', 'Nf3']);
    expect(gm.isAiThinking).toBe(true); // black (the computer) to move
    expect(pending).toHaveLength(1);
  });
});

describe('stale engine replies are ignored', () => {
  it('after a new game', async () => {
    const { ai, pending } = manualAi();
    const gm = new GameManager(ai);
    await gm.start({ ...cfg, playerColor: 'b' }); // computer (white) thinks
    expect(pending).toHaveLength(1);
    await gm.start({ ...cfg, playerColor: 'b' }); // new game before the reply
    pending[0].resolve({ uci: 'e2e4', scoreCp: 0 }); // the old reply arrives
    await tick();
    expect(gm.engine.history()).toHaveLength(0);
    pending[1].resolve({ uci: 'd2d4', scoreCp: 0 });
    await tick();
    expect(gm.engine.history().map((m) => m.san)).toEqual(['d4']);
  });

  it('after an undo', async () => {
    const { ai, pending } = manualAi();
    const gm = new GameManager(ai);
    await gm.start(cfg);
    gm.playerMove('e2', 'e4');
    expect(pending).toHaveLength(1);
    gm.takeBack(); // undo while the computer is thinking
    pending[0].resolve({ uci: 'e7e5', scoreCp: 0 });
    await tick();
    expect(gm.engine.history()).toHaveLength(0);
    expect(gm.isPlayerTurn()).toBe(true);
  });

  it('after leaving the mode, and for hints of an older position', async () => {
    const { ai, pending, hints } = manualAi();
    const gm = new GameManager(ai);
    await gm.start(cfg);
    const hint = gm.hint();
    gm.playerMove('e2', 'e4'); // position changes before the hint answer
    hints[0].resolve('d2d4');
    expect(await hint).toBeNull();
    gm.abandon(); // back to the menu
    pending[0].resolve({ uci: 'e7e5', scoreCp: 0 });
    await tick();
    expect(gm.engine.history()).toHaveLength(1);
  });
});
