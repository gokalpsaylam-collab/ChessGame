using System;
using System.Diagnostics;
using ChessCiv.Core;

int fails = 0;
void Check(string name, bool ok, string detail = "") { Console.WriteLine($"{(ok ? "PASS" : "FAIL")}  {name}{(detail != "" ? "  – " + detail : "")}"); if (!ok) fails++; }

long Perft(ChessBoard b, int d)
{
    if (d == 0) return 1;
    long n = 0;
    foreach (var m in b.LegalMoves()) { b.MakeMove(m); n += Perft(b, d - 1); b.UnmakeMove(); }
    return n;
}

// standard perft positions
var cases = new (string fen, int depth, long nodes)[] {
    (ChessBoard.StartFen, 4, 197281),
    ("r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1", 3, 97862),
    ("8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1", 4, 43238),
    ("r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1", 3, 9467),
    ("rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8", 3, 62379),
};
foreach (var c in cases)
{
    var sw = Stopwatch.StartNew();
    long n = Perft(new ChessBoard(c.fen), c.depth);
    Check($"perft {c.depth} {c.fen.Split(' ')[0].Substring(0, 12)}…", n == c.nodes, $"{n} vs {c.nodes}, {sw.ElapsedMilliseconds} ms");
}

// FEN round trip, SAN, special moves
var b = new ChessBoard();
Check("FEN round trip", b.Fen() == ChessBoard.StartFen, b.Fen());
var pm = b.TryPlayUci("e2e4"); Check("SAN e4", pm?.San == "e4");
b.TryPlayUci("e7e5"); b.TryPlayUci("g1f3"); b.TryPlayUci("b8c6"); b.TryPlayUci("f1c4"); b.TryPlayUci("g8f6");
pm = b.TryPlayUci("e1g1"); Check("castling O-O moves the rook", pm?.San == "O-O" && pm.RookFrom == Sq.Parse("h1") && pm.RookTo == Sq.Parse("f1") && Piece.Type(b[Sq.Parse("f1")]) == PieceType.Rook, pm?.San);
b.TakeBack(); Check("take back restores the position", Piece.Type(b[Sq.Parse("e1")]) == PieceType.King && Piece.Type(b[Sq.Parse("h1")]) == PieceType.Rook && b.Turn == Side.White);

b = new ChessBoard("rnbqkbnr/ppp1p1pp/8/3pPp2/8/8/PPPP1PPP/RNBQKBNR w KQkq f6 0 3");
pm = b.TryPlayUci("e5f6"); Check("en passant removes the passed pawn", pm != null && pm.CapturedSquare == Sq.Parse("f5") && b[Sq.Parse("f5")] == 0 && pm.San == "exf6", pm?.San);

b = new ChessBoard("7k/P7/8/8/8/8/8/K7 w - - 0 1");
Check("promotion needs a choice", b.NeedsPromotion(Sq.Parse("a7"), Sq.Parse("a8")));
pm = b.TryPlay(Sq.Parse("a7"), Sq.Parse("a8"), PieceType.Knight); Check("promotion to knight", pm?.San == "a8=N" && Piece.Type(b[Sq.Parse("a8")]) == PieceType.Knight, pm?.San);

b = new ChessBoard("6k1/5ppp/8/8/8/8/8/K3R3 w - - 0 1");
pm = b.TryPlayUci("e1e8"); Check("back-rank mate", pm?.San == "Re8#" && b.AutomaticEnd() == GameOverReason.Checkmate, pm?.San);
Check("stalemate", new ChessBoard("7k/5Q2/6K1/8/8/8/8/8 b - - 0 1").AutomaticEnd() == GameOverReason.Stalemate);
Check("insufficient material K+B v K", new ChessBoard("8/8/4k3/8/8/2B5/4K3/8 w - - 0 1").AutomaticEnd() == GameOverReason.InsufficientMaterial);

// SAN disambiguation
b = new ChessBoard("4k3/8/8/8/8/8/4K3/R6R w - - 0 1");
Check("SAN disambiguation Rad1/Rhd1", b.San(b.LegalMovesFrom(Sq.Parse("a1")).Find(m => m.To == Sq.Parse("d1"))) == "Rad1");

