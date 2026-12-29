using System.Collections.Generic;
using System.Linq;
using System;
using System.IO;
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

// Server availability must never change which sign-in methods players can see.
foreach (bool apple in new[] { false, true })
foreach (bool google in new[] { false, true })
{
    var service = new SignInAvailability(new ApiResult { Ok = true, Body = new Dictionary<string, object> { ["apple"] = apple, ["google"] = google } });
    Check($"sign-in availability: Apple {apple}, Google {google}",
        SignInAvailability.Methods.SequenceEqual(new[] { "apple", "google" }) && service.Error == null
        && service.CanUse("apple") == apple && service.CanUse("google") == google && !service.CanUse("unknown"));
}
var offlineSignIn = new SignInAvailability(ApiResult.Fail("network"));
Check("sign-in: connection failure is distinct from providers being disabled",
    offlineSignIn.Error == "network" && !offlineSignIn.Apple && !offlineSignIn.Google);
var badSignIn = new SignInAvailability(new ApiResult { Ok = true, Body = new Dictionary<string, object> { ["apple"] = "false" } });
Check("sign-in: malformed responses cannot enable sign-in", badSignIn.Error != null && !badSignIn.Apple && !badSignIn.Google);

Check("first launch: always English; a player from before the change keeps the device's language",
    Settings.FirstLanguage(false, true) == "en" && Settings.FirstLanguage(false, false) == "en" && Settings.FirstLanguage(true, true) == "tr" && Settings.FirstLanguage(true, false) == "en");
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
{
    // dead positions: the same cases as tests/unit/rules.test.ts
    bool Dead(string fen) => new ChessBoard(fen).IsDeadPosition();
    var wall = new ChessBoard("8/8/1k6/p1p1p1p1/P1P1P1P1/8/3K4/8 w - - 0 1");
    Check("dead position: a locked wall with only kings ends the game, nobody can mate", wall.IsDeadPosition() && wall.AutomaticEnd() == GameOverReason.DeadPosition && !wall.CanStillMate(Side.White) && !wall.CanStillMate(Side.Black));
    Check("dead position: a gap, a capture, a reachable pawn or a free pawn is not proven dead",
        !Dead("8/8/1k6/p1p1p3/P1P1P3/8/3K4/8 w - - 0 1") && !Dead("8/8/1k6/ppp1p1p1/P1P1P1P1/8/3K4/8 w - - 0 1") && !Dead("8/8/8/p1p1p1p1/P1P1P1P1/8/3K4/1k6 w - - 0 1")
        && !Dead("8/7p/1k6/p1p1p1p1/P1P1P1P1/8/3K4/8 w - - 0 1") && !Dead(ChessBoard.StartFen));
    var shut = new ChessBoard("8/8/1k6/p1p1p1p1/P1P1P1P1/8/3K4/5B2 w - - 0 1");
    Check("dead position: a bishop shut in behind the wall that never meets an enemy pawn ends the game", shut.IsDeadPosition() && shut.AutomaticEnd() == GameOverReason.DeadPosition && !shut.CanStillMate(Side.White));
    Check("dead position: a piece that can get at a pawn, or be taken by one, plays on",
        !Dead("8/8/1k6/p1p1p1p1/P1P1P1P1/8/3K4/2B5 w - - 0 1") && !Dead("8/8/1k6/p1p1p1p1/PpPpPpPp/1P1P1P1P/3K4/N7 w - - 0 1")
        && !Dead("8/8/1k6/p1p1p1p1/P1P1P1P1/8/3K4/R7 w - - 0 1") && !Dead("7r/8/1k6/p1p1p1p1/PpPpPpPp/1P1P1P1P/3K4/R7 w - - 0 1")
        && new ChessBoard("8/8/1k6/p1p1p1p1/P1P1P1P1/8/3K4/R7 w - - 0 1").CanStillMate(Side.White));
    var two = new ChessBoard("3b4/8/1k6/p1p1p1p1/P1P1P1P1/8/3K4/5B2 w - - 0 1");
    Check("dead position: a flag fall searches further than the move-by-move check (a bishop on each side)", !two.IsDeadPosition() && !two.CanStillMate(Side.White) && !two.CanStillMate(Side.Black));
    Check("flag fall: the web game's mate rules (bare king, lone minor, one-coloured bishops)",
        !new ChessBoard("8/8/4k3/8/8/4K3/8/8 w - - 0 1").CanStillMate(Side.White) && !new ChessBoard("8/8/4k3/8/8/2B1K3/8/8 w - - 0 1").CanStillMate(Side.White)
        && new ChessBoard("8/8/4k3/8/8/2B1K3/8/7p w - - 0 1").CanStillMate(Side.White) && !new ChessBoard("8/8/2b1k3/8/8/3BK3/8/8 w - - 0 1").CanStillMate(Side.White)
        && new ChessBoard("8/8/4k3/8/8/2BBK3/8/8 w - - 0 1").CanStillMate(Side.White));
}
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
    var lvl = 1 + plies % AiLevels.Max;   // every level 1–8 in turn
    var r = ai.Choose(g, lvl);
    if (!r.Found || g.TryPlay(r.Move.From, r.Move.To, r.Move.Promotion) == null) { Check("AI legal move", false, r.Move.Uci); break; }
    plies++;
}
Check("AI plays a 60-ply game with legal moves", plies >= 60 || g.AutomaticEnd() != GameOverReason.None, $"{plies} plies in {sw2.ElapsedMilliseconds} ms");

// AI levels: eight under three tiers (the engine's table is Kale.Levels, checked below), the reply delay
Check("levels: 1–2 Easy, 3–5 Normal, 6–8 Hard; tiers pick 2 · 5 · 8",
    AiLevels.Tier(1) == Difficulty.Easy && AiLevels.Tier(2) == Difficulty.Easy && AiLevels.Tier(3) == Difficulty.Normal && AiLevels.Tier(5) == Difficulty.Normal
    && AiLevels.Tier(6) == Difficulty.Hard && AiLevels.Tier(8) == Difficulty.Hard
    && AiLevels.Of(Difficulty.Easy) == 2 && AiLevels.Of(Difficulty.Normal) == 5 && AiLevels.Of(Difficulty.Hard) == 8
    && string.Join(",", AiLevels.In(Difficulty.Normal)) == "3,4,5");
Check("the computer answers after 2 s, 0.3 s under 30 s on its clock", AiLevels.ReplyDelay(-1) == 2f && AiLevels.ReplyDelay(300) == 2f && AiLevels.ReplyDelay(29.5f) == 0.3f);
foreach (var lvl in new[] { 6, 8 }) { var r = ai.Choose(mate1, lvl); Check($"AI level {lvl} finds mate in one", r.Move.Uci == "e1e8", r.Move.Uci); }

// an unfinished game kept between starts: only a sound record is offered again
{
    var sg = new SavedGame { mode = "single", playerCiv = 0, aiCiv = 3, playerSide = 0, level = 6, clock = 1, moves = new List<string> { "e2e4", "e7e5", "g1f3" }, whiteClock = 290, blackClock = 296 };
    Check("saved game: a sound record is valid; 3 plies = move 2", sg.Valid(3) && sg.FullMoves == 2);
    // fields only, as Unity's JsonUtility stores them
    var jo = new System.Text.Json.JsonSerializerOptions { IncludeFields = true };
    var json = System.Text.Json.JsonSerializer.Serialize(sg, jo);
    var back = System.Text.Json.JsonSerializer.Deserialize<SavedGame>(json, jo);
    Check("saved game: survives a JSON round trip", back != null && back.Valid(3) && string.Join(" ", back.moves) == "e2e4 e7e5 g1f3" && back.blackClock == 296 && back.level == 6, json);
    var bad = new[] {
        new SavedGame { mode = "online", moves = new List<string> { "e2e4" } },
        new SavedGame { level = 9, moves = new List<string> { "e2e4" } },
        new SavedGame { moves = new List<string>() },
        new SavedGame { moves = new List<string> { "e2e9" } },
        new SavedGame { clock = 1, moves = new List<string> { "e2e4" } },
        new SavedGame { clock = 5, moves = new List<string> { "e2e4" } },
        new SavedGame { aiCiv = 7, moves = new List<string> { "e2e4" } },
    };
    Check("saved game: a broken record is let go (mode, level, moves, clock, civilization)", bad.All(x => !x.Valid(3)));
}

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

// the name filter (same lists and cases as tests/unit/nameFilter.test.ts)
{
    var bad = new[] { "orospu", "0r0spu", "or.os.pu", "S1KT1R", "siiiiktir git", "A.M.K", "f.u.c.k", "FuCkEr99", "b1tch", "dalyarak", "p1ç", "yavsak", "s i k", "Heil Hitler", "göt", "KKK", "boooobs", "Yarrrrak", "Fuuuuck" };
    var good = new[] { "Işık", "Musiki", "Amina", "Ameliyat", "Scunthorpe", "Cockburn", "Fukuoka", "Torpedo", "Sayarak", "Gökalp", "Assassin", "Dickens", "Sikke", "Ananas", "Bob", "Ahmet K", "Gök Han", "Niger", "Silik", "As Roma", "Hassan", "Basilik", "Admiral" };
    var missed = bad.Where(n => NameFilter.Check(n) != NameProblem.Offensive).Concat(good.Where(n => NameFilter.Check(n) != NameProblem.None)).ToList();
    Check("name filter: offensive names flagged, ordinary names allowed", missed.Count == 0, string.Join(", ", missed));
    Check("name filter: staff names reserved", NameFilter.Check("Admin") == NameProblem.Reserved && NameFilter.Check("Yönetici") == NameProblem.Reserved && NameFilter.Check("M0derator") == NameProblem.Reserved);
    Check("name filter: Turkish letters and look-alikes", NameFilter.Normalize("İŞĞÜÖÇ ı") == "isguoc i" && NameFilter.Normalize("Ré$ume 4ll") == "resume all", NameFilter.Normalize("İŞĞÜÖÇ ı"));
}

