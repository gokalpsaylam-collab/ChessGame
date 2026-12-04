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

// hint reasons: check, capture, new attack, or nothing (read from the real position, on a copy)
{
    ChessBoard After(params string[] uci) { var x = new ChessBoard(); foreach (var u in uci) x.TryPlayUci(u); return x; }
    HintExplainer.Explanation Why(ChessBoard x, string u) => HintExplainer.Explain(x, Sq.Parse(u.Substring(0, 2)), Sq.Parse(u.Substring(2, 2)));
    var cases2 = new (string name, ChessBoard pos, string move, HintExplainer.Kind kind, string text)[]
    {
        ("attack: 1. e4 Nf6, e4-e5", After("e2e4", "g8f6"), "e4e5", HintExplainer.Kind.Attack, "The pawn advances to e5 and attacks the knight on f6."),
        ("check: 1. e4 f6, Qh5+", After("e2e4", "f7f6"), "d1h5", HintExplainer.Kind.Check, "The queen moves to h5 and gives check."),
        ("capture: 1. e4 d5, exd5", After("e2e4", "d7d5"), "e4d5", HintExplainer.Kind.Capture, "The pawn takes the pawn on d5."),
        ("no reason: start, e2-e4", new ChessBoard(), "e2e4", HintExplainer.Kind.None, null),
        ("capture with check: Bxf7+", After("e2e4", "e7e5", "f1c4", "d7d6"), "c4f7", HintExplainer.Kind.Check, "The bishop takes the pawn on f7 with check."),
        ("check beats attack: Nc7+ (also hits a8)", new ChessBoard("r3k3/8/8/1N6/8/8/8/4K3 w - - 0 1"), "b5c7", HintExplainer.Kind.Check, "The knight moves to c7 and gives check."),
        ("knight move that attacks nothing", new ChessBoard("4k3/8/2r1b3/8/8/8/8/3NK3 w - - 0 1"), "d1e3", HintExplainer.Kind.None, null),
        ("knight fork rook + bishop", new ChessBoard("4k3/8/8/1r3b2/8/8/4N3/4K3 w - - 0 1"), "e2d4", HintExplainer.Kind.Attack, "The knight moves to d4 and attacks the rook on b5 and the bishop on f5."),
        ("en passant capture", new ChessBoard("4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1"), "e5d6", HintExplainer.Kind.Capture, "The pawn takes the pawn on d5."),
        ("an attack that existed before is not new", new ChessBoard("4k3/8/8/3r4/8/8/8/R3K3 w - - 0 1"), "a1a5", HintExplainer.Kind.Attack, "The rook moves to a5 and attacks the rook on d5."),
        ("same target before and after: no reason", new ChessBoard("4k3/8/8/r7/8/8/8/R3K3 w - - 0 1"), "a1a2", HintExplainer.Kind.None, null),
    };
    foreach (var c in cases2)
    {
        string fen = c.pos.Fen(); int n = c.pos.History.Count;
        var w = Why(c.pos, c.move);
        Check("hint " + c.name, c.pos.LegalMoves().Exists(m => m.Uci == c.move) && w.Kind == c.kind && w.Text == c.text && c.pos.Fen() == fen && c.pos.History.Count == n, $"{w.Kind}: {w.Text}");
    }
    // what the match's hint search (6 plies, 700 ms) suggests in each test position, and the sentence shown
    var hintAi = new ChessAI();
    foreach (var (label, pos) in new[] { ("1. e4 Nf6", After("e2e4", "g8f6")), ("1. e4 f6", After("e2e4", "f7f6")), ("1. e4 d5", After("e2e4", "d7d5")), ("start", new ChessBoard()), ("1. e4 e5 2. Bc4 d6", After("e2e4", "e7e5", "f1c4", "d7d6")) })
    {
        string fen = pos.Fen();
        var r = hintAi.Think(pos, 6, 700);
        var w = HintExplainer.Explain(pos, r.Move.From, r.Move.To, r.Move.Promotion);
        Console.WriteLine($"      hint search after {label}: {Sq.Name(r.Move.From)}–{Sq.Name(r.Move.To)}  →  {w.Text ?? "(move only)"}");
        if (pos.Fen() != fen) Check("hint search leaves the position unchanged", false);
    }
}

