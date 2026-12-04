/**
 * Match review and redo, and the reasons shown with a hint or a refused move
 * (src/core/explain.ts + src/i18n/explainText.ts), in English and Turkish.
 */
import { describe, expect, it } from 'vitest';
import { ChessEngine, type Square } from '../../src/core/ChessEngine';
import { GameManager } from '../../src/game/GameManager';
import { explainHint, explainIllegal } from '../../src/core/explain';
import { hintText, illegalText } from '../../src/i18n/explainText';
import type { AIController } from '../../src/ai/AIController';

function manualAi() {
  const pending: { fen: string; resolve: (v: { uci: string; scoreCp: number | null } | null) => void }[] = [];
  const ai = {
    init: async () => true,
    newGame: async () => undefined,
    cancel: () => undefined,
    isUsingFallback: () => false,
    getMove: (fen: string) => new Promise((resolve) => pending.push({ fen, resolve })),
    hint: async () => null,
  } as unknown as AIController;
  return { ai, pending };
}
const cfg = { playerCiv: 'turkish', aiCiv: 'roman', playerColor: 'w', difficulty: 'normal' } as const;
const tick = () => new Promise((r) => setTimeout(r, 0));
const after = (...ucis: string[]) => {
  const e = new ChessEngine();
  for (const u of ucis) if (!e.moveUci(u)) throw new Error(u);
  return e;
};
const fenEngine = (fen: string) => new ChessEngine(fen);
const sq = (u: string) => [u.slice(0, 2) as Square, u.slice(2, 4) as Square] as const;

describe('review positions', () => {
  it('shows the position after a move without touching the game', () => {
    const e = after('e2e4', 'g8f6');
    const fen = e.fen();
    const at1 = e.positionAt(1);
    expect(at1.pieceAt('e4')).toEqual({ type: 'p', color: 'w' });
    expect(at1.pieceAt('g8')).toEqual({ type: 'n', color: 'b' });
    expect(at1.pieceAt('f6')).toBeNull();
    expect(e.fen()).toBe(fen);
    expect(e.history()).toHaveLength(2);
    expect(e.positionAt(0).fen()).toBe(e.startFen());
    expect(e.positionAt(2).fen()).toBe(fen);
  });
  it('works from a training start position', () => {
    const e = new ChessEngine('4k3/8/8/8/8/8/4P3/4K3 w - - 0 1');
    e.moveUci('e2e4');
    expect(e.positionAt(0).fen()).toBe('4k3/8/8/8/8/8/4P3/4K3 w - - 0 1');
  });
});

describe('redo', () => {
  async function opened() {
    const { ai, pending } = manualAi();
    const gm = new GameManager(ai);
    await gm.start({ ...cfg });
    gm.playerMove('e2', 'e4');
    pending.shift()!.resolve({ uci: 'g8f6', scoreCp: 0 });
    await tick();
    return { gm, pending };
  }
  it('undo then redo brings back e4 and Nf6 from the record, without asking the AI', async () => {
    const { gm, pending } = await opened();
    const fen = gm.engine.fen();
    expect(gm.canRedo()).toBe(false);
    gm.takeBack();
    expect(gm.engine.history()).toHaveLength(0);
    expect(gm.canRedo()).toBe(true);
    const asked = pending.length;
    expect(gm.redo()).toBe(true);
    expect(gm.engine.history().map((m) => m.san)).toEqual(['e4', 'Nf6']);
    expect(gm.engine.fen()).toBe(fen);
    expect(gm.isPlayerTurn()).toBe(true);
    expect(pending.length).toBe(asked); // no new search
    expect(gm.canRedo()).toBe(false);
  });
  it('a different move turns redo off', async () => {
    const { gm } = await opened();
    gm.takeBack();
    gm.playerMove('d2', 'd4');
    expect(gm.canRedo()).toBe(false);
    expect(gm.redoMoves).toHaveLength(0);
  });
  it('the same move keeps the recorded reply available', async () => {
    const { gm } = await opened();
    gm.takeBack();
    gm.playerMove('e2', 'e4');
    expect(gm.redoMoves).toEqual(['g8f6']);
  });
  it('two undos and two redos restore the position', async () => {
    const { gm, pending } = await opened();
    gm.playerMove('d2', 'd4');
    pending.shift()!.resolve({ uci: 'e7e6', scoreCp: 0 });
    await tick();
    const fen = gm.engine.fen();
    gm.takeBack();
    gm.takeBack();
    expect(gm.redoMoves).toEqual(['e2e4', 'g8f6', 'd2d4', 'e7e6']);
    gm.redo();
    gm.redo();
    expect(gm.engine.fen()).toBe(fen);
  });
  it('undo before the AI replied: redo plays the player move and the AI thinks again', async () => {
    const { ai, pending } = manualAi();
    const gm = new GameManager(ai);
    await gm.start({ ...cfg });
    gm.playerMove('e2', 'e4');
    gm.takeBack();
    expect(gm.redoMoves).toEqual(['e2e4']);
    const asked = pending.length;
    gm.redo();
    expect(gm.isAiThinking).toBe(true);
    expect(pending.length).toBe(asked + 1);
  });
});