// progression: game points, levels, achievements (same rules as the web game)
Check("levels at 50/150/300/500 game points", Balance.LevelFromPoints(49) == 1 && Balance.LevelFromPoints(50) == 2 && Balance.LevelFromPoints(150) == 3 && Balance.LevelFromPoints(300) == 4 && Balance.LevelFromPoints(500) == 5);
Check("54 achievements with unique ids (14 tutorial)", Achievements.All.Length == 54 && Achievements.All.Select(a => a.Id).Distinct().Count() == 54 && Achievements.All.Count(a => a.Family == "tutorial") == 14);
{
    // puzzles: no game points, distinct / clean sets, the daily streak (same rules as the web game)
    ResultEvent Pz(string pid, bool clean = true, int daily = -1, string kind = "mate1") => new ResultEvent { Kind = ResultKind.Puzzle, Id = "puzzle:" + pid + ":" + System.Guid.NewGuid().ToString("N"), PuzzleId = pid, PuzzleKind = kind, Clean = clean, Daily = daily };
    var (q1, s1) = ProgressEngine.Apply(new Progress(), Pz("a"), "t");
    Check("a puzzle gives no game points but First Puzzle", q1.Total == 0 && s1.PointsTotal == 0 && s1.Awards.Any(w => w.Achievement.Id == "puzzle.first"));
    var q = q1;
    q = ProgressEngine.Apply(q, Pz("a", false), "t").progress;
    q = ProgressEngine.Apply(q, Pz("b", false, -1, "mate3"), "t").progress;
    Check("puzzles: distinct and clean sets", q.SetOf("puzzles").Count == 2 && q.SetOf("puzzlesClean").Count == 1 && q.Count("puzzles.solves") == 3 && ProgressEngine.Metric(q, "puzzles.distinct") == 2);
    Check("a mate-in-three puzzle completes Three Moves Ahead", ProgressEngine.State(q, Achievements.All.First(a => a.Id == "puzzle.mate3")).Complete);
    foreach (var day in new[] { 100, 101, 101, 102 }) q = ProgressEngine.Apply(q, Pz("d" + day, true, day), "t").progress;
    Check("daily streak: on from yesterday, once a day", q.Count("puzzles.dailyStreak") == 3 && q.Count("puzzles.dailyDays") == 3 && ProgressEngine.DailyStreak(q, 103) == 3 && ProgressEngine.DailyStreak(q, 104) == 0);
    q = ProgressEngine.Apply(q, Pz("d105", true, 105), "t").progress;
    Check("daily streak starts again after a gap, the best stays", q.Count("puzzles.dailyStreak") == 1 && q.Count("puzzles.dailyBest") == 3);
    Check("the puzzle of the day is stable and varies", Puzzles.Daily(20000) == Puzzles.Daily(20000) && Enumerable.Range(20000, 14).Select(Puzzles.Daily).Distinct().Count() > 10);
    Check("day numbers follow the local calendar", Puzzles.DayNumber(new System.DateTime(2026, 1, 2, 23, 59, 0)) == Puzzles.DayNumber(new System.DateTime(2026, 1, 2, 0, 1, 0)) && Puzzles.DayNumber(new System.DateTime(1970, 1, 2)) == 1);
}
Check("every achievement condition is measurable", Achievements.All.All(a => a.Metric != null || (a.Set != null && a.Includes != null)) && Achievements.All.All(a => a.Tiers.Length > 0));
{
    var p0 = new Progress();
    var lesson = new ResultEvent { Kind = ResultKind.Lesson, Id = "lesson:castle:1", LessonId = "castle", Mistakes = 0 };
    var (p1, r1) = ProgressEngine.Apply(p0, lesson, "t");
    Check("first lesson: +20 tutorial points", p1.tutorial == 20 && r1.PointsTotal == 20);
    Check("first lesson awards First Lesson, First Castle and Flawless", r1.Awards.Any(w => w.Achievement.Id == "tut.first-lesson") && r1.Awards.Any(w => w.Achievement.Id == "tut.first-castle") && r1.Awards.Any(w => w.Achievement.Id == "tut.flawless"), string.Join(",", r1.Awards.Select(w => w.Achievement.Id)));
    var (p1b, r1b) = ProgressEngine.Apply(p1, lesson, "t");
    Check("the same result id twice changes nothing", r1b.Duplicate && ReferenceEquals(p1b, p1));
    var (p2, r2) = ProgressEngine.Apply(p1, new ResultEvent { Kind = ResultKind.Lesson, Id = "lesson:castle:2", LessonId = "castle", Mistakes = 2 }, "t");
    Check("a replayed lesson gives no game points", p2.tutorial == 20 && r2.PointsTotal == 0 && p2.LessonRuns("castle") == 2);

    var game = new ChessBoard();
    foreach (var u in new[] { "e2e4", "e7e5", "f1c4", "b8c6", "d1h5", "g8f6", "h5f7" }) game.TryPlayUci(u);
    var stats = MoveStats.Of(game.History, Side.White, true);
    Check("move stats count the player's moves, captures and checks", stats.PlayerMoves == 4 && stats.Captures == 1 && stats.Checks == 1 && stats.Mated, $"{stats.PlayerMoves} {stats.Captures} {stats.Checks}");
    var win = new ResultEvent { Kind = ResultKind.Single, Id = "single:1", Outcome = Outcome.Victory, Side = Side.White, Reason = "checkmate", Stats = new MoveStats { PlayerMoves = 20, Mated = true }, Difficulty = Difficulty.Hard };
    var (p3, r3) = ProgressEngine.Apply(p2, win, "t");
    Check("hard checkmate win: 35 + 5 single points", p3.single == 40 && r3.Points.Count == 2, string.Join(",", r3.Points.Select(l => l.Source + l.Amount)));
    Check("win awards First Victory, Master Hunter and Lightning Mate", new[] { "single.first-win", "single.hard-win", "skill.quick-mate", "skill.mates" }.All(id => r3.Awards.Any(w => w.Achievement.Id == id)), string.Join(",", r3.Awards.Select(w => w.Achievement.Id)));
    var shortGame = new ResultEvent { Kind = ResultKind.Single, Id = "single:2", Outcome = Outcome.Victory, Side = Side.White, Reason = "resign", Stats = new MoveStats { PlayerMoves = 3 }, Difficulty = Difficulty.Easy };
    var (p4, r4) = ProgressEngine.Apply(p3, shortGame, "t");
    Check("a game under 5 player moves gives no points", p4.single == p3.single && r4.Points.Count == 1 && r4.Points[0].Source == "short");
    var local = new ResultEvent { Kind = ResultKind.VsLocal, Id = "vs:1", Outcome = Outcome.Draw, Side = Side.Black, Reason = "stalemate", Stats = new MoveStats { PlayerMoves = 12 } };
    var (p5, r5) = ProgressEngine.Apply(p4, local, "t");
    Check("same-device draw: +4 VS points, Across the Table and Three Fronts", p5.vs == 4 && r5.Awards.Any(w => w.Achievement.Id == "vs.first-local") && r5.Awards.Any(w => w.Achievement.Id == "points.three-modes"));
    Check("achievement points are the sum of the awards", p5.achievementPoints == p5.awards.Sum(w => w.points));
    Check("ranked achievements are marked online-only", Achievements.Get("vs.first-ranked").OnlineOnly && Achievements.Get("vs.peak-mmr").OnlineOnly && !Achievements.Get("vs.first-local").OnlineOnly);
    var looked = ProgressEngine.Apply(p5, new ResultEvent { Kind = ResultKind.Single, Id = "single:3", Outcome = Outcome.Defeat, Side = Side.White, Stats = new MoveStats { PlayerMoves = 9 }, Difficulty = Difficulty.Normal, Look = new LookCivs { Board = Civ.Roman, Hall = Civ.Roman, Pieces = Civ.Roman } }, "t");
    Check("a match in one civilization's board, hall and pieces counts Full Regalia", looked.report.Awards.Any(w => w.Achievement.Id == "collection.full-set"));
}

// lessons: every answer is a legal move of the lesson's side
foreach (var l in Lessons.All)
{
    var lb = new ChessBoard(l.Fen);
    bool ok = lb.Turn == l.Side && l.Answers.All(a => lb.Clone().TryPlayUci(a) != null) && PositionInput.ValidFen(l.Fen);
    Check($"lesson {l.Id}: answer is legal", ok);
}
Check("lesson ids are those the achievements name", Lessons.Get("castle") != null && Lessons.Get("en-passant") != null && Lessons.Get("promotion") != null && Lessons.All.Length == 12);

// custom positions: FEN and PGN
Check("position: empty text", PositionInput.Parse("  ").Error == "empty");
Check("position: a legal FEN", PositionInput.Parse("r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1").Ok);
Check("position: two white kings is refused", PositionInput.Parse("4k3/8/8/8/8/8/8/K3K3 w - - 0 1").Error == "invalid_fen");
Check("position: the side not to move in check is refused", PositionInput.Parse("4k3/8/8/8/8/8/4R3/4K3 w - - 0 1").Error == "invalid_fen");
Check("position: a mated position is over", PositionInput.Parse("rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3").Error == "game_over");
var pgn = PositionInput.Parse("[Event \"Test\"]\n1. e4 e5 2. Nf3 {develops} Nc6 (2... d6) 3. Bb5 a6 *");
Check("position: PGN moves are replayed from the start", pgn.Ok && pgn.Fen == ChessBoard.StartFen && string.Join(" ", pgn.Moves) == "e2e4 e7e5 g1f3 b8c6 f1b5 a7a6", string.Join(" ", pgn.Moves));
Check("position: an illegal PGN move is refused", PositionInput.Parse("1. e4 e5 2. Ke3").Error == "invalid_pgn");
Check("position: a finished PGN is over", PositionInput.Parse("1. f3 e5 2. g4 Qh4#").Error == "game_over");