// the Play Mode scenarios, on the match record (same calls the match screen makes)
{
    // 1. e4 Nf6: the hint e4-e5 explains the attack on f6 and leaves the match as it was
    var tl = new MoveTimeline(Side.White);
    tl.Play(Sq.Parse("e2"), Sq.Parse("e4")); tl.Play(Sq.Parse("g8"), Sq.Parse("f6"));
    string fen = tl.Board.Fen();
    var r = new ChessAI().Think(tl.Board.Clone(), 6, 700);
    var w = HintExplainer.Explain(tl.Board, r.Move.From, r.Move.To, r.Move.Promotion);
    Check("scenario 1: hint after 1. e4 Nf6 is e4-e5 with the reason", r.Move.Uci == "e4e5" && w.Text == "The pawn advances to e5 and attacks the knight on f6.", $"{r.Move.Uci}: {w.Text}");
    Check("scenario 1: asking for a hint does not move the match", tl.Board.Fen() == fen && tl.History.Count == 2);
    // 2. review e4: pawn on e4, knight on g8, no move; back: knight on f6, white to move
    var rev = tl.Review(1);
    Check("scenario 2: reviewing e4 shows the pawn on e4 and the knight on g8", rev[Sq.Parse("e4")] == Piece.Make(Side.White, PieceType.Pawn) && rev[Sq.Parse("g8")] == Piece.Make(Side.Black, PieceType.Knight) && rev[Sq.Parse("f6")] == 0);
    Check("scenario 2: no move while reviewing", tl.Play(Sq.Parse("d2"), Sq.Parse("d4")) == null && tl.History.Count == 2);
    tl.ReturnToLive();
    Check("scenario 2: back to the match, the knight is on f6 and white is to move", tl.Board[Sq.Parse("f6")] == Piece.Make(Side.Black, PieceType.Knight) && tl.Board.Turn == Side.White && tl.Board.Fen() == fen);
    // 3. undo to the start, redo e4 Nf6 from the record (no AI search), undo, d4: redo is off
    tl.TakeBack();
    Check("scenario 3: undo returns to the start", tl.Board.Fen() == ChessBoard.StartFen && tl.History.Count == 0);
    var back = tl.Redo();
    Check("scenario 3: redo brings back e4 and Nf6 from the record", back.Count == 2 && back[0].San == "e4" && back[1].San == "Nf6" && tl.Board.Fen() == fen && tl.Board.Turn == Side.White);
    tl.TakeBack();
    tl.Play(Sq.Parse("d2"), Sq.Parse("d4"));
    Check("scenario 3: after d4 the old line cannot be redone", !tl.CanRedo && tl.RedoMoves.Count == 0);
    // 4. one e4 in the record for one move request (drag and two clicks both end in one request)
    var t4 = new MoveTimeline(Side.White);
    var e4 = t4.Play(Sq.Parse("e2"), Sq.Parse("e4"));
    Check("scenario 4: one move request records one e4", e4?.San == "e4" && t4.History.Count == 1);
    Check("scenario 4: a repeated request for the same move is refused", t4.Play(Sq.Parse("e2"), Sq.Parse("e4")) == null && t4.History.Count == 1);
}

// refused moves: a short reason, the board untouched, then a legal move still plays
{
    var cases3 = new (string name, string fen, string bad, IllegalMoveExplainer.Kind kind, string text, string good)[]
    {
        ("pinned bishop", "4k3/8/8/q7/8/8/3B4/4K3 w - - 0 1", "d2e3", IllegalMoveExplainer.Kind.Pinned, "If you move this bishop, your king is left exposed.", "d2c3"),
        ("check not answered", "4r1k1/8/8/8/8/8/P7/4K3 w - - 0 1", "a2a3", IllegalMoveExplainer.Kind.InCheck, "Your king is in check: this move does not stop the attack.", "e1d1"),
        ("king into check", "5rk1/8/8/8/8/8/8/4K3 w - - 0 1", "e1f1", IllegalMoveExplainer.Kind.KingIntoCheck, "Your king cannot go to f1: it would be in check.", "e1d1"),
        ("castle with pieces between", ChessBoard.StartFen, "e1g1", IllegalMoveExplainer.Kind.Castling, "You cannot castle kingside: there are pieces between your king and the rook.", "e2e4"),
        ("castle after the rook moved", "4k3/8/8/8/8/8/8/R3K2R w K - 0 1", "e1c1", IllegalMoveExplainer.Kind.Castling, "You cannot castle queenside: your king or that rook has already moved.", "e1g1"),
        ("castle out of check", "4r1k1/8/8/8/8/8/8/R3K2R w KQ - 0 1", "e1g1", IllegalMoveExplainer.Kind.Castling, "You cannot castle while your king is in check.", "e1d2"),
        ("castle through an attacked square", "5rk1/8/8/8/8/8/8/R3K2R w KQ - 0 1", "e1g1", IllegalMoveExplainer.Kind.Castling, "You cannot castle kingside: your king would pass through f1, which is attacked.", "e1c1"),
        ("castle into check", "6rk/8/8/8/8/8/8/R3K2R w KQ - 0 1", "e1g1", IllegalMoveExplainer.Kind.Castling, "You cannot castle kingside: your king would be in check on g1.", "e1c1"),
        ("king dropped on its rook", "4k3/8/8/8/8/8/8/R3K2R w KQ - 0 1", "e1h1", IllegalMoveExplainer.Kind.Castling, "To castle, move your king two squares, to g1.", "e1g1"),
        ("a move the piece cannot make", ChessBoard.StartFen, "b1b3", IllegalMoveExplainer.Kind.Unreachable, "The knight cannot move to b3.", "b1c3"),
    };
    foreach (var c in cases3)
    {
        var tl = new MoveTimeline(Side.White, c.fen);
        string before = tl.Board.Fen();
        var why = IllegalMoveExplainer.Explain(tl.Board, Sq.Parse(c.bad.Substring(0, 2)), Sq.Parse(c.bad.Substring(2, 2)));
        var refused = tl.Play(Sq.Parse(c.bad.Substring(0, 2)), Sq.Parse(c.bad.Substring(2, 2)));
        bool untouched = refused == null && tl.Board.Fen() == before && tl.History.Count == 0;
        var ok = tl.Play(Sq.Parse(c.good.Substring(0, 2)), Sq.Parse(c.good.Substring(2, 2)));
        Check("refused " + c.name, why.Kind == c.kind && why.Text == c.text && untouched && ok != null, $"{why.Kind}: {why.Text} / then {ok?.San}");
    }
    Check("a legal move has no refusal reason", IllegalMoveExplainer.Explain(new ChessBoard(), Sq.Parse("e2"), Sq.Parse("e4")).Kind == IllegalMoveExplainer.Kind.None);
}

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