describe('hint reasons', () => {
  const cases: [string, ChessEngine, string, string | null, string | null][] = [
    ['attack after 1. e4 Nf6', after('e2e4', 'g8f6'), 'e4e5', 'The pawn advances to e5 and attacks the knight on f6.', "Piyon e5'e ilerleyince f6'daki ata saldırır."],
    ['check after 1. e4 f6', after('e2e4', 'f7f6'), 'd1h5', 'The queen moves to h5 and gives check.', "Vezir h5'e gidince şah çeker."],
    ['capture after 1. e4 d5', after('e2e4', 'd7d5'), 'e4d5', 'The pawn takes the pawn on d5.', "Piyon d5'teki piyonu alır."],
    ['capture with check', after('e2e4', 'e7e5', 'f1c4', 'd7d6'), 'c4f7', 'The bishop takes the pawn on f7 and gives check.', "Fil f7'deki piyonu alır ve şah çeker."],
    ['knight fork', fenEngine('4k3/8/8/1r3b2/8/8/4N3/4K3 w - - 0 1'), 'e2d4', 'The knight moves to d4 and attacks the rook on b5 and the bishop on f5.', "At d4'e gidince b5'teki kaleye ve f5'teki file saldırır."],
    ['en passant', fenEngine('4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1'), 'e5d6', 'The pawn takes the pawn on d5.', "Piyon d5'teki piyonu alır."],
    ['promotion with check', fenEngine('7k/P7/8/8/8/8/8/K7 w - - 0 1'), 'a7a8', 'The pawn promotes to a queen on a8 and gives check.', "Piyon a8'de vezire terfi eder ve şah çeker."],
    ['an old attack is not new', fenEngine('4k3/8/8/r7/8/8/8/R3K3 w - - 0 1'), 'a1a2', null, null],
    ['no reason: the first move', new ChessEngine(), 'e2e4', null, null],
  ];
  for (const [name, e, uci, en, tr] of cases)
    it(name, () => {
      const fen = e.fen();
      const why = explainHint(e, ...sq(uci));
      expect(why ? hintText(why, 'en') : null).toBe(en);
      expect(why ? hintText(why, 'tr') : null).toBe(tr);
      expect(e.fen()).toBe(fen); // a hint never moves the game
    });
});

describe('refused-move reasons', () => {
  const cases: [string, string, string, string, string, string][] = [
    ['pinned bishop', '4k3/8/8/q7/8/8/3B4/4K3 w - - 0 1', 'd2e3', 'If you move this bishop, your king is left exposed.', 'Bu fili oynatırsan şahın açıkta kalır.', 'd2c3'],
    ['check not answered', '4r1k1/8/8/8/8/8/P7/4K3 w - - 0 1', 'a2a3', 'Your king is in check: this move does not stop the attack.', 'Şahın tehdit altında: bu hamle tehdidi kaldırmıyor.', 'e1d1'],
    ['king into check', '5rk1/8/8/8/8/8/8/4K3 w - - 0 1', 'e1f1', 'Your king cannot go to f1: it would be in check.', "Şahın f1'e gidemez: orada tehdit altında kalır.", 'e1d1'],
    ['castle with pieces between', 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', 'e1g1', 'You cannot castle kingside: there are pieces between your king and the rook.', 'Kısa rok yapamazsın: şahınla kale arasında taş var.', 'e2e4'],
    ['castle after the rook moved', '4k3/8/8/8/8/8/8/R3K2R w K - 0 1', 'e1c1', 'You cannot castle queenside: your king or that rook has already moved.', 'Uzun rok yapamazsın: şahın ya da o kale daha önce oynadı.', 'e1g1'],
    ['castle out of check', '4r1k1/8/8/8/8/8/8/R3K2R w KQ - 0 1', 'e1g1', 'You cannot castle while your king is in check.', 'Şahın tehdit altındayken rok yapamazsın.', 'e1d2'],
    ['castle through an attacked square', '5rk1/8/8/8/8/8/8/R3K2R w KQ - 0 1', 'e1g1', 'You cannot castle kingside: your king would pass through f1, which is attacked.', "Kısa rok yapamazsın: şahın tehdit altındaki f1'den geçer.", 'e1c1'],
    ['castle into check', '6rk/8/8/8/8/8/8/R3K2R w KQ - 0 1', 'e1g1', 'You cannot castle kingside: your king would be in check on g1.', "Kısa rok yapamazsın: şahın g1'de tehdit altında kalır.", 'e1c1'],
    ['king dropped on its rook', '4k3/8/8/8/8/8/8/R3K2R w KQ - 0 1', 'e1h1', 'To castle, move your king two squares, to g1.', "Rok için şahını iki kare, g1'e götür.", 'e1g1'],
    ['a move the piece cannot make', 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', 'b1b3', 'The knight cannot move to b3.', "At b3'e gidemez.", 'b1c3'],
  ];
  for (const [name, fen, bad, en, tr, good] of cases)
    it(name, () => {
      const e = new ChessEngine(fen);
      const why = explainIllegal(e, ...sq(bad));
      expect(why && illegalText(why, 'en')).toBe(en);
      expect(why && illegalText(why, 'tr')).toBe(tr);
      expect(e.move(...sq(bad))).toBeNull(); // refused: the board is unchanged
      expect(e.fen()).toBe(new ChessEngine(fen).fen());
      expect(e.move(...sq(good))).not.toBeNull(); // a legal move still plays
    });
  it('a legal move has no refusal reason', () => {
    expect(explainIllegal(new ChessEngine(), 'e2', 'e4')).toBeNull();
  });
});