// looks, menu themes and the profile
{
    var fresh = new Progress();
    Check("starter sets: Ivory & Ebony open, Cut Stone at 3, Palace Seal at 5", Looks.IsOpen(Looks.Choice(CosmeticCategory.Pieces, "ivory-ebony"), fresh) && !Looks.IsOpen(Looks.Choice(CosmeticCategory.Pieces, "cut-stone"), fresh) && Looks.Choice(CosmeticCategory.Pieces, "cut-stone").Level == 3 && Looks.Choice(CosmeticCategory.Pieces, "palace-seal").Level == 5);
    var lv3 = new Progress { single = 150 };
    Check("level 3 opens Cut Stone but not Palace Seal", Looks.IsOpen(Looks.Choice(CosmeticCategory.Pieces, "cut-stone"), lv3) && !Looks.IsOpen(Looks.Choice(CosmeticCategory.Pieces, "palace-seal"), lv3));
    Progress Peak(int mmr, int single = 0) => new Progress { single = single, hasRating = true, rating = new RatingMirror { mmr = mmr, peak = mmr, games = 10 } };
    Check("civilization items open with the highest MMR: boards 1060, halls 1120, pieces 1200", !Looks.IsOpen(Looks.Choice(CosmeticCategory.Board, "roman-silver"), new Progress { single = 15000 }) && Looks.IsOpen(Looks.Choice(CosmeticCategory.Board, "roman-silver"), Peak(1060)) && !Looks.IsOpen(Looks.Choice(CosmeticCategory.Hall, "forum-night"), Peak(1119)) && !Looks.IsOpen(Looks.Choice(CosmeticCategory.Pieces, "roman"), Peak(1199)) && Looks.IsOpen(Looks.Choice(CosmeticCategory.Pieces, "roman"), Peak(1200)));
    var rich = Peak(1300, 15000);
    var valid = Looks.Valid(new Look { board = "turkish-velvet", hall = "forum-night", pieces = "roman" }, rich, Civ.Roman);
    Check("another civilization's items fall back to classic", valid.board == Looks.Classic && valid.hall == "forum-night" && valid.pieces == "roman");
    Check("menu themes open with the level", Looks.EffectiveTheme("last-stand", fresh) == Looks.DefaultTheme && Looks.EffectiveTheme("last-stand", rich) == "last-stand" && Looks.EffectiveTheme("storm-of-kings", rich) == "before-the-storm");

    var prof = new Profile { civ = (int)Civ.Roman, boardId = "roman-silver", hallId = "steppe-dawn", xp = 700, titleId = "squire" };
    prof.Normalize();
    Check("old save: XP becomes single game points at half its value", prof.progress.single == 350 && prof.Level == 4 && prof.progressVersion == 1, $"{prof.progress.single} L{prof.Level}");
    Check("old save: a title below its level goes back; civilization items wait for ranked MMR", prof.titleId == "recruit" && prof.look.board == Looks.Classic && prof.look.hall == Looks.Classic, $"{prof.titleId} {prof.look.board} {prof.look.hall}");
    var shared = new Profile { hallId = "clockwork-board", xp = 2000 };
    shared.Normalize();
    Check("old save: a shared hall becomes the matching menu theme once open", shared.menuThemeId == "heart-of-the-board", shared.menuThemeId);
    prof.Normalize();
    Check("normalizing twice keeps the migrated points", prof.progress.single == 350);
    var rep = prof.Apply(new ResultEvent { Kind = ResultKind.VsLocal, Id = "vs:a", Outcome = Outcome.Victory, Side = Side.White, Reason = "checkmate", Stats = new MoveStats { PlayerMoves = 20, Mated = true } }, new MatchRecord { mode = "vsLocal", outcome = "victory", reason = "checkmate" });
    Check("a match updates points, statistics and history once", prof.progress.vs == 6 && prof.matches == 1 && prof.victories == 1 && prof.checkmates == 1 && prof.history[0].points == 6 && rep.PointsTotal == 6);
    prof.Apply(new ResultEvent { Kind = ResultKind.VsLocal, Id = "vs:a" }, new MatchRecord { outcome = "victory" });
    Check("a repeated match id is not recorded again", prof.matches == 1 && prof.history.Count == 1);
    prof.civ = (int)Civ.Japanese; prof.Normalize();
    Check("the level is shared, and the rank follows it in every civilization", prof.titleId == "recruit" && prof.Level == 4);
    prof.progress.single += 2000; prof.Normalize();
    Check("level 10 opens the second title and frame in every civilization", prof.Level >= 10 && prof.titleId == "novice" && prof.ranks[(int)Civ.Roman].titleId == "novice");
    prof.ChooseTitle("recruit"); prof.Normalize();
    Check("a lower rank the player picked stays, for that civilization only", prof.titleId == "recruit" && prof.ranks[(int)Civ.Japanese].chosen && prof.ranks[(int)Civ.Roman].titleId == "novice");
    prof.progress.hasRating = true; prof.progress.rating = new RatingMirror { mmr = 1390, peak = 1410, games = 20 }; prof.Normalize();
    Check("the others rise with the rating (1400), the picked one waits", prof.titleId == "recruit" && prof.ranks[(int)Civ.Roman].titleId == "sentinel");
    var sent = CloudSave.StampBlock(prof);
    prof.progress.single += 9000; prof.Normalize();
    Check("a level gained elsewhere is no change of the profile", CloudSave.StampBlock(prof) == sent && !CloudSave.StampBlock(prof).Contains("null"));
    prof.ChooseTitle(Progression.TitleFor(prof.Level, prof.progress.Peak).Id); prof.Normalize();
    Check("picking the highest rank lets it rise again", !prof.ranks[(int)Civ.Japanese].chosen && CloudSave.StampBlock(prof) != sent);

    // the road of ranks: level 1 and 10, then a highest MMR of 1200, 1400, 1600, 1800
    Check("road of ranks: levels open two steps, the highest MMR the others", Balance.TopTier(9, 0) == 0 && Balance.TopTier(10, 0) == 1 && Balance.TopTier(99, 1199) == 1 && Balance.TopTier(1, 1200) == 2 && Balance.TopTier(1, 1799) == 4 && Balance.TopTier(1, 1800) == 5 && !Balance.TierOpen(1, 9, 1800));
    Check("road of ranks: a frame and a title for every step", Catalog.Frames.Length == Balance.RankTiers.Length && Catalog.Titles.Length == Balance.RankTiers.Length);
    Profile Framed(string frame, int peak, int level) { var q = new Profile { progress = new Progress { single = Balance.PointsForLevel(level), hasRating = peak > 0, rating = new RatingMirror { mmr = 1000, peak = peak, games = 9 } }, frameId = frame, progressVersion = 1 }; q.Normalize(); return q; }
    Check("a frame needs its step: gold 1400, laurel 1600, crown 1800, silver level 10", Framed("gold", 1399, 40).frameId == "iron" && Framed("gold", 1400, 1).frameId == "gold" && Framed("laurel", 1600, 1).frameId == "laurel" && Framed("crown", 1799, 60).frameId == "iron" && Framed("crown", 1800, 1).frameId == "crown" && Framed("silver", 0, 9).frameId == "iron" && Framed("silver", 0, 10).frameId == "silver");
    var strong = Framed("crown", 1850, 12);
    var (moved, _) = CloudSave.FromCloud(CloudSave.ToCloud(strong, null, 7), new Profile(), true);
    Check("a save on a new device keeps its MMR frame and title until the rating is known", moved.ratingPending && moved.frameId == "crown" && moved.titleId == "sovereign");
    moved.progress.hasRating = true; moved.progress.rating = new RatingMirror { mmr = 1500, peak = 1610, games = 9 }; moved.Normalize();
    Check("then they are judged by it", !moved.ratingPending && moved.frameId == "iron" && moved.titleId == "regent");
}

// same-device record: undo and redo step one move
{
    var tl = new MoveTimeline(Side.White, ChessBoard.StartFen, hotseat: true);
    tl.Play(Sq.Parse("e2"), Sq.Parse("e4")); tl.Play(Sq.Parse("e7"), Sq.Parse("e5"));
    tl.TakeBack();
    Check("hotseat undo takes back one move", tl.History.Count == 1 && tl.Board.Turn == Side.Black && tl.CanRedo);
    tl.Redo();
    Check("hotseat redo plays one move", tl.History.Count == 2 && !tl.CanRedo);
}

// the Turkish table: no empty entries
{
    // menu music: nine shared tracks and two per civilization; every track has its file; unknown keys fall back
    var keys = MenuMusic.Tracks.Select(t => t.Key).ToArray();
    Check("menu music: 17 distinct tracks, the default first", keys.Length == 17 && keys.Distinct().Count() == 17 && keys[0] == MenuMusic.Default);
    Check("menu music: nine shared, two per civilization at levels 6 and 12",
        MenuMusic.Tracks.Count(t => t.Civ == null) == 9
        && ((Civ[])Enum.GetValues(typeof(Civ))).All(c => MenuMusic.Tracks.Where(t => t.Civ == c).Select(t => t.Level).OrderBy(l => l).SequenceEqual(new[] { 6, 12 })));
    string musicDir = Path.Combine(AppContext.BaseDirectory, "../../../../ChessCivilizations/Assets/Resources/Music");
    Check("menu music: every track has its file", keys.All(k => File.Exists(Path.Combine(musicDir, k + ".ogg")) || File.Exists(Path.Combine(musicDir, k + ".mp3"))));
    Check("menu music: the picker shows 11 tracks to each civilization", ((Civ[])Enum.GetValues(typeof(Civ))).All(c => MenuMusic.Shown(c).Length == 11 && MenuMusic.Shown(c).All(i => MenuMusic.Tracks[i].Civ == null || MenuMusic.Tracks[i].Civ == c)));
    var tShown = MenuMusic.Shown(Civ.Turkish);
    Check("menu music: steps wrap both ways inside the civilization's list", MenuMusic.Step(tShown[10], 1, Civ.Turkish) == tShown[0] && MenuMusic.Step(tShown[0], -1, Civ.Turkish) == tShown[10] && MenuMusic.Step(tShown[3], 2, Civ.Turkish) == tShown[5]);
    Check("menu music: an unknown key is the first track", MenuMusic.Index("gone") == 0 && MenuMusic.Index(null) == 0);
    Check("menu music: a civilization's track opens at its level, for that civilization only",
        MenuMusic.Resolve("turkish-drum-of-the-sky", Civ.Turkish, 5) == MenuMusic.Default
        && MenuMusic.Resolve("turkish-drum-of-the-sky", Civ.Turkish, 6) == "turkish-drum-of-the-sky"
        && MenuMusic.Resolve("turkish-winds-of-orkhon", Civ.Turkish, 11) == MenuMusic.Default
        && MenuMusic.Resolve("turkish-winds-of-orkhon", Civ.Turkish, 12) == "turkish-winds-of-orkhon"
        && MenuMusic.Resolve("turkish-drum-of-the-sky", Civ.Roman, 30) == MenuMusic.Default
        && MenuMusic.Resolve("silk-road", Civ.Japanese, 1) == "silk-road"
        && MenuMusic.Resolve("gone", Civ.Egyptian, 1) == MenuMusic.Default);
    Check("menu music: a level-up names the tracks it opened", MenuMusic.OpenedBy(Civ.Egyptian, 5, 6).Length == 1 && MenuMusic.OpenedBy(Civ.Egyptian, 4, 13).Length == 2 && MenuMusic.OpenedBy(Civ.Egyptian, 6, 11).Length == 0);
    Check("menu music: Turkish names for the game's own four", MenuMusic.Tracks.Take(4).All(t => Strings.Tr.ContainsKey(t.Name)));
    var st = new Settings();
    bool onByDefault = st.soundOn && st.EffectsVolume == st.sfxVolume;
    st.soundOn = false;
    Check("settings: sound on by default; off silences the effects", onByDefault && st.EffectsVolume == 0);
}
Check("Turkish texts are not empty", Strings.Tr.All(kv => kv.Key.Length > 0 && kv.Value.Length > 0));
Lang.Set("tr"); Check("Turkish upper case keeps the dotted İ", Lang.Upper("civilization") == "CİVİLİZATİON"); Lang.Set("en");
Check("Turkish texts keep their placeholders", Strings.Tr.All(kv => System.Text.RegularExpressions.Regex.Matches(kv.Key, @"\{\d\}").Count == System.Text.RegularExpressions.Regex.Matches(kv.Value, @"\{\d\}").Count));
Lang.Set("tr");
Check("Lang.F in Turkish", Lang.F("Level {0}", 7) == "Seviye 7");
var trCastle = IllegalMoveExplainer.Explain(new ChessBoard(), 4, 6);
Check("refusal reason in Turkish", trCastle.Text != null && trCastle.Text.Contains("rok"));
var trHint = HintExplainer.Explain(new ChessBoard("6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1"), 0, 56);
Check("hint reason in Turkish (square case ending)", trHint.Text == "Kale a8'e gidince şah çeker.");
Lang.Set("en");
Check("legal pages follow the language and the server address", Legal.Url(LegalPage.Privacy, "https://chess.example.com/") == "https://chess.example.com/legal/privacy.html" && Legal.Url(LegalPage.Terms, "") == null && LangTr(() => Legal.Url(LegalPage.Terms, "https://x.org")) == "https://x.org/legal/kosullar.html"
    && Legal.Url(LegalPage.Support, "https://x.org") == "https://x.org/legal/support.html" && LangTr(() => Legal.Url(LegalPage.Support, "https://x.org")) == "https://x.org/legal/destek.html");
static string LangTr(Func<string> f) { Lang.Set("tr"); try { return f(); } finally { Lang.Set("en"); } }