// threefold
b = new ChessBoard();
foreach (var u in new[] { "g1f3", "g8f6", "f3g1", "f6g8", "g1f3", "g8f6", "f3g1", "f6g8" }) b.TryPlayUci(u);
Check("threefold repetition claimable", b.CanClaimThreefold, $"count {b.RepetitionCount}");

// match record: history review, undo / redo (the match screen's MoveTimeline)
{
    var tl = new MoveTimeline(Side.White);
    PlayedMove P(string u) => tl.Play(Sq.Parse(u.Substring(0, 2)), Sq.Parse(u.Substring(2, 2)));
    string Sans() => string.Join(" ", System.Linq.Enumerable.Select(tl.History, h => h.San));
    foreach (var u in new[] { "e2e4", "e7e5", "g1f3", "b8c6", "f1c4", "g8f6" }) P(u);
    string liveFen = tl.Board.Fen(), liveSans = Sans();

    // review: a separate board at an earlier move; the player cannot move; the record does not change
    var at3 = tl.Review(3);
    Check("review shows the position after move 3 (2. Nf3)", at3.Fen() == "rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2", at3.Fen());
    Check("review start position", tl.Review(0).Fen() == ChessBoard.StartFen);
    tl.Review(4);
    Check("no player move while reviewing", P("d2d3") == null && tl.History.Count == 6);
    Check("no undo / redo while reviewing", !tl.CanTakeBack && !tl.CanRedo);
    Check("reviewing leaves the record unchanged", tl.Board.Fen() == liveFen && Sans() == liveSans, Sans());
    tl.ReturnToLive();
    Check("return to match: live board and move list", !tl.Reviewing && tl.Board.Fen() == liveFen && Sans() == liveSans && tl.PositionAt(tl.History.Count).Fen() == liveFen);
    Check("reviewing the last move is the live position", tl.Review(6) == tl.Board && !tl.Reviewing);
    // the AI's reply arriving during a review is recorded; the reviewed board stays as it was
    var tlb = new MoveTimeline(Side.Black);
    tlb.Play(Sq.Parse("e2"), Sq.Parse("e4"));
    tlb.Play(Sq.Parse("e7"), Sq.Parse("e5"));
    var seen = tlb.Review(1).Fen();
    var ai2 = tlb.Play(Sq.Parse("g1"), Sq.Parse("f3"));
    Check("AI move during a review goes to the record only", ai2 != null && tlb.History.Count == 3 && tlb.PositionAt(1).Fen() == seen && tlb.Reviewing);

    // undo -> redo restores the same position and the same moves, with the AI's recorded reply
    P("e1g1"); P("f8c5");   // player castles, AI replies Bc5
    string before = tl.Board.Fen(), beforeSans = Sans();
    var removed = tl.TakeBack();
    Check("undo takes back the AI reply and the player's move", removed.Count == 2 && tl.History.Count == 6 && tl.Board.Turn == Side.White);
    Check("redo is offered after undo", tl.CanRedo && tl.RedoMoves.Count == 2);
    var redone = tl.Redo();
    Check("redo brings back the same moves in order", redone.Count == 2 && redone[0].San == "O-O" && redone[1].San == "Bc5", string.Join(",", redone.ConvertAll(x => x.San)));
    Check("undo -> redo gives the same position", tl.Board.Fen() == before && Sans() == beforeSans, tl.Board.Fen());
    Check("nothing left to redo", !tl.CanRedo);
    // two undos, two redos
    tl.TakeBack(); tl.TakeBack();
    Check("two undos keep four moves to redo", tl.RedoMoves.Count == 4 && tl.History.Count == 4);
    tl.Redo(); tl.Redo();
    Check("two redos restore the position", tl.Board.Fen() == before && Sans() == beforeSans);
    // a different move drops the undone moves
    tl.TakeBack();
    P("d2d3");
    Check("a different move disables redo", !tl.CanRedo && tl.RedoMoves.Count == 0);
    // the same move as recorded keeps the AI's recorded reply available
    tl.TakeBack();   // d3 (no reply yet)
    tl.Redo();
    Check("redo of a lone player move leaves the AI to move", tl.History[tl.History.Count - 1].San == "d3" && tl.Board.Turn == Side.Black && !tl.CanRedo);
    // undo while the AI is still thinking: only the player's move comes back
    var tl2 = new MoveTimeline(Side.White);
    tl2.Play(Sq.Parse("d2"), Sq.Parse("d4"));
    tl2.TakeBack();
    Check("undo before the AI replies: one move to redo", tl2.RedoMoves.Count == 1 && tl2.Redo().Count == 1 && tl2.Board.Turn == Side.Black);
}