// ───────── online: JSON, the server's match view, reconciliation, ranked rewards ─────────
{
    var j = Json.Parse("{\"a\":[1,2.5,-3e2,true,false,null],\"s\":\"q\\\"\\\\\\n\\u00e7\",\"o\":{}}");
    Check("JSON reads numbers, literals, escapes", Json.Arr(j, "a").Count == 6 && (double)Json.Arr(j, "a")[2] == -300 && Json.Str(j, "s") == "q\"\\\nç" && Json.Obj(j, "o") != null);
    var w = Json.Write(new System.Collections.Generic.Dictionary<string, object> { ["type"] = "match.move", ["version"] = 3, ["s"] = "a\"b\n" });
    Check("JSON writes and reads back", w == "{\"type\":\"match.move\",\"version\":3,\"s\":\"a\\\"b\\n\"}" && Json.Str(Json.Parse(w), "s") == "a\"b\n");
    bool threw = false; try { Json.Parse("{\"a\":1} x"); } catch (FormatException) { threw = true; }
    Check("JSON refuses trailing text", threw);

    Check("invite codes: case, dash and ambiguous letters", OnlineRules.NormalizeInvite(" abcd-2345 ") == "ABCD2345" && OnlineRules.NormalizeInvite("ABCD0O11") == null && OnlineRules.FormatInvite("ABCD2345") == "ABCD-2345");
    {
        var rows = new System.Text.StringBuilder("[");
        for (int i = 0; i < 12; i++) rows.Append((i > 0 ? "," : "") + "{\"name\":\"P" + i + "\",\"civ\":\"roman\",\"score\":" + (1000 + i * 7) + (i == 3 ? ",\"you\":true" : "") + "}");
        rows.Append(",{\"name\":\"bad\",\"civ\":\"roman\"},{\"civ\":\"turkish\",\"score\":5}]");
        var bd = Boards.From(Json.Parse("{\"ranked\":" + rows + ",\"achievement\":[]}"));
        Check("leaderboard: malformed rows dropped, highest first, ten at most, own row marked",
            bd.Ranked.Count == 10 && bd.Ranked[0].Score == 1077 && bd.Ranked[9].Score == 1014 && bd.Ranked.Count(r => r.You) == 1 && bd.Ranked.First(r => r.You).Name == "P3" && bd.Achievement.Count == 0);
        var av = Boards.From(Json.Parse("{\"ranked\":[{\"name\":\"A\",\"civ\":\"japanese\",\"score\":9,\"avatar\":\"japanese-3\",\"games\":27},{\"name\":\"B\",\"civ\":\"roman\",\"score\":8,\"avatar\":\"../x\"}],\"achievement\":[]}"));
        Check("leaderboard: a valid avatar and the rated games are kept, a bad avatar dropped",
            av.Ranked[0].Avatar == "japanese-3" && av.Ranked[0].Games == 27 && av.Ranked[1].Avatar == null && av.Ranked[1].Games == -1);
        Check("next MMR reward: looks and rank steps in order, then none", Balance.NextMmr(1000) == 1060 && Balance.NextMmr(1125) == 1200 && Balance.NextMmr(1200) == 1400 && Balance.NextMmr(1650) == 1800 && Balance.NextMmr(1800) == 0);
        Check("leaderboard: a missing body gives two empty boards", Boards.From(null).Ranked.Count == 0 && Boards.From(Json.Parse("{}")).Achievement.Count == 0);
        // quick phrases: the same ids, in the same order, as the web game and the server (src/online/phrases.ts)
        var tsPhrases = System.IO.File.ReadAllText(System.IO.Path.Combine(AppContext.BaseDirectory, "../../../../../src/online/phrases.ts"));
        var tsIds = System.Text.RegularExpressions.Regex.Match(tsPhrases, @"QUICK_PHRASES = \[([^\]]*)\]").Groups[1].Value.Split(',').Select(x => x.Trim().Trim('\'')).Where(x => x.Length > 0).ToArray();
        Check("quick phrases: the same ids as the web game and the server", tsIds.SequenceEqual(QuickPhrases.Ids), string.Join(",", tsIds));
        Check("quick phrases: only known ids are valid; each has a Turkish text", !QuickPhrases.IsValid("you are bad") && !QuickPhrases.IsValid(null) && QuickPhrases.Ids.All(QuickPhrases.IsValid)
            && QuickPhrases.Ids.All(id => { Lang.Set("tr"); var tr = QuickPhrases.Text(id); Lang.Set("en"); return tr.Length > 0 && tr != QuickPhrases.Text(id); }));
        var mine = Boards.From(Json.Parse("{\"ranked\":[],\"achievement\":[],\"me\":{\"ranked\":{\"rank\":33,\"of\":40,\"score\":1097,\"games\":2},\"achievement\":null}}"));
        Check("leaderboard: your own place is read; a board you are not on is null", mine.HasMe && mine.MeRanked?.Rank == 33 && mine.MeRanked.Of == 40 && mine.MeRanked.Score == 1097 && mine.MeRanked.Games == 2 && mine.MeAchievement == null);
        var bad = Boards.From(Json.Parse("{\"me\":{\"ranked\":{\"rank\":50,\"of\":40,\"score\":1},\"achievement\":{\"rank\":1.5,\"of\":4,\"score\":1}}}"));
        Check("leaderboard: an impossible place is dropped; no session, no place", bad.HasMe && bad.MeRanked == null && bad.MeAchievement == null && !Boards.From(Json.Parse("{}")).HasMe);
    }
    Check("watch codes: ten letters, dash, case, a pasted link", OnlineRules.NormalizeWatch(" abcde-23456 ") == "ABCDE23456" && OnlineRules.NormalizeWatch("https://x.example/#watch=ABCDE-23456") == "ABCDE23456"
        && OnlineRules.NormalizeWatch("ABCD2345") == null && OnlineRules.NormalizeWatch("ABCDE2345O") == null && OnlineRules.FormatWatch("ABCDE23456") == "ABCDE-23456");
    Check("request ids fit the server's pattern", System.Text.RegularExpressions.Regex.IsMatch(OnlineRules.NewRequestId(), "^[A-Za-z0-9_-]{8,64}$"));

    var l = new System.Collections.Generic.List<string> { "e2e4", "e7e5" };
    Check("sync: same list", OnlineSync.Compare(l, new[] { "e2e4", "e7e5" }, false) == SyncStep.Same);
    Check("sync: our move still on its way", OnlineSync.Compare(l, new[] { "e2e4" }, true) == SyncStep.KeepPending);
    Check("sync: the same gap without a move in flight rebuilds", OnlineSync.Compare(l, new[] { "e2e4" }, false) == SyncStep.Rebuild);
    Check("sync: one new move", OnlineSync.Compare(l, new[] { "e2e4", "e7e5", "g1f3" }, false) == SyncStep.OneMore);
    Check("sync: a different history rebuilds", OnlineSync.Compare(l, new[] { "d2d4", "e7e5" }, false) == SyncStep.Rebuild);

    string Finished(string result, string reason, string you, bool rated, string rating) => "{\"id\":\"m1\",\"kind\":\"queue\",\"status\":\"finished\",\"version\":9,\"tc\":{\"id\":\"5+3\",\"initialMs\":300000,\"incrementMs\":3000},"
        + $"\"you\":\"{you}\",\"role\":\"creator\",\"creator\":{{\"id\":\"p1\",\"name\":\"Ada\",\"civ\":\"turkish\",\"online\":true}},\"opponent\":{{\"id\":\"p2\",\"name\":\"Bo\",\"civ\":\"japanese\",\"online\":false}},"
        + "\"ready\":{\"you\":true,\"opponent\":true},\"startFen\":\"rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1\","
        + "\"moves\":[{\"uci\":\"f2f3\",\"san\":\"f3\"},{\"uci\":\"e7e5\",\"san\":\"e5\"},{\"uci\":\"g2g4\",\"san\":\"g4\"},{\"uci\":\"d8h4\",\"san\":\"Qh4#\"}],"
        + $"\"fen\":\"x\",\"turn\":\"w\",\"clocks\":{{\"w\":1000,\"b\":2000,\"running\":null}},\"serverNow\":5,\"drawOffer\":null,\"claims\":[],\"result\":\"{result}\",\"reason\":\"{reason}\","
        + $"\"rematch\":{{\"you\":false,\"opponent\":true}},\"nextMatchId\":null,\"rated\":{(rated ? "true" : "false")},\"rating\":{rating},\"myRating\":{{\"mmr\":1016,\"peak\":1016,\"games\":1,\"wins\":1,\"losses\":0,\"draws\":0}}}}";
    var v = MatchView.From((System.Collections.Generic.Dictionary<string, object>)Json.Parse(Finished("0-1", "checkmate", "b", true, "{\"w\":{\"before\":1000,\"after\":984},\"b\":{\"before\":1000,\"after\":1016}}")));
    Check("match view: players, clocks, moves, rating", v.You == Side.Black && v.OpponentInfo.Name == "Bo" && v.OpponentInfo.CivEnum == Civ.Japanese && !v.OpponentInfo.Online
        && v.ClockB == 2000 && v.Running == null && v.Moves.Count == 4 && v.HasRating && v.BAfter == 1016 && v.RematchOpponent && v.Winner == Side.Black && v.TcId == "5+3");
    Check("match view: a player's view has no watch block once finished", !v.HasWatch && !v.Spectating);
    {
        // what a spectator gets: masked ids, white/black aliases, a delay, no seat of its own
        var sv = MatchView.From((System.Collections.Generic.Dictionary<string, object>)Json.Parse(Finished("*", "", "w", false, "null")
            .Replace("\"you\":\"w\"", "\"you\":null").Replace("\"role\":\"creator\"", "\"role\":\"spectator\"")
            .Replace("\"id\":\"p1\"", "\"id\":\"creator\"").Replace("\"id\":\"p2\"", "\"id\":\"opponent\"")
            .Replace("\"status\":\"finished\"", "\"status\":\"active\",\"white\":\"opponent\",\"black\":\"creator\",\"delayMs\":3000")));
        Check("match view: a spectator's view names the seats by colour", sv.Spectating && sv.Seat(Side.White)?.Name == "Bo" && sv.Seat(Side.Black)?.Name == "Ada"
            && sv.OpponentInfo.Name == "Ada" && sv.DelayMs == 3000 && !sv.HasWatch, $"{sv.Role} {sv.Seat(Side.White)?.Name}");
        var pv = MatchView.From((System.Collections.Generic.Dictionary<string, object>)Json.Parse(Finished("*", "", "w", false, "null")
            .Replace("\"status\":\"finished\"", "\"status\":\"active\",\"watch\":{\"code\":\"ABCDE23456\",\"open\":false,\"youAllow\":true,\"count\":2}")));
        Check("match view: a player reads the watch code, who closed it and the count", pv.HasWatch && pv.WatchCode == "ABCDE23456" && !pv.WatchOpen && pv.WatchYouAllow && pv.WatchCount == 2);
    }
    var ev = OnlineSync.RankedEvent(v, new LookCivs());
    Check("ranked event from the server's record", ev != null && ev.Id == "ranked:m1" && ev.Outcome == Outcome.Victory && ev.Side == Side.Black && ev.ChangeBefore == 1000 && ev.ChangeAfter == 1016 && ev.Stats.Mated);
    var aborted = MatchView.From((System.Collections.Generic.Dictionary<string, object>)Json.Parse(Finished("0-1", "resignation", "b", true, "{\"aborted\":true}")));
    Check("aborted or unrated games give no ranked event", OnlineSync.RankedEvent(aborted, new LookCivs()) == null && aborted.RatingAborted
        && OnlineSync.RankedEvent(MatchView.From((System.Collections.Generic.Dictionary<string, object>)Json.Parse(Finished("0-1", "resignation", "b", false, "null"))), new LookCivs()) == null);

    var prof = new Profile(); prof.Normalize();
    var rep = prof.Apply(ev, new MatchRecord { mode = "ranked", outcome = "victory" });
    Check("ranked win: points, counters, rating mirror", rep.PointsTotal == Balance.RankedWin,
        $"points {rep.PointsTotal}");
    Check("ranked win: rating before / after and the mirror", rep.RatingBefore?.mmr == 1000 && rep.RatingAfter?.mmr == 1016 && prof.progress.hasRating && prof.progress.rating.mmr == 1016 && ProgressEngine.Metric(prof.progress, "ranked.wins") == 1);
    Check("the same ranked game counts once", prof.Apply(ev, new MatchRecord { mode = "ranked", outcome = "victory" }).Duplicate && prof.matches == 1);
    var (synced, opened, _) = ProgressEngine.SyncRating(prof.progress, new RatingMirror { mmr = 1130, peak = 1130, games = 5 });
    Check("a higher peak opens board and hall cosmetics", opened.Contains(CosmeticCategory.Board) && opened.Contains(CosmeticCategory.Hall) && !opened.Contains(CosmeticCategory.Pieces) && synced.Peak == 1130);
    var (_, again, _) = ProgressEngine.SyncRating(synced, new RatingMirror { mmr = 1090, peak = 1130, games = 6 });
    Check("a lower MMR keeps the peak and opens nothing new", again.Count == 0);
}

// ───────── Kale, the game's own engine: the same answers as the web game (tests/fixtures/kale-bench.json) ─────────
{
    var benchPath = System.IO.Path.Combine(AppContext.BaseDirectory, "../../../../../tests/fixtures/kale-bench.json");
    var bench = (Dictionary<string, object>)Json.Parse(System.IO.File.ReadAllText(benchPath));
    List<object> Rows(string name) => (List<object>)bench[name];
    var k = new Kale();
    int bad = 0; string first = "";
    foreach (Dictionary<string, object> x in Rows("perft"))
    {
        k.SetFen(Json.Str(x, "fen"));
        long n = k.Perft((int)Json.Num(x, "depth"));
        if (n != (long)Json.Num(x, "nodes")) { bad++; first = first.Length > 0 ? first : $"perft {Json.Str(x, "fen")}: {n}"; }
    }
    Check("Kale: perft matches the known counts", bad == 0, first);
    bad = 0; first = "";
    foreach (Dictionary<string, object> x in Rows("keys"))
    {
        k.SetFen(Json.Str(x, "fen"));
        if (k.Key() != Json.Str(x, "key")) { bad++; first = first.Length > 0 ? first : $"{Json.Str(x, "fen")}: {k.Key()}"; }
    }
    Check("Kale: position keys equal the web engine's", bad == 0, first);
    bad = 0; first = "";
    foreach (Dictionary<string, object> x in Rows("evals"))
    {
        k.SetFen(Json.Str(x, "fen"));
        if (k.Evaluate() != (int)Json.Num(x, "eval")) { bad++; first = first.Length > 0 ? first : $"{Json.Str(x, "fen")}: {k.Evaluate()}"; }
    }
    Check("Kale: static evaluation equals the web engine's", bad == 0, first);
    bad = 0; first = "";
    var swk = Stopwatch.StartNew();
    foreach (Dictionary<string, object> x in Rows("search"))
    {
        k.NewGame();
        var r = k.Best(Json.Str(x, "fen"), (int)Json.Num(x, "depth"));
        object m = x["mate"];
        bool same = r.Move == (x["move"] as string) && r.Score == (int)Json.Num(x, "score") && r.Nodes == (long)Json.Num(x, "nodes")
            && (m == null ? r.MateIn == null : r.MateIn == (int)Convert.ToDouble(m));
        if (!same) { bad++; first = first.Length > 0 ? first : $"{Json.Str(x, "fen")} d{Json.Num(x, "depth")}: {r.Move} {r.Score} {r.Nodes} (web {x["move"]} {x["score"]} {x["nodes"]})"; }
    }
    Check("Kale: fixed-depth searches give the web engine's move, score and node count", bad == 0, first.Length > 0 ? first : $"{swk.ElapsedMilliseconds} ms");
    bad = 0; first = "";
    foreach (Dictionary<string, object> x in Rows("levels"))
    {
        k.NewGame();
        var r = k.Choose(Json.Str(x, "fen"), (int)Json.Num(x, "level"), (int)Json.Num(x, "seed"));
        if (r.Move != (x["move"] as string) || r.Score != (int)Json.Num(x, "score")) { bad++; first = first.Length > 0 ? first : $"{Json.Str(x, "fen")} level {Json.Num(x, "level")}: {r.Move} {r.Score} (web {x["move"]} {x["score"]})"; }
    }
    Check("Kale: every level with a seed plays the web engine's move", bad == 0, first);
    bad = 0; first = "";
    foreach (Dictionary<string, object> x in Rows("reach"))
    {
        var wk = new Kale(1);
        wk.SetFen(Json.Str(x, "fen"));
        string key = wk.Key(); long moves = wk.Perft(2);
        var r = wk.MateReach((int)Json.Num(x, "cap"));
        var want = (List<object>)x["result"];
        bool same = Equals(r.White, want[0] as bool?) && Equals(r.Black, want[1] as bool?) && wk.Key() == key && wk.Perft(2) == moves;
        if (!same) { bad++; first = first.Length > 0 ? first : $"{Json.Str(x, "fen")} cap {Json.Num(x, "cap")}: {r.White} {r.Black} (web {want[0]} {want[1]})"; }
    }
    Check("Kale: the dead-position walk gives the web engine's answers and puts the position back", bad == 0, first);
    // the same legal moves as the game's own rules
    bad = 0;
    foreach (var fen in new[] { ChessBoard.StartFen, "r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1", "rnbqkb1r/pp1p1pPp/8/2p1pP2/1P1P4/3P3P/P1P1P3/RNBQKBNR w KQkq e6 0 1", "4k3/8/8/8/8/8/3q4/4K3 w - - 0 1" })
    {
        k.SetFen(fen);
        var a2 = k.LegalMoves(); a2.Sort(StringComparer.Ordinal);
        var b2 = new List<string>(); foreach (var mv in new ChessBoard(fen).LegalMoves()) b2.Add(mv.Uci); b2.Sort(StringComparer.Ordinal);
        if (string.Join(",", a2) != string.Join(",", b2)) bad++;
    }
    Check("Kale: the same legal moves as the game's rules", bad == 0);
    var mated = k.Best("3R2k1/5ppp/8/8/8/8/8/6K1 b - - 1 1", 3);
    Check("Kale: a mated side has no move (mate 0)", mated.Move == null && mated.MateIn == 0);
    var m3 = k.Best("r1b1kb1r/pppp1ppp/5q2/4n3/3KP3/2N3PN/PPP4P/R1BQ1B1R b kq - 0 1", 8);
    Check("Kale: finds the mate in three", m3.MateIn == 3, $"{m3.Move} mate {m3.MateIn}");
    var t0 = Stopwatch.StartNew();
    var timed = k.Best("r1bq1rk1/ppp2ppp/2np1n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQ1RK1 w - - 0 7", 64, 150);
    Check("Kale: stops on time", t0.ElapsedMilliseconds < 600 && timed.Move != null, $"{t0.ElapsedMilliseconds} ms, depth {timed.Depth}, {timed.Nodes} nodes");
    var kr = new KaleRandom(1); bool inRange = true;
    for (int i = 0; i < 1000; i++) { int v = kr.Spread(30); if (v < -30 || v > 30) inRange = false; }
    Check("Kale: the noise stays in its range", inRange);
    bool rising = true;
    for (int l = 2; l <= 8; l++) if (Kale.Levels[l].Depth < Kale.Levels[l - 1].Depth || Kale.Levels[l].Noise > Kale.Levels[l - 1].Noise || Kale.Levels[l].TimeMs < Kale.Levels[l - 1].TimeMs) rising = false;
    Check("Kale: the levels grow stronger (deeper, longer, less noise) and answer inside the 2 s pause", rising && Kale.Levels[8].TimeMs < AiLevels.ReplySeconds * 1000);
    // a search stopped from another thread returns at once
    var cancelAi = new ChessAI(5);
    var stopper = System.Threading.Tasks.Task.Run(() => cancelAi.Think(new ChessBoard(), 64, 20000));
    System.Threading.Thread.Sleep(100);
    cancelAi.Cancel = true;
    Check("Kale: Cancel stops a search from another thread", stopper.Wait(2000) && stopper.Result.Found);
}

// ───────── the cloud save: the same document as the web game (tests/fixtures/cloud-save.v1.json) ─────────
{
    var fixturePath = System.IO.Path.Combine(AppContext.BaseDirectory, "../../../../../tests/fixtures/cloud-save.v1.json");
    var fixture = CloudSave.Read(Json.Parse(System.IO.File.ReadAllText(fixturePath)));
    Check("cloud save: the shared fixture is read", fixture != null);
    var current = new Profile(); current.Normalize();
    current.progress.hasRating = true; current.progress.rating = new RatingMirror { mmr = 1134, peak = 1150, games = 3 };
    var (cp, cz) = CloudSave.FromCloud(fixture, current, false);
    Check("cloud save: the profile comes from it", cp.username == "Alice" && cp.Civ == Civ.Roman && cp.avatar == 2 && cp.progress.single == 45 && cp.progress.vs == 8
        && cp.progress.Count("puzzles.solves") == 2 && cp.progress.SetOf("single.civsWon").Contains("roman") && cp.progress.LessonRuns("castle-kingside") == 1
        && cp.history.Count == 2 && cp.history[1].color == (int)Side.Black && cp.victories == 2 && cz["mate1-01"] && !cz["mate1-02"], $"{cp.username} {cp.progress.single}");
    var back = CloudSave.ToCloud(cp, cz, Json.Long(fixture, "updatedAt"));
    var want = Json.Write(CloudSave.Canon(fixture)); var got = Json.Write(CloudSave.Canon(back));
    Check("cloud save: Unity → cloud gives the fixture back exactly", want == got, got.Length > 400 ? got.Substring(0, 400) : got);
    Check("cloud save: the same account keeps its rating", cp.progress.hasRating && cp.progress.rating.mmr == 1134);
    var (np, _) = CloudSave.FromCloud(fixture, current, true);
    Check("cloud save: another account drops the old rating until the server sends its own", !np.progress.hasRating && np.progress.rating.mmr == 0);
    var friend = new Profile(); friend.Normalize();
    friend.Apply(new ResultEvent { Kind = ResultKind.VsLocal, Id = "friend-x", Outcome = Outcome.Victory, Look = new LookCivs() }, new MatchRecord { mode = "friend", opponentName = "Bora", outcome = "victory", opponentCiv = 1 });
    var fc = CloudSave.ToCloud(friend, null, 5);
    var (fp, _) = CloudSave.FromCloud(fc, friend);
    Check("cloud save: a friend game goes up as an online game and keeps its local details", Json.Str(Json.Arr(fc, "history")[0], "mode") == "ranked" && fp.history[0].mode == "friend" && fp.history[0].opponentName == "Bora");
    Check("cloud save: a version it does not know is not read", CloudSave.Read(Json.Parse("{\"v\":2,\"profile\":{},\"progress\":{}}")) == null);
    Check("cloud save: same content apart from the time", CloudSave.SameContent(back, CloudSave.ToCloud(cp, cz, 99)));
}