// AI
var ai = new ChessAI(7);
var mate1 = new ChessBoard("6k1/5ppp/8/8/8/8/8/K3R3 w - - 0 1");
foreach (var lvl in new[] { Difficulty.Normal, Difficulty.Hard })
{
    var r = ai.Choose(mate1, lvl); Check($"AI {lvl} finds mate in one", r.Move.Uci == "e1e8", r.Move.Uci);
}
var hang = new ChessBoard("rnb1kbnr/pppp1ppp/8/4p3/3q4/4P3/PPPP1PPP/RNBQKBNR w KQkq - 0 1");
{
    var r = ai.Choose(hang, Difficulty.Hard);
    Check("AI Hard takes the hanging queen", r.Move.Uci == "e3d4", r.Move.Uci);
}
// every difficulty only plays legal moves over a random game
var rnd = new Random(3); var g = new ChessBoard(); int plies = 0;
var sw2 = Stopwatch.StartNew();
while (plies < 60 && g.AutomaticEnd() == GameOverReason.None)
{
    var lvl = (Difficulty)(plies % 3);
    var r = ai.Choose(g, lvl);
    if (!r.Found || g.TryPlay(r.Move.From, r.Move.To, r.Move.Promotion) == null) { Check("AI legal move", false, r.Move.Uci); break; }
    plies++;
}
Check("AI plays a 60-ply game with legal moves", plies >= 60 || g.AutomaticEnd() != GameOverReason.None, $"{plies} plies in {sw2.ElapsedMilliseconds} ms");

// sound synthesis: every event renders, variants differ, no NaN
foreach (SoundPack pack in Enum.GetValues(typeof(SoundPack)))
foreach (SoundName n in Enum.GetValues(typeof(SoundName)))
{
    var v = SoundSynth.Render(pack, n, 44100);
    bool ok = v.Count == (SoundSynth.IsMusical(n) ? 1 : 4);
    foreach (var buf in v) foreach (var x in buf) if (float.IsNaN(x) || Math.Abs(x) > 1.0001f) ok = false;
    if (!ok) Check($"sound {pack}/{n}", false);
}
Check("sounds render for 3 packs x 12 events", true);

// progression and catalog rules (same as the web game)
Check("XP: hard checkmate win = 188", Progression.MatchXp("victory", Difficulty.Hard, true) == 188, Progression.MatchXp("victory", Difficulty.Hard, true).ToString());
Check("levels at 100/300/600 XP", Progression.LevelFromXp(99) == 1 && Progression.LevelFromXp(100) == 2 && Progression.LevelFromXp(300) == 3 && Progression.LevelFromXp(600) == 4);
var prof = new Profile { civ = (int)Civ.Roman, boardId = "turkish-walnut", hallId = "steppe-dawn" };
prof.Normalize();
Check("profile keeps only its own civilization's board and hall", prof.boardId == "roman-silver" && prof.hallId == "forum-night", prof.boardId + " " + prof.hallId);
var old = new Profile { civ = (int)Civ.Roman, xp = 700, titleId = "squire" };
old.Normalize();
Check("old save: XP and title move to the current civilization", old.ranks[(int)Civ.Roman].xp == 700 && old.titleId == "novice" && old.ranks[(int)Civ.Japanese].xp == 0);
old.Record(Civ.Roman, "victory", "Checkmate", Civ.Japanese, Difficulty.Hard, 30);
int romeXp = old.xp;
old.civ = (int)Civ.Japanese; old.Normalize();
Check("each civilization ranks up on its own", romeXp == 888 && old.xp == 0 && old.Level == 1 && old.titleId == "recruit" && old.ranks[(int)Civ.Roman].titleId == "novice", $"{romeXp} {old.xp} {old.titleId}");
old.civ = (int)Civ.Roman; old.Normalize();
Check("switching back restores that civilization's rank", old.xp == 888 && old.titleId == "novice");

Console.WriteLine(fails == 0 ? "\nall passed" : $"\n{fails} failed");
return fails == 0 ? 0 : 1;