{
    var fair = Boards.From(Json.Parse("{\"ranked\":[],\"achievement\":[],\"fair\":[{\"name\":\"Ada\",\"civ\":\"turkish\",\"score\":4.9,\"votes\":6},{\"name\":\"Bo\",\"civ\":\"roman\",\"avatar\":\"roman-2\",\"score\":4.95,\"votes\":5,\"you\":true},7],\"me\":{\"ranked\":null,\"achievement\":null,\"fair\":{\"rank\":2,\"of\":2,\"score\":4.95,\"votes\":5}}}"));
    Check("sportsmanship board: the server's order, places and rosettes", fair.Fair.Count == 2 && fair.Fair[0].Info.Name == "Ada" && fair.Fair[0].Info.Fair.Rosette == 1 && fair.Fair[1].Info.Fair.Rosette == 2 && fair.Fair[1].You && fair.MeFair.Place == 2 && fair.MeFair.Score == 4.95);
    var fl = FriendList.From((System.Collections.Generic.Dictionary<string, object>)Json.Parse("{\"code\":\"ABCD-2345\",\"hidden\":true,\"friends\":[{\"id\":\"x\",\"name\":\"Bo\",\"civ\":\"roman\",\"state\":\"playing\",\"game\":{\"kind\":\"ranked\",\"tc\":\"5+3\",\"canWatch\":true}},{\"id\":\"y\",\"name\":\"Cy\",\"civ\":\"roman\",\"state\":\"offline\",\"lastSeen\":61},{\"name\":\"no id\"}],\"requests\":[],\"sent\":[{\"id\":\"z\",\"name\":\"Di\",\"civ\":\"roman\"}]}"));
    Check("friend list: states, the game to watch, last seen", fl.Code == "ABCD-2345" && fl.Hidden && fl.Friends.Count == 2 && fl.Friends[0].State == FriendState.Playing && fl.Friends[0].CanWatch && fl.Friends[0].GameTc == "5+3" && fl.Friends[1].LastSeenMinutes == 61);
    Check("friend list: the requests the player sent; an older server tells none", fl.Requests.Count == 0 && fl.Sent.Count == 1 && fl.Sent[0].Info.Id == "z" && FriendList.From(new System.Collections.Generic.Dictionary<string, object>()).Sent.Count == 0);
}

// ───────── online: the real server (set CC_TEST_SERVER, e.g. http://127.0.0.1:4192, with APP_ORIGINS=app://chess-civilizations) ─────────
var server = Environment.GetEnvironmentVariable("CC_TEST_SERVER");
if (string.IsNullOrEmpty(server)) Console.WriteLine("SKIP  online integration (CC_TEST_SERVER not set)");
else OnlineIntegration(server).GetAwaiter().GetResult();

async System.Threading.Tasks.Task OnlineIntegration(string url)
{
    string tokA = "", tokB = "";
    var a = new NetClient(() => tokA, t => tokA = t);
    var b = new NetClient(() => tokB, t => tokB = t);
    a.SetServer(url); b.SetServer(url);
    MatchView lastA = null, lastB = null;
    a.State += m => lastA = m; b.State += m => lastB = m;
    async System.Threading.Tasks.Task<bool> Until(Func<bool> ok, int ms = 8000)
    {
        var sw = Stopwatch.StartNew();
        while (!ok() && sw.ElapsedMilliseconds < ms) await System.Threading.Tasks.Task.Delay(30);
        return ok();
    }
    System.Collections.Generic.Dictionary<string, object> F(params (string k, object v)[] kv) { var d = new System.Collections.Generic.Dictionary<string, object>(); foreach (var (k, v) in kv) d[k] = v; return d; }

    await a.Connect("Ada", "turkish"); await b.Connect("Bo", "japanese");
    Check("integration: both clients get a session and a socket", await Until(() => a.Status == NetStatus.Online && b.Status == NetStatus.Online) && tokA.Length > 0 && tokB.Length > 0 && a.Me?.Name == "Ada");

    // Play a Friend: room, join by code, ready, moves, resign
    var created = await a.Send("room.create", F(("tc", "5+3"), ("color", "w")));
    Check("integration: room created with an invite code", created.Ok && created.Match?.Status == "open" && OnlineRules.NormalizeInvite(created.Match.InviteCode) != null, created.Error ?? "");
    var joined = await b.Send("room.join", F(("code", OnlineRules.FormatInvite(created.Match.InviteCode).ToLowerInvariant())));
    Check("integration: the friend joins with a lower-case, dashed code", joined.Ok && joined.Match?.Status == "pending" && joined.Match.Role == "opponent", $"{joined.Error} {joined.Match?.Status}");
    var id = created.Match.Id;
    await Until(() => lastA != null && lastA.Id == id && lastA.Status == "pending");
    var ra = await a.Send("match.ready", F(("matchId", id), ("version", lastA.Version)));
    await Until(() => lastB != null && lastB.Version >= ra.Match.Version);
    var rb = await b.Send("match.ready", F(("matchId", id), ("version", lastB.Version)));
    Check("integration: both ready → the game starts, creator white as chosen", rb.Ok && rb.Match?.Active == true && rb.Match.Rated == false && rb.Match.You == Side.Black, rb.Error ?? "");
    var mv = await a.Send("match.move", F(("matchId", id), ("version", rb.Match.Version), ("from", "e2"), ("to", "e4")));
    Check("integration: white's move is committed", mv.Ok && mv.Match.Moves.Count == 1 && mv.Match.Moves[0].uci == "e2e4");
    Check("integration: black sees it through a state push", await Until(() => lastB != null && lastB.Moves.Count == 1 && lastB.Turn == Side.Black));
    var stale = await b.Send("match.move", F(("matchId", id), ("version", 1), ("from", "e7"), ("to", "e5")));
    Check("integration: a move on an old version is refused with the current state", !stale.Ok && stale.Error == "stale_version");
    var illegal = await b.Send("match.move", F(("matchId", id), ("version", lastB.Version), ("from", "e7"), ("to", "e3")));
    Check("integration: an illegal move is refused", !illegal.Ok && illegal.Error == "illegal_move");
    // a spectator: a third client watches with the code from the players' view, read only
    {
        string tokC = "";
        var c = new NetClient(() => tokC, t => tokC = t);
        c.SetServer(url);
        MatchView lastC = null; int seen = -1;
        c.State += m => lastC = m;
        a.Spectators += (mid, n) => { if (mid == id) seen = n; };
        await c.Connect("Cem", "roman");
        await Until(() => c.Status == NetStatus.Online);
        var own = await a.Send("match.watch", F(("code", lastA.WatchCode ?? "")));
        Check("integration: a player cannot watch their own game", lastA.HasWatch && !own.Ok && own.Error == "watch_own_match", own.Error ?? "");
        var wa = await c.Send("match.watch", F(("code", OnlineRules.FormatWatch(lastA.WatchCode).ToLowerInvariant())));
        Check("integration: the spectator watches with the code", wa.Ok && await Until(() => lastC != null && lastC.Id == id && lastC.Spectating && lastC.Moves.Count == 1)
            && lastC.Seat(Side.White)?.Name == "Ada" && lastC.DelayMs > 0, wa.Error ?? "");
        Check("integration: the players are told how many watch", await Until(() => seen == 1));
        var cm = await c.Send("match.move", F(("matchId", id), ("version", lastC.Version), ("from", "e7"), ("to", "e5")));
        Check("integration: a spectator's move is refused", !cm.Ok);
        bool ended = false;
        c.WatchEnd += mid => { if (mid == id) ended = true; };
        var closeW = await a.Send("match.spectators", F(("matchId", id), ("allow", false)));
        Check("integration: a player closes the game; the spectator is sent away", closeW.Ok && await Until(() => ended && seen == 0), closeW.Error ?? "");
        var reopen = await a.Send("match.spectators", F(("matchId", id), ("allow", true)));
        c.Disconnect();
        // the push of that change reaches the other player a moment after the ack
        await Until(() => reopen.Match != null && lastB.Version >= reopen.Match.Version);
    }
    var res = await b.Send("match.resign", F(("matchId", id), ("version", lastB.Version)));
    Check("integration: resign ends the game for both", res.Ok && res.Match.Finished && res.Match.Result == "1-0" && res.Match.Reason == "resignation" && await Until(() => lastA.Finished));
    Check("integration: a friend game gives no ranked event", OnlineSync.RankedEvent(lastA, new LookCivs()) == null);

    // Ranked needs an account: a guest is refused; signing in with Google / Apple (a new identity) keeps the same player.
    // The test server (tests/e2e/server.mts) takes a code that carries the identity; the test plays the provider's page.
    var guestQ = await a.Send("queue.join", F(("tc", "10+0")));
    Check("integration: a guest cannot join the ranked queue", !guestQ.Ok && guestQ.Error == "account_required", guestQ.Error);
    var stamp = (DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() % 10000000).ToString("D7");
    var web = new System.Net.Http.HttpClient(new System.Net.Http.HttpClientHandler { AllowAutoRedirect = false });
    /// the provider's page: the player chooses `sub` (or cancels); the provider sends them back to the server's callback
    async System.Threading.Tasks.Task<string> Provider(SignInStart start, string sub, bool cancel = false)
    {
        var q = System.Web.HttpUtility.ParseQueryString(new Uri(start.Url).Query);
        var claims = Json.Write(F(("sub", sub), ("email", sub + "@example.com"), ("nonce", q["nonce"])));
        var code = Convert.ToBase64String(System.Text.Encoding.UTF8.GetBytes(claims)).TrimEnd('=').Replace('+', '-').Replace('/', '_');
        var back = q["redirect_uri"];
        if (back.EndsWith("/apple/callback"))
        {
            var form = new System.Net.Http.FormUrlEncodedContent(cancel ? new Dictionary<string, string> { ["state"] = q["state"], ["error"] = "user_cancelled_authorize" } : new Dictionary<string, string> { ["state"] = q["state"], ["code"] = code });
            return await (await web.PostAsync(back, form)).Content.ReadAsStringAsync();
        }
        var answer = cancel ? $"state={Uri.EscapeDataString(q["state"])}&error=access_denied" : $"state={Uri.EscapeDataString(q["state"])}&code={code}";
        return await (await web.GetAsync(back + "?" + answer)).Content.ReadAsStringAsync();
    }
    async System.Threading.Tasks.Task<string> SignInWith(NetClient who, string provider, string sub)
    {
        var (sr, start) = await who.StartSignIn(provider, "en");
        if (!sr.Ok) return "start: " + sr.Error;
        var page = await Provider(start, sub);
        if (!page.Contains("chesscivilizations://signin")) return "the callback page has no way back to the app";
        var (pr, state) = await who.PollSignIn(start.Id);
        return pr.Ok ? state : "poll: " + pr.Error;
    }
    {
    var offered = await a.Providers();
    Check("integration: the server offers Google and Apple", offered.Error == null && offered.Google && offered.Apple);
    var (s0, st0) = await a.StartSignIn("google", "en");
    Check("integration: signing in starts with Google's page (https, PKCE, the server's callback)", s0.Ok && st0.Url.StartsWith("https://accounts.google.com/") && st0.Url.Contains("code_challenge_method=S256") && st0.Url.Contains("%2Fauth%2Fgoogle%2Fcallback"), s0.Error);
    var (p0, pending0) = await a.PollSignIn(st0.Id);
    Check("integration: before the player is back the attempt is pending", p0.Ok && pending0 == "pending", p0.Error);
    await Provider(st0, "x" + stamp, cancel: true);
    var (p1, _) = await a.PollSignIn(st0.Id);
    Check("integration: cancelling on the provider's page leaves the guest as it was", !p1.Ok && p1.Error == "cancelled" && a.Account == null, p1.Error);
    AccountInfo seen = null;
    a.AccountChanged += (acc, _) => seen = acc;
    var meBefore = a.Me?.Id;
    var madeA = await SignInWith(a, "google", "a" + stamp);
    Check("integration: a new Google identity turns the guest into an account (same player)", madeA == "account_created" && a.Account != null && a.Me?.Id == meBefore, madeA);
    Check("integration: the account shows Google and its own address", seen != null && seen.Provider == "google" && seen.Email == "a" + stamp + "@example.com" && seen.Methods.Count == 1, seen?.Email);
    var bCreated = await SignInWith(b, "apple", "b" + stamp);
    Check("integration: the second player signs in with Apple (form POST callback)", bCreated == "account_created" && b.Account?.Provider == "apple", bCreated);
    var (again, _) = await a.StartSignIn("google", "en");
    Check("integration: an account cannot start another sign-in", !again.Ok && again.Error == "already_signed_in", again.Error);
    // Ranked: the queue pairs both, they get ready, play a move each, black resigns → rated
    var qa = await a.Send("queue.join", F(("tc", "10+0")));
    var qb = await b.Send("queue.join", F(("tc", "10+0")));
    Check("integration: both join the ranked queue", qa.Ok && qb.Ok, (qa.Error ?? "") + (qb.Error ?? ""));
    Check("integration: the queue pairs them", await Until(() => lastA != null && lastA.Kind == "queue" && lastB != null && lastB.Kind == "queue" && lastA.Id == lastB.Id));
    var qid = lastA.Id;
    await a.Send("match.ready", F(("matchId", qid), ("version", lastA.Version)));
    await Until(() => lastB.ReadyOpponent);
    await b.Send("match.ready", F(("matchId", qid), ("version", lastB.Version)));
    Check("integration: the rated game starts", await Until(() => lastA.Id == qid && lastA.Active && lastA.Rated), $"{lastA.Status} {lastA.Rated} {lastA.ReadyYou}/{lastA.ReadyOpponent} {lastB.Status}");
    var white = lastA.You == Side.White ? a : b; var black = white == a ? b : a;
    MatchView W() => white == a ? lastA : lastB; MatchView B() => white == a ? lastB : lastA;
    await white.Send("match.move", F(("matchId", qid), ("version", W().Version), ("from", "d2"), ("to", "d4")));
    await Until(() => B().Moves.Count == 1);
    await black.Send("match.move", F(("matchId", qid), ("version", B().Version), ("from", "d7"), ("to", "d5")));
    await Until(() => W().Moves.Count == 2);
    await black.Send("match.resign", F(("matchId", qid), ("version", B().Version)));
    Check("integration: the server rates the result", await Until(() => W().Finished && W().HasRating && B().HasRating) && W().WAfter > W().WBefore && B().BAfter < B().BBefore);
    var wev = OnlineSync.RankedEvent(W(), new LookCivs());
    var p = new Profile(); p.Normalize();
    var r = p.Apply(wev, new MatchRecord { mode = "ranked", outcome = "victory" });
    Check("integration: the winner's ranked reward and MMR", wev != null && wev.Outcome == Outcome.Victory && r.PointsTotal == Balance.RankedWin && p.progress.rating.mmr == W().WAfter, $"points {r.PointsTotal}");

    // the menu's leaderboards: the winner is on the ranked board, marked as this client
    var boards = await a.Leaderboard();
    Check("integration: the leaderboard lists the rated players", boards != null && boards.Ranked.Count > 0 && boards.Ranked.Count <= Boards.Rows
        && boards.Ranked.Exists(row => row.You) && boards.HasMe && boards.MeRanked != null && boards.MeRanked.Rank >= 1, $"rows {boards?.Ranked.Count}");

    // the archive: both games, newest first; the ranked one opens with its moves and the rating change
    var (ar, page) = await a.Archive();
    Check("integration: the archive lists the finished games, newest first", ar.Ok && page.Games.Count >= 2 && page.Games[0].Id == qid && page.Games[0].EndedAt >= page.Games[1].EndedAt, ar.Error);
    var (gr, game) = await a.Archived(qid);
    Check("integration: an archived game opens with its moves (SAN) and rating", gr.Ok && game.Moves.Count == 2 && game.Moves[0].San == "d4" && game.RatingAfter.HasValue && game.Rated, gr.Error);
    var pgn = game.Pgn(a.Me.Name);
    Check("integration: PGN of an archived game", pgn.Contains("1. d4 d5") && pgn.Contains("[TimeControl \"600+0\"]"), pgn);
    var (nf, _) = await a.Archived("00000000-0000-4000-8000-000000000000");
    Check("integration: someone else's (or no) game is not found", !nf.Ok && nf.Error == "not_found", nf.Error);

    // sportsmanship and friends (server/social.ts)
    var early = await a.RateOpponent(qid, 9);
    var star = await a.RateOpponent(qid, 5);
    Check("integration: the opponent gets stars (1–5 only)", !early.Ok && early.Error == "bad_stars" && star.Ok, star.Error);
    int nudged = 0; b.FriendsChanged += () => nudged++;
    // a request is taken back before it is answered
    var early1 = await a.AddFriend(b.Me.Id);
    var (_, sentF) = await a.Friends();
    await a.RemoveFriend(b.Me.Id);
    var (_, backF) = await a.Friends();
    var (_, noneF) = await b.Friends();
    Check("integration: a sent request is listed and can be taken back", early1.Ok && sentF.Sent.Count == 1 && sentF.Sent[0].Info.Id == b.Me.Id && backF.Sent.Count == 0 && noneF.Requests.Count == 0);
    nudged = 0;
    var ask = await a.AddFriend(b.Me.Id);
    Check("integration: a friend request reaches the other player", ask.Ok && Json.Str(ask.Body, "result") == "sent" && await Until(() => nudged > 0), ask.Error);
    var (_, inbox) = await b.Friends();
    Check("integration: the request shows who asks", inbox != null && inbox.Requests.Count == 1 && inbox.Requests[0].Info.Id == a.Me.Id && inbox.Friends.Count == 0 && OnlineRules.NormalizeInvite(inbox.Code) != null);
    await b.AnswerFriend(a.Me.Id, true);
    var (_, mineF) = await a.Friends();
    Check("integration: accepted, they see each other online", mineF.Friends.Count == 1 && mineF.Friends[0].State == FriendState.Online && mineF.Friends[0].Info.Mmr > 0);
    (string id, string tc, PlayerInfo from) call = (null, null, null);
    b.FriendInvite += (mid, tcId, from) => call = (mid, tcId, from);
    var roomF = await a.Send("room.create", F(("tc", "10+0"), ("color", "w")));
    var inv = await a.Send("friend.invite", F(("matchId", roomF.Match.Id), ("playerId", b.Me.Id)));
    Check("integration: a friend is called to the room", inv.Ok && await Until(() => call.id == roomF.Match.Id) && call.tc == "10+0" && call.from.Id == a.Me.Id, inv.Error);
    var come = await b.Send("friend.join", F(("matchId", roomF.Match.Id)));
    Check("integration: the friend joins without a code", come.Ok && come.Match?.Status == "pending", come.Error);
    await b.Send("match.leave", F(("matchId", roomF.Match.Id)));
    await a.Send("match.leave", F(("matchId", roomF.Match.Id)));
    var idle = await a.Send("friend.watch", F(("playerId", b.Me.Id)));
    Check("integration: a friend who does not play cannot be watched", !idle.Ok && idle.Error == "friend_not_playing", idle.Error);
    await a.SetStatus(false, true);
    var (_, busyF) = await b.Friends();
    var (_, ownF) = await a.Friends();
    Check("integration: a busy friend is here, and is marked busy", busyF.Friends[0].State == FriendState.Busy && ownF.Busy && !ownF.Hidden);
    var roomB = await b.Send("room.create", F(("tc", "10+0"), ("color", "w")));
    var dnd = await b.Send("friend.invite", F(("matchId", roomB.Match.Id), ("playerId", a.Me.Id)));
    Check("integration: a busy friend cannot be invited", !dnd.Ok && dnd.Error == "friend_dnd", dnd.Error);
    await b.Send("match.leave", F(("matchId", roomB.Match.Id)));
    await a.SetStatus(true, false);
    var (_, hiddenF) = await b.Friends();
    Check("integration: a hidden friend looks offline", hiddenF.Friends[0].State == FriendState.Offline && hiddenF.Friends[0].LastSeenMinutes == -1);
    await a.SetStatus(false, false);
    await a.Send("session.sync");
    Check("integration: the player's own card has rank and MMR", a.Card != null && a.Card.Id == a.Me.Id && a.Card.Mmr > 0);

    // report and block the opponent of a shared game; the block list shows them; unblock
    var rep = await a.Report(qid, b.Me.Id, "abuse", true);
    var (bl, blocked) = await a.Blocks();
    Check("integration: report with block, and the block list shows the opponent", rep.Ok && bl.Ok && blocked.Count == 1 && blocked[0].Id == b.Me.Id, rep.Error ?? bl.Error);
    var un = await a.Unblock(b.Me.Id);
    var (_, after) = await a.Blocks();
    Check("integration: unblock", un.Ok && after.Count == 0);
    var export = await a.ExportData();
    Check("integration: data export has the player's own games and the account's provider and address", export != null && export.Contains(qid) && export.Contains("\"google\"") && export.Contains("a" + stamp + "@example.com"));

    // the same Google account on another device: same player; signing out everywhere ends both
    string tokD = "";
    var d = new NetClient(() => tokD, t => tokD = t);
    d.SetServer(url);
    await d.Connect("Device", "roman");
    await Until(() => d.Status == NetStatus.Online);
    // the account's progress: device A stores its profile; it is joined on the server
    var mineP = new Profile { username = "Alice", onboarded = true, civ = 3, avatar = 2 }; mineP.Normalize();
    mineP.progress.single = 45; mineP.progress.Inc("single.games", 2);
    var (sr, stored) = await a.StoreSave(CloudSave.ToCloud(mineP, new Dictionary<string, bool> { ["mate1-01"] = true }, 1000), false);
    Check("integration: the progress is stored for the account", sr.Ok && stored != null && Json.Int(Json.Obj(Json.Obj(stored, "progress"), "points"), "single") == 45, sr.Error);
    var moved = await SignInWith(d, "google", "a" + stamp);
    Check("integration: the same Google account on a second device gives the same player", moved == "signed_in" && d.Me?.Id == a.Me.Id && d.Account?.Provider == "google", moved);
    var (lr, loaded) = await d.LoadSave();
    var (lp, lz) = loaded != null ? CloudSave.FromCloud(loaded, new Profile(), true) : (null, null);
    Check("integration: the second device gets the account's progress", lr.Ok && lp != null && lp.username == "Alice" && lp.Civ == Civ.Roman && lp.progress.single == 45 && lz["mate1-01"], lr.Error);

    // the shop: the server's civilization, nothing bought; a purchase Apple did not sign is refused
    var sh = await a.Shop();
    Check("integration: the shop answers with the account's civilization and no change", sh.Ok && Json.Str(sh.Body, "civ") == "roman" && Json.Int(sh.Body, "credits") == 0, sh.Error);
    Check("integration: a civilization cannot change without a bought change", (await a.ChangeCivilization("japanese")).Error == "no_credit" && (await a.Redeem("x.y.z")).Error == "bad_purchase");

    // the first run (WelcomeScreen): sign in before there is a profile and before the socket is opened
    NetClient Fresh(string token, Action<string> save) { var n = new NetClient(() => token, t => { token = t; save(t); }); n.SetServer(url); return n; }
    string tokN = "", tokK = "";
    var n1 = Fresh("", t => tokN = t);
    Check("integration: first run, no session yet: nobody is signed in and nothing is created", !await n1.CheckSession() && n1.Account == null && tokN == "");
    var newcomer = await SignInWith(n1, "apple", "n" + stamp);
    var (nr, ns) = await n1.LoadSave();
    Check("integration: first run, a new identity has no profile yet", newcomer == "account_created" && nr.Ok && ns == null, newcomer + " " + nr.Error);
    var n2 = Fresh(tokN, _ => { });
    Check("integration: closed before the profile was made, the next launch knows the account", await n2.CheckSession() && n2.Account?.Provider == "apple" && n2.Me?.Id != null);
    Check("integration: the profile made next names the session", await n2.NameSession("Newcomer", "roman", "roman-2") && n2.Me?.Name == "Newcomer" && n2.Account?.Provider == "apple");
    var known = Fresh("", t => tokK = t);
    var back = await SignInWith(known, "google", "a" + stamp);
    var (kr, ks) = await known.LoadSave();
    Check("integration: first run, a known account brings its profile", back == "signed_in" && kr.Ok && ks != null && CloudSave.FromCloud(ks, new Profile(), true).profile is Profile kp && kp.onboarded && kp.username == "Alice" && kp.Civ == Civ.Roman, back + " " + kr.Error);

    await Until(() => d.Status == NetStatus.Online);
    var outAll = await d.Logout(true);
    Check("integration: sign out everywhere ends the other device's session too", outAll.Ok && d.Account == null && await Until(() => a.Account == null), $"{outAll.Error} {a.Account?.Provider}");
    d.Disconnect();
    // one account on every device: the other provider connected, and two accounts joined
    await System.Threading.Tasks.Task.Delay(35_000);   // the server gives an address ten new guests a minute, and they are used up
    async System.Threading.Tasks.Task<(string state, string id, ApiResult r)> Link(NetClient who, string provider, string sub)
    {
        var (lr0, ls) = await who.StartSignIn(provider, "en", true);
        if (!lr0.Ok) return ("start: " + lr0.Error, null, lr0);
        await Provider(ls, sub);
        var (pr, state) = await who.PollSignIn(ls.Id);
        return (pr.Ok ? state : "poll: " + pr.Error, ls.Id, pr);
    }
    {
        NetClient New(string who) { string tok = ""; var n = new NetClient(() => tok, t => tok = t); n.SetServer(url); return n; }
        var web1 = New("web"); await web1.Connect("Una", "roman"); await Until(() => web1.Status == NetStatus.Online);
        await SignInWith(web1, "google", "u" + stamp);
        var same = New("phone");
        Check("integration: Apple with the same address opens the Google account", await SignInWith(same, "apple", "u" + stamp) == "signed_in" && same.Me?.Id == web1.Me.Id && same.Account.Methods.Count == 2, $"{same.Account?.Methods.Count}");
        var linked = New("link"); await linked.Connect("Lia", "roman");
        await SignInWith(linked, "google", "l" + stamp);
        var l1 = await Link(linked, "apple", "m" + stamp);
        Check("integration: the second provider is connected to the account", l1.state == "linked" && linked.Account.Methods.Count == 2 && linked.Account.Methods.ContainsKey("apple"), l1.state);
        var l2 = await Link(linked, "apple", "z" + stamp);
        Check("integration: an account takes one sign-in of a kind", l2.state == "start: already_linked", l2.state);
        Profile Of(string n, int points) { var p = new Profile { username = n, onboarded = true, civ = 3 }; p.Normalize(); p.progress.single = points; return p; }
        var none = new Dictionary<string, bool>();
        var pia = New("p1"); await pia.Connect("Pia", "roman"); await SignInWith(pia, "google", "p" + stamp); await pia.StoreSave(CloudSave.ToCloud(Of("Pia", 30), none, 1000));
        var pio = New("p2"); await pio.Connect("Pio", "roman"); await SignInWith(pio, "apple", "q" + stamp); await pio.StoreSave(CloudSave.ToCloud(Of("Pio", 90), none, 1000));
        var l3 = await Link(pia, "apple", "q" + stamp);
        var oa = OtherAccount.From(Json.Obj(l3.r.Body, "other"));
        Check("integration: a sign-in with its own account asks first, naming it", l3.state == "other_account" && oa?.Name == "Pio" && oa.Points == 90 && pia.Account.Methods.Count == 1, l3.state);
        var together = await pia.JoinAccounts(l3.id);
        var (_, js) = await pia.LoadSave();
        var zed = Of("Zed", 90);
        var fixedName = await pia.StoreSave(CloudSave.ToCloud(zed, none, DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() + 5000));
        Check("integration: an account's name stays", fixedName.result.Ok && Json.Str(Json.Obj(fixedName.save, "profile"), "username") == "Pia", fixedName.result.Error);
        // a name belongs to one account: a second one that wants it gets a free one, and chooses its own once
        var pub = New("p3"); await pub.Connect("Guesty", "roman");
        bool? mine = await pia.NameFree("Pia"), theirs = await pub.NameFree("PIA");
        await SignInWith(pub, "google", "r" + stamp);
        var second = await pub.StoreSave(CloudSave.ToCloud(Of("Pia", 5), none, 1000));
        var given = Json.Str(Json.Obj(second.save, "profile"), "username");
        await pub.CheckSession();
        bool open = pub.Account.NameOpen;
        var no = await pub.ChooseName("pia"); var yes = await pub.ChooseName("Q" + stamp);
        Check("integration: a taken name is refused, a new account may choose once", mine == true && theirs == false && given.StartsWith("Pia") && given != "Pia" && open && no.Error == "name_taken" && yes.Ok && !pub.Account.NameOpen, $"{mine} {theirs} {given} {open} {no.Error} {yes.Error}");
        Check("integration: joining keeps the name here and the higher count", together.Ok && pia.Account.Methods.Count == 2 && Json.Str(Json.Obj(js, "profile"), "username") == "Pia" && Json.Int(Json.Obj(Json.Obj(js, "progress"), "points"), "single") == 90, together.Error);
        Check("integration: the other account's device moved along", await pio.CheckSession() && pio.Me?.Id == pia.Me.Id && pio.Account?.Methods.Count == 2);
        // an open device hears of another one's progress, not of its own
        int heard = 0, own = 0;
        await pio.Connect("Pio", "roman"); await Until(() => pio.Status == NetStatus.Online && pia.Status == NetStatus.Online);
        pio.SaveChanged += () => heard++; pia.SaveChanged += () => own++;
        await pia.StoreSave(CloudSave.ToCloud(Of("Pia", 120), none, 2000));
        Check("integration: an open device is told of new progress", await Until(() => heard == 1) && own == 0, $"{heard}/{own}");
        foreach (var n in new[] { web1, same, linked, pia, pio }) n.Disconnect();
    }
    }

    // a dropped socket reconnects with the same session and gets its state back
    var sync = await a.Send("session.sync");
    Check("integration: session.sync answers", sync.Ok);
    a.Disconnect(); b.Disconnect();
}


// ── openings, puzzles and post-game analysis (data generated from the web game by scripts/gen-unity-data.ts)
{
    Check("openings table loaded", Openings.Count > 140, Openings.Count.ToString());
    var naj = Openings.Of(new[] { "e2e4", "c7c5", "g1f3", "d7d6", "d2d4", "c5d4", "f3d4", "g8f6", "b1c3", "a7a6" });
    Check("Najdorf named (B90)", naj?.Eco == "B90" && naj.En.Contains("Najdorf"), naj?.En ?? "null");
    // Queen's Indian reached by another move order
    var qid = Openings.Of(new[] { "g1f3", "g8f6", "d2d4", "e7e6", "c2c4", "b7b6" });
    Check("transposition still named (Queen's Indian)", qid?.En.Contains("Queen's Indian") == true, qid?.En ?? "null");
    Check("no opening for an empty game", Openings.Of(new string[0]) == null);

    int bad = 0;
    foreach (var pz in Puzzles.All)
    {
        var bd = new ChessBoard(pz.Fen);
        var played = new List<string>();
        bool ok = bd.Turn == pz.Side && pz.Line.Length % 2 == 1;
        for (int i = 0; i < pz.Line.Length && ok; i++)
        {
            if (i % 2 == 0) ok &= pz.Accepts(played, pz.Line[i]);
            else ok &= pz.Reply(played) == pz.Line[i];
            ok &= bd.TryPlayUci(pz.Line[i]) != null;
            played.Add(pz.Line[i]);
        }
        ok &= pz.Done(played) && pz.Reply(played) == null;
        if (pz.IsMate) ok &= bd.AutomaticEnd() == GameOverReason.Checkmate && pz.SolverMoves == (int)pz.Kind + 1;
        if (!ok) { bad++; Console.WriteLine("  bad puzzle " + pz.Id); }
    }
    Check($"all {Puzzles.All.Length} puzzle lines replay and end as their kind says", bad == 0 && Puzzles.All.Length >= 30);
    var m1 = Puzzles.All[0];
    var wrong = new ChessBoard(m1.Fen).LegalMoves().Find(m => m.Uci != m1.Line[0] && !m1.Accepts(new List<string>(), m.Uci));
    Check("a puzzle refuses a wrong move", wrong.Uci != null && !m1.Accepts(new List<string>(), wrong.Uci));

    // analysis: Scholar's mate with hand-made evaluations (from the side to move)
    string[] mv = { "e2e4", "e7e5", "f1c4", "b8c6", "d1h5", "g8f6", "h5f7" };
    var raws = new RawEval?[] {
        new RawEval { Cp = 30, Best = "e2e4" }, new RawEval { Cp = -30, Best = "e7e5" }, new RawEval { Cp = 30, Best = "g1f3" },
        new RawEval { Cp = -30, Best = "g8f6" }, new RawEval { Cp = 20, Best = "d1h5" }, new RawEval { Cp = -40, Best = "g7g6" },
        new RawEval { Mate = 1, Best = "h5f7" }, null };
    var pos = Analysis.Positions(ChessBoard.StartFen, mv);
    var evs = new PositionEval[pos.Count];
    for (int i = 0; i < pos.Count; i++) evs[i] = Analysis.ToWhite(Analysis.Terminal(pos[i]) ?? raws[i].Value, pos[i].Turn);
    var rv = Analysis.Review(ChessBoard.StartFen, mv, evs);
    var nf6 = rv.Moves[5];
    Check("analysis: 3… Nf6?? is a blunder, better g6", nf6.Label == MoveLabel.Blunder && nf6.BestSan == "g6", $"{nf6.Label} {nf6.BestSan}");
    Check("analysis: the mate is the best move", rv.Moves[6].Label == MoveLabel.Best);
    Check("analysis: white more accurate than black", rv.Accuracy[0] > rv.Accuracy[1] && rv.Counts[1, 2] == 1, $"{rv.Accuracy[0]} / {rv.Accuracy[1]}");
    Check("win chance is symmetric and bounded", Math.Abs(Analysis.WinChance(new PositionEval { Cp = 300 }) + Analysis.WinChance(new PositionEval { Cp = -300 })) < 1e-9 && Analysis.WinChance(new PositionEval { Cp = 5000 }) < 1);
}

Console.WriteLine(fails == 0 ? "\nall passed" : $"\n{fails} failed");
return fails == 0 ? 0 : 1;
